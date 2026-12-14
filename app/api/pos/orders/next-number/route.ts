import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  formatSequentialOrderNumber,
  getISTDateKey,
} from "@/lib/services/posOrderSequence";

export const dynamic = "force-dynamic";

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Internal server error";
}

/**
 * GET /api/pos/orders/next-number
 * Read-only peek of the next daily Token # and Order # for display in POS header.
 */
export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller } = auth;
    const businessId = caller.businessId;
    const dateKey = getISTDateKey();
    const adminSupa = supabaseAdmin();

    const { data, error } = await adminSupa
      .from("pos_order_counters")
      .select("current_date_key, daily_token_seq")
      .eq("business_id", businessId)
      .maybeSingle();

    if (error) {
      // Migration not applied yet — gracefully return 1
      return NextResponse.json({
        ok: true,
        next_token_number: 1,
        next_order_number: formatSequentialOrderNumber(1, dateKey, "ORD"),
        date_key: dateKey,
      });
    }

    const nextToken =
      data && String(data.current_date_key) === dateKey
        ? Math.max(1, (Number(data.daily_token_seq) || 0) + 1)
        : 1;

    return NextResponse.json({
      ok: true,
      next_token_number: nextToken,
      next_order_number: formatSequentialOrderNumber(nextToken, dateKey, "ORD"),
      date_key: dateKey,
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

/**
 * POST /api/pos/orders/next-number
 * Atomically allocates the next daily-resetting Token # and sequential Order #
 * (ORD-YYMMDD-001) for a completed POS checkout.
 */
export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller } = auth;
    const businessId = caller.businessId;
    const dateKey = getISTDateKey();
    const adminSupa = supabaseAdmin();

    const { data, error } = await adminSupa.rpc("next_pos_order_numbers", {
      p_business_id: businessId,
      p_date_key: dateKey,
    });

    if (error) {
      // Fallback: derive from today's orders count if RPC migration isn't applied yet
      const startOfIstDay = new Date(`${dateKey}T00:00:00+05:30`).toISOString();
      const { count } = await adminSupa
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("business_id", businessId)
        .gte("created_at", startOfIstDay);

      const fallbackToken = Math.max(1, (count || 0) + 1);
      return NextResponse.json({
        ok: true,
        token_number: fallbackToken,
        order_number: formatSequentialOrderNumber(fallbackToken, dateKey, "ORD"),
        date_key: dateKey,
        fallback: true,
      });
    }

    const row = Array.isArray(data) ? data[0] : data;
    const tokenNumber = Math.max(1, Number((row as Record<string, unknown> | null)?.token_number) || 1);

    return NextResponse.json({
      ok: true,
      token_number: tokenNumber,
      order_number: formatSequentialOrderNumber(tokenNumber, dateKey, "ORD"),
      date_key: dateKey,
    });
  } catch (err: unknown) {
    console.error("POST /api/pos/orders/next-number error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
