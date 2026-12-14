import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Internal server error";
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    if (
      typeof body.business_id === "string" &&
      body.business_id !== "default" &&
      body.business_id !== caller.businessId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const cleanName = String(body.name || "").trim().slice(0, 60);
    if (!cleanName) {
      return NextResponse.json({ error: "Category name is required." }, { status: 400 });
    }

    const rawId = typeof body.id === "string" ? body.id.trim() : "";
    const id = UUID_REGEX.test(rawId) ? rawId : crypto.randomUUID();
    const iconEmoji = String(body.icon_emoji || "☕").trim().slice(0, 8) || "☕";
    const businessId = caller.businessId;
    const nowIso = new Date().toISOString();

    let { data, error } = await supa
      .from("categories")
      .upsert(
        {
          id,
          business_id: businessId,
          name: cleanName,
          icon_emoji: iconEmoji,
          updated_at: nowIso,
        },
        { onConflict: "id" }
      )
      .select("id, business_id, name, icon_emoji, icon_url")
      .maybeSingle();

    if (error && (error.code === "PGRST204" || error.message?.includes("column"))) {
      const retry = await supa
        .from("categories")
        .upsert(
          {
            id,
            business_id: businessId,
            name: cleanName,
          },
          { onConflict: "id" }
        )
        .select("id, business_id, name")
        .maybeSingle();
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      category: {
        id: data?.id || id,
        business_id: businessId,
        name: data?.name || cleanName,
        icon_emoji: (data as { icon_emoji?: string } | null)?.icon_emoji || iconEmoji,
      },
    });
  } catch (err: unknown) {
    console.error("POST /api/pos/categories error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id")?.trim();

    if (!id) {
      return NextResponse.json({ error: "Category id is required." }, { status: 400 });
    }

    const businessId = caller.businessId;

    // Detach products from this category before removing it
    await supa
      .from("products")
      .update({ category_id: null, updated_at: new Date().toISOString() })
      .eq("category_id", id)
      .eq("business_id", businessId);

    const { error } = await supa
      .from("categories")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, id });
  } catch (err: unknown) {
    console.error("DELETE /api/pos/categories error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
