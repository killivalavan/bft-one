import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { readPrivateStoreKey } from "@/lib/auth/serverCostSheet";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot access broadcasts of another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    // 1. Try relational table
    const { data: tableData, error: tableError } = await supa
      .from("b2b_broadcasts")
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false });

    if (!tableError && tableData) {
      return NextResponse.json({ ok: true, broadcasts: tableData, source: "table" });
    }

    // 2. Dual-engine fallback
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const privateData = await readPrivateStoreKey<any>(
      supa,
      businessId,
      "_b2b_data",
      biz?.enabled_modules?._b2b_data
    );
    const broadcasts = Array.isArray(privateData?.broadcasts) ? privateData.broadcasts : [];
    return NextResponse.json({ ok: true, broadcasts, source: "modules_fallback" });
  } catch (err: any) {
    console.error("GET /api/b2b/broadcasts error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));

    const requestedBizId = body.business_id || body.sender_business_id;
    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot send broadcasts for another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const title = body.title?.trim() || "Wholesale Advisory";
    const message = body.message?.trim() || "";
    const category = body.category || "Production";
    const id = body.id || `bc-${Date.now()}`;
    const broadcastPayload = {
      id,
      business_id: businessId,
      title,
      message,
      category,
      priority: body.priority || "normal",
      target_stores: Array.isArray(body.target_stores) ? body.target_stores : (Array.isArray(body.target_store_names) ? body.target_store_names : []),
      created_at: new Date().toISOString(),
    };

    // 1. Try relational table insert
    const { data: tableData, error: tableError } = await supa
      .from("b2b_broadcasts")
      .insert(broadcastPayload)
      .select()
      .maybeSingle();

    const { data: biz } = await supa
      .from("businesses")
      .select("name, enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    // 2. Dual-engine fallback only if relational table failed (write to business_private_store, not public enabled_modules)
    if (tableError) {
      const b2bData =
        (await readPrivateStoreKey<any>(
          supa,
          businessId,
          "_b2b_data",
          biz?.enabled_modules?._b2b_data
        )) || {};
      const existing: any[] = Array.isArray(b2bData.broadcasts) ? b2bData.broadcasts : [];
      const updated = [broadcastPayload, ...existing.filter((b) => b.id !== id)];
      await supa.from("business_private_store").upsert(
        {
          business_id: businessId,
          key: "_b2b_data",
          data: { ...b2bData, broadcasts: updated, lastUpdated: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,key" }
      );
    }

    // 3. Record broadcast notification strictly within the caller's own business tenant
    const targets: string[] = Array.isArray(broadcastPayload.target_stores)
      ? broadcastPayload.target_stores.map(String)
      : [];
    if (message && businessId) {
      const senderName = biz?.name || body.sender_name || "Central Kitchen";
      const suffix = body.product_name && body.quantity
        ? ` (${body.quantity}x ${body.product_name}${body.discount_rate ? ` @ ₹${body.discount_rate}` : ""})`
        : "";
      const formattedMsg = `📢 [${String(category).toUpperCase()}] ${title}: ${message}${suffix}`;
      await supa.from("notifications").insert({
        business_id: businessId,
        kind: "baker_broadcast",
        message: formattedMsg,
        meta: {
          sender_name: senderName,
          category,
          title,
          product_name: body.product_name || null,
          quantity: body.quantity || null,
          discount_rate: body.discount_rate || null,
          sender_business_id: businessId,
          target_stores: targets,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      count: targets.length,
      targets,
      broadcast: tableData || broadcastPayload,
      source: !tableError ? "table" : "modules_fallback",
    });
  } catch (err: any) {
    console.error("POST /api/b2b/broadcasts error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
