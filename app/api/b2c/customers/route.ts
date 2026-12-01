import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { normalizeB2CCustomer } from "@/lib/services/b2cEngine";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot modify B2C customers for another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const trimmedName = String(body.name || "").trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      return NextResponse.json(
        { error: "Customer name must be 2 to 80 characters" },
        { status: 400 }
      );
    }

    const rawPhoneDigits = String(body.phone || "").replace(/\D/g, "");
      if (rawPhoneDigits.length < 10 || rawPhoneDigits.length > 15) {
        return NextResponse.json(
          { error: "Phone / WhatsApp must be 10 to 15 digits" },
          { status: 400 }
        );
      }

      const customer = normalizeB2CCustomer({
        ...body,
        name: trimmedName,
        phone: rawPhoneDigits,
        id: body.id || `b2c-cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      });

      // 1. Try relational table upsert
      const { error: upsertErr } = await supa.from("b2b_clients").upsert(
        {
          id: customer.id,
          business_id: businessId,
          name: customer.name,
          phone: customer.phone,
          address: customer.address,
          channel: "b2c",
          b2c_meta: customer.b2c_meta,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

      if (!upsertErr) {
        return NextResponse.json({ ok: true, customer, source: "relational_tables" });
      }

      // 2. Dual-engine fallback: businesses.enabled_modules._b2c_clients
      const { data: biz } = await supa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", businessId)
        .maybeSingle();

      const existing: any[] = Array.isArray(biz?.enabled_modules?._b2c_clients)
        ? biz.enabled_modules._b2c_clients
        : [];

      const filtered = existing.filter((c) => c.id !== customer.id);
      const updated = [customer, ...filtered];

      const { error: modErr } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...(biz?.enabled_modules || {}),
            _b2c_clients: updated,
          },
        })
        .eq("id", businessId);

      if (modErr) {
        return NextResponse.json({ error: modErr.message }, { status: 500 });
      }

      return NextResponse.json({ ok: true, customer, source: "modules_fallback" });
    } catch (err: any) {
      console.error("POST /api/b2c/customers error:", err);
      return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
    }
  }

export async function DELETE(req: Request) {
    try {
      const auth = await authenticateRequest(req, { requireAdmin: true });
      if ("errorResponse" in auth) return auth.errorResponse;

      const { user: caller, supa } = auth;
      const { searchParams } = new URL(req.url);
      const requestedBizId = searchParams.get("business_id");
      const id = searchParams.get("id");

      if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (!id) {
        return NextResponse.json({ error: "Customer id is required" }, { status: 400 });
      }

      const businessId = caller.businessId;

      const { error: delErr } = await supa
        .from("b2b_clients")
        .delete()
        .eq("id", id)
        .eq("business_id", businessId)
        .eq("channel", "b2c");

      if (!delErr) {
        return NextResponse.json({ ok: true, deletedId: id, source: "relational_tables" });
      }

      const { data: biz } = await supa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", businessId)
        .maybeSingle();

      const existing: any[] = Array.isArray(biz?.enabled_modules?._b2c_clients)
        ? biz.enabled_modules._b2c_clients
        : [];

      const { error: modErr } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...(biz?.enabled_modules || {}),
            _b2c_clients: existing.filter((c) => c.id !== id),
          },
        })
        .eq("id", businessId);

      if (modErr) {
        return NextResponse.json({ error: modErr.message }, { status: 500 });
      }

      return NextResponse.json({ ok: true, deletedId: id, source: "modules_fallback" });
    } catch (err: any) {
      console.error("DELETE /api/b2c/customers error:", err);
      return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
    }
  }
