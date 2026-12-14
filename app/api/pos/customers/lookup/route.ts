import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  computeEarnedPoints,
  normalizeLoyaltyConfig,
  validateIndianMobile,
} from "@/lib/services/customerLoyaltyEngine";

export const dynamic = "force-dynamic";

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Internal server error";
}

/**
 * Cashier-safe minimal customer lookup for POS checkout (/billing).
 * Requires >= 3 characters, returns max 8 matches with ONLY { id, name, phone, points_balance }
 * so non-admin staff cannot scrape the customer directory or view lifetime spend.
 */
export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller } = auth;
    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const { searchParams } = new URL(req.url);
    const rawQ = (searchParams.get("q") || "").trim();
    const businessId = caller.businessId;
    const adminSupa = supabaseAdmin();

    let loyaltyConfig = undefined;
    if (isAdmin) {
      const { data: biz } = await adminSupa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", businessId)
        .maybeSingle();
      loyaltyConfig = normalizeLoyaltyConfig(
        (biz?.enabled_modules as Record<string, unknown> | null)?.loyalty_config
      );
    }

    if (rawQ.length < 3) {
      return NextResponse.json({ ok: true, matches: [], ...(isAdmin ? { loyaltyConfig } : {}) });
    }

    const cleanDigits = rawQ.replace(/[^0-9]/g, "");
    const safeText = rawQ.replace(/[,%()]/g, "");

    let query = adminSupa
      .from("pos_customers")
      .select("id, name, phone, points_balance")
      .eq("business_id", businessId)
      .eq("channel", "pos")
      .limit(8);

    if (cleanDigits.length >= 3) {
      query = query.or(`phone.ilike.%${cleanDigits}%,name.ilike.%${safeText}%`);
    } else {
      query = query.ilike("name", `%${safeText}%`);
    }

    const { data, error } = await query;
    if (error) {
      // Gracefully return empty if pos_customers migration not yet applied
      return NextResponse.json({ ok: true, matches: [], ...(isAdmin ? { loyaltyConfig } : {}) });
    }

    return NextResponse.json({
      ok: true,
      ...(isAdmin ? { loyaltyConfig } : {}),
      matches: (data || []).map((c: Record<string, unknown>) => ({
        id: String(c.id),
        name: String(c.name || ""),
        phone: String(c.phone || ""),
        ...(isAdmin ? { points_balance: Number(c.points_balance) || 0 } : {}),
      })),
    });
  } catch (err: unknown) {
    console.error("GET /api/pos/customers/lookup error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

/**
 * Server-authoritative POS checkout customer capture + idempotent loyalty points update.
 * Callable by cashiers after completing a POS order (online or replayed from offline sync).
 */
export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller } = auth;
    const businessId = caller.businessId;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const rawPhone = typeof body.customer_phone === "string" ? body.customer_phone : "";
    const phoneCheck = validateIndianMobile(rawPhone, { required: false });
    if (!phoneCheck.valid) {
      return NextResponse.json(
        { error: phoneCheck.error || "Invalid mobile number." },
        { status: 400 }
      );
    }
    const normPhone = phoneCheck.normalized;
    const cleanName = String(body.customer_name || "").trim().slice(0, 120);
    const isGenericCustomer =
      !cleanName ||
      cleanName.toLowerCase() === "walk-in guest" ||
      cleanName.toLowerCase() === "walk-in customer" ||
      cleanName.toLowerCase() === "guest";
    const orderId = String(body.order_id || "").trim();
    const orderNumber = String(body.order_number || "").trim();
    const displayOrderRef = orderNumber || (orderId ? `ORD-${orderId.slice(0, 8).toUpperCase()}` : "");
    const totalCents = Math.max(0, Math.round(Number(body.total_cents) || 0));
    const redeemedPointsReq = Math.max(0, Math.floor(Number(body.points_redeemed) || 0));

    if (!normPhone) {
      return NextResponse.json({ ok: true, skipped: true, points_earned: 0, points_redeemed: 0 });
    }

    const adminSupa = supabaseAdmin();
    const { data: biz } = await adminSupa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();
    const loyaltyConfig = normalizeLoyaltyConfig(
      (biz?.enabled_modules as Record<string, unknown> | null)?.loyalty_config
    );

    const nowIso = new Date().toISOString();
    const { data: existingCust } = await adminSupa
      .from("pos_customers")
      .select("*")
      .eq("business_id", businessId)
      .eq("channel", "pos")
      .eq("phone", normPhone)
      .maybeSingle();

    let customer = existingCust as Record<string, unknown> | null;
    if (!customer) {
      const { data: inserted, error: insErr } = await adminSupa
        .from("pos_customers")
        .insert({
          business_id: businessId,
          channel: "pos",
          phone: normPhone,
          name: !isGenericCustomer
            ? cleanName
            : `Customer ${normPhone.slice(-4)}`,
          updated_at: nowIso,
        })
        .select()
        .maybeSingle();

      if (insErr) {
        // Table not migrated yet or concurrent insert — fail gracefully without blocking POS sync
        return NextResponse.json({ ok: true, skipped: true, points_earned: 0, points_redeemed: 0 });
      }
      customer = inserted as Record<string, unknown> | null;
    } else if (!isGenericCustomer && customer.name !== cleanName) {
      await adminSupa
        .from("pos_customers")
        .update({ name: cleanName, updated_at: nowIso })
        .eq("id", String(customer.id))
        .eq("business_id", businessId);
    }

    if (!customer) {
      return NextResponse.json({ ok: true, skipped: true, points_earned: 0, points_redeemed: 0 });
    }

    const customerId = String(customer.id);
    let balance = Number(customer.points_balance) || 0;
    let lifetimeEarned = Number(customer.lifetime_points_earned) || 0;
    let lifetimeRedeemed = Number(customer.lifetime_points_redeemed) || 0;
    let appliedRedeemed = 0;
    let appliedEarned = 0;

    // 1. Apply redeemed points idempotently (unique index on business_id, channel, order_id, entry_type)
    if (loyaltyConfig.enabled && redeemedPointsReq > 0 && balance > 0) {
      const safeRedeem = Math.min(redeemedPointsReq, balance);
      if (safeRedeem > 0) {
        const nextBal = balance - safeRedeem;
        const { error: redErr } = await adminSupa.from("customer_loyalty_ledger").insert({
          business_id: businessId,
          channel: "pos",
          customer_id: customerId,
          order_id: orderId || null,
          entry_type: "redeem",
          points_delta: -safeRedeem,
          balance_after: nextBal,
          bill_amount: Math.round((totalCents / 100) * 100) / 100,
          note: displayOrderRef ? `Redeemed on Bill #${displayOrderRef}` : "Redeemed at POS",
          created_by: caller.id,
        });
        if (!redErr) {
          balance = nextBal;
          lifetimeRedeemed += safeRedeem;
          appliedRedeemed = safeRedeem;
        }
      }
    }

    // 2. Apply auto-earned points idempotently
    const billRupees = totalCents / 100;
    const earned = computeEarnedPoints(billRupees, loyaltyConfig);
    if (earned > 0) {
      const nextBal = balance + earned;
      const { error: earnErr } = await adminSupa.from("customer_loyalty_ledger").insert({
        business_id: businessId,
        channel: "pos",
        customer_id: customerId,
        order_id: orderId || null,
        entry_type: "earn",
        points_delta: earned,
        balance_after: nextBal,
        bill_amount: Math.round(billRupees * 100) / 100,
        note: displayOrderRef ? `Earned on Bill #${displayOrderRef}` : "Earned on POS bill",
        created_by: caller.id,
      });
      if (!earnErr) {
        balance = nextBal;
        lifetimeEarned += earned;
        appliedEarned = earned;
      }
    }

    if (appliedEarned > 0 || appliedRedeemed > 0) {
      await adminSupa
        .from("pos_customers")
        .update({
          points_balance: balance,
          lifetime_points_earned: lifetimeEarned,
          lifetime_points_redeemed: lifetimeRedeemed,
          updated_at: nowIso,
        })
        .eq("id", customerId)
        .eq("business_id", businessId);
    }

    return NextResponse.json({
      ok: true,
      customer_id: customerId,
      points_earned: appliedEarned,
      points_redeemed: appliedRedeemed,
      points_balance: balance,
    });
  } catch (err: unknown) {
    console.error("POST /api/pos/customers/lookup error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
