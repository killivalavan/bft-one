import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  computeEarnedPoints,
  computeRedeemDiscountCents,
  normalizeLoyaltyConfig,
  validateIndianMobile,
} from "@/lib/services/customerLoyaltyEngine";
import {
  formatSequentialOrderNumber,
  getISTDateKey,
} from "@/lib/services/posOrderSequence";
import {
  computeVerifiedOrderTotals,
  extractMissingColumnFromPgrstError,
  validatePaymentSplit,
} from "@/lib/services/posOrderIntegrity";
import { applyChannelInventorySaleDeduction } from "@/lib/services/serverChannelInventory";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Internal server error";
}

/**
 * POST /api/pos/orders/complete
 * Server-authoritative, idempotent Cafe POS order completion:
 * - Re-prices items from DB catalog (prevents client price tampering)
 * - Enforces staff manual discount cap & loyalty balance
 * - Allocates daily Token # & sequential Order # (or preserves offline OFF-YYMMDD-XXX)
 * - Persists orders + order_items, deducts POS stock/recipes, and updates loyalty ledger
 */
export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const businessId = caller.businessId;
    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const rawOrderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
    const orderId = UUID_REGEX.test(rawOrderId) ? rawOrderId : crypto.randomUUID();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const applyGst = Boolean(body.apply_gst);
    const redeemPoints = isAdmin && Boolean(body.redeem_points);
    const manualDiscountCentsReq = Math.max(0, Math.round(Number(body.manual_discount_cents) || 0));
    const paymentMode = String(body.payment_mode || "cash").toLowerCase().trim() || "cash";
    const orderType = body.order_type === "dine_in" ? "dine_in" : "takeaway";
    const tableNumber = typeof body.table_number === "string" ? body.table_number.trim().slice(0, 32) || null : null;
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 200) || null : null;
    const rawCustomerName = typeof body.customer_name === "string" ? body.customer_name.trim().slice(0, 120) : "";
    const createdAt = typeof body.created_at === "string" && body.created_at ? body.created_at : new Date().toISOString();

    const phoneCheck = validateIndianMobile(
      typeof body.customer_phone === "string" ? body.customer_phone : "",
      { required: false }
    );
    if (!phoneCheck.valid) {
      return NextResponse.json(
        { error: phoneCheck.error || "Invalid WhatsApp/mobile number." },
        { status: 400 }
      );
    }
    const normPhone = phoneCheck.normalized || null;

    const adminSupa = supabaseAdmin();

    // Idempotency fast-path: if order already exists in this tenant, return it
    const { data: existingOrder } = await adminSupa
      .from("orders")
      .select("id, token_number, order_number, total_cents, subtotal_cents, tax_cents, discount_cents")
      .eq("id", orderId)
      .eq("business_id", businessId)
      .maybeSingle();

    if (existingOrder) {
      return NextResponse.json({
        ok: true,
        idempotent: true,
        order_id: existingOrder.id,
        token_number: existingOrder.token_number ?? null,
        order_number:
          existingOrder.order_number || `ORD-${existingOrder.id.slice(0, 8).toUpperCase()}`,
        total_cents: existingOrder.total_cents,
        points_earned: 0,
        points_redeemed: 0,
      });
    }

    // 1. Load authoritative catalog prices + loyalty/discount settings
    const productIds = Array.from(
      new Set(
        rawItems
          .map((it) => String((it as Record<string, unknown>)?.product_id || "").trim())
          .filter((id) => UUID_REGEX.test(id))
      )
    );
    if (productIds.length === 0) {
      return NextResponse.json({ error: "Order must contain at least one valid product." }, { status: 400 });
    }

    const [prodRes, bizRes] = await Promise.all([
      adminSupa
        .from("products")
        .select("id, price_cents")
        .eq("business_id", businessId)
        .in("id", productIds),
      adminSupa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", businessId)
        .maybeSingle(),
    ]);

    const catalogPriceById = new Map<string, number>(
      (prodRes.data || []).map((p) => [String(p.id), Math.max(0, Number(p.price_cents) || 0)])
    );
    const loyaltyConfig = normalizeLoyaltyConfig(
      (bizRes.data?.enabled_modules as Record<string, unknown> | null)?.loyalty_config
    );

    // 2. Resolve customer & loyalty redemption discount from DB balance
    let loyaltyDiscountCents = 0;
    let pointsToRedeem = 0;
    const rawCustomerId = typeof body.customer_id === "string" ? body.customer_id.trim() : "";
    let existingCustomer: Record<string, unknown> | null = null;

    if (UUID_REGEX.test(rawCustomerId)) {
      const { data: custById } = await adminSupa
        .from("pos_customers")
        .select("*")
        .eq("id", rawCustomerId)
        .eq("business_id", businessId)
        .maybeSingle();
      if (custById) existingCustomer = custById as Record<string, unknown>;
    }

    if (!existingCustomer && normPhone) {
      const { data: cust } = await adminSupa
        .from("pos_customers")
        .select("*")
        .eq("business_id", businessId)
        .eq("channel", "pos")
        .eq("phone", normPhone)
        .maybeSingle();
      if (cust) {
        existingCustomer = cust as Record<string, unknown>;
      }
    }

    // First compute gross total to know max redeemable points
    const preTotals = computeVerifiedOrderTotals({
      catalogPriceById,
      items: rawItems.map((it) => ({
        product_id: String((it as Record<string, unknown>)?.product_id || ""),
        qty: Number((it as Record<string, unknown>)?.qty) || 0,
      })),
      applyGst,
      loyaltyDiscountCents: 0,
      manualDiscountCents: manualDiscountCentsReq,
      maxStaffDiscountPct: loyaltyConfig.max_staff_discount_pct,
      isAdmin,
    });

    if (!preTotals.valid) {
      return NextResponse.json({ error: preTotals.error || "Invalid order items." }, { status: 400 });
    }

    if (redeemPoints && existingCustomer) {
      const availBal = Math.max(0, Number(existingCustomer.points_balance) || 0);
      const redeemCalc = computeRedeemDiscountCents({
        requestedPoints: availBal,
        availableBalance: availBal,
        subtotalCents: preTotals.subtotalCents + preTotals.taxCents,
        config: loyaltyConfig,
      });
      pointsToRedeem = redeemCalc.pointsUsed;
      loyaltyDiscountCents = redeemCalc.discountCents;
    }

    const verified = computeVerifiedOrderTotals({
      catalogPriceById,
      items: rawItems.map((it) => ({
        product_id: String((it as Record<string, unknown>)?.product_id || ""),
        qty: Number((it as Record<string, unknown>)?.qty) || 0,
      })),
      applyGst,
      loyaltyDiscountCents,
      manualDiscountCents: manualDiscountCentsReq,
      maxStaffDiscountPct: loyaltyConfig.max_staff_discount_pct,
      isAdmin,
    });

    if (!verified.valid) {
      return NextResponse.json({ error: verified.error || "Invalid order totals." }, { status: 400 });
    }

    // 3. Validate split payment if payment_mode === "split"
    let paymentSplit: { cash_cents: number; upi_cents: number } | null = null;
    if (paymentMode === "split") {
      const rawSplit = (body.payment_split || {}) as Record<string, unknown>;
      const splitCheck = validatePaymentSplit({
        totalCents: verified.totalCents,
        cashCents: Number(rawSplit.cash_cents) || 0,
        upiCents: Number(rawSplit.upi_cents) || 0,
      });
      if (!splitCheck.valid) {
        return NextResponse.json({ error: splitCheck.error }, { status: 400 });
      }
      paymentSplit = { cash_cents: splitCheck.cashCents, upi_cents: splitCheck.upiCents };
    }

    // 4. Allocate daily Token # & sequential Order # (preserve offline OFF-* if provided)
    const dateKey = getISTDateKey();
    let tokenNumber = Number(body.token_number) || 0;
    let orderNumber = typeof body.order_number === "string" ? body.order_number.trim() : "";

    if (!orderNumber.startsWith("OFF-") || tokenNumber <= 0) {
      const { data: seqData, error: seqErr } = await adminSupa.rpc("next_pos_order_numbers", {
        p_business_id: businessId,
        p_date_key: dateKey,
      });
      if (!seqErr && seqData) {
        const row = Array.isArray(seqData) ? seqData[0] : seqData;
        tokenNumber = Math.max(1, Number((row as Record<string, unknown> | null)?.token_number) || 1);
        orderNumber = formatSequentialOrderNumber(tokenNumber, dateKey, "ORD");
      } else {
        const startOfIstDay = new Date(`${dateKey}T00:00:00+05:30`).toISOString();
        const { count } = await adminSupa
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("business_id", businessId)
          .gte("created_at", startOfIstDay);
        tokenNumber = Math.max(1, (count || 0) + 1);
        orderNumber = formatSequentialOrderNumber(tokenNumber, dateKey, "ORD");
      }
    }

    const cleanCustomerName = rawCustomerName || "Walk-in Customer";

    // Ensure pos_customers profile exists BEFORE orders insert so orders.customer_id links cleanly
    const nowIso = new Date().toISOString();
    const isGenericName =
      !rawCustomerName ||
      rawCustomerName.toLowerCase() === "walk-in guest" ||
      rawCustomerName.toLowerCase() === "walk-in customer" ||
      rawCustomerName.toLowerCase() === "guest";

    if (normPhone) {
      if (!existingCustomer) {
        const { data: insCust } = await adminSupa
          .from("pos_customers")
          .insert({
            business_id: businessId,
            channel: "pos",
            phone: normPhone,
            name: !isGenericName ? rawCustomerName : `Customer ${normPhone.slice(-4)}`,
            updated_at: nowIso,
          })
          .select()
          .maybeSingle();
        existingCustomer = (insCust as Record<string, unknown> | null) || null;
      } else if (!isGenericName && existingCustomer.name !== rawCustomerName) {
        await adminSupa
          .from("pos_customers")
          .update({ name: rawCustomerName, updated_at: nowIso })
          .eq("id", String(existingCustomer.id))
          .eq("business_id", businessId);
      }
    }

    // 5. Insert order with smart PGRST204 missing-column stripping loop
    const orderInsertPayload: Record<string, unknown> = {
      id: orderId,
      user_id: caller.id,
      business_id: businessId,
      total_cents: verified.totalCents,
      subtotal_cents: verified.subtotalCents,
      tax_cents: verified.taxCents,
      discount_cents: verified.totalDiscountCents,
      manual_discount_cents: verified.manualDiscountCents,
      status: "completed",
      payment_mode: paymentMode,
      payment_split: paymentSplit,
      order_type: orderType,
      notes,
      customer_id: existingCustomer ? String(existingCustomer.id) : null,
      customer_name: cleanCustomerName,
      customer_phone: normPhone,
      table_number: tableNumber,
      token_number: tokenNumber,
      order_number: orderNumber,
      created_at: createdAt,
    };

    const PROTECTED_ORDER_COLS = new Set(["id", "business_id", "total_cents", "status"]);
    let ordErr: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      const res = await adminSupa.from("orders").insert(orderInsertPayload);
      ordErr = res.error;
      if (!ordErr) break;
      const missingCol = extractMissingColumnFromPgrstError(ordErr);
      if (!missingCol || PROTECTED_ORDER_COLS.has(missingCol) || !(missingCol in orderInsertPayload)) {
        break;
      }
      delete orderInsertPayload[missingCol];
    }

    if (ordErr) {
      return NextResponse.json({ error: ordErr.message }, { status: 500 });
    }

    // 6. Insert verified order_items
    const itemRows = verified.pricedItems.map((it) => ({
      id: crypto.randomUUID(),
      order_id: orderId,
      product_id: it.product_id,
      qty: it.qty,
      price_cents: it.price_cents,
      business_id: businessId,
    }));
    const { error: itemsErr } = await adminSupa.from("order_items").insert(itemRows);
    if (itemsErr) {
      console.error("order_items insert error:", itemsErr);
    }

    // 7. Deduct POS stock & recipes idempotently
    const stockItems = verified.pricedItems.map((it) => ({ product_id: it.product_id, qty: it.qty }));
    const idempotencyKey = `pos_stock_${orderId}`;
    await Promise.allSettled([
      supa.rpc("adjust_pos_stock_atomic", {
        p_business_id: businessId,
        p_items: stockItems,
        p_user_id: caller.id || null,
        p_idempotency_key: idempotencyKey,
        p_strict_stock: false,
      }),
      applyChannelInventorySaleDeduction({
        supa: adminSupa,
        businessId,
        channel: "pos",
        items: stockItems,
        idempotencyKey,
      }),
    ]);

    // 8. Update Customer Loyalty Ledger idempotently
    let appliedEarned = 0;
    let appliedRedeemed = 0;
    if (normPhone && existingCustomer) {
      {
        const customerId = String(existingCustomer.id);
        let balance = Number(existingCustomer.points_balance) || 0;
        let lifetimeEarned = Number(existingCustomer.lifetime_points_earned) || 0;
        let lifetimeRedeemed = Number(existingCustomer.lifetime_points_redeemed) || 0;

        if (loyaltyConfig.enabled && pointsToRedeem > 0 && balance > 0) {
          const safeRedeem = Math.min(pointsToRedeem, balance);
          if (safeRedeem > 0) {
            const nextBal = balance - safeRedeem;
            const { error: redErr } = await adminSupa.from("customer_loyalty_ledger").insert({
              business_id: businessId,
              channel: "pos",
              customer_id: customerId,
              order_id: orderId,
              entry_type: "redeem",
              points_delta: -safeRedeem,
              balance_after: nextBal,
              bill_amount: Math.round((verified.totalCents / 100) * 100) / 100,
              note: `Redeemed on Bill #${orderNumber}`,
              created_by: caller.id,
            });
            if (!redErr) {
              balance = nextBal;
              lifetimeRedeemed += safeRedeem;
              appliedRedeemed = safeRedeem;
            }
          }
        }

        const earned = computeEarnedPoints(verified.totalCents / 100, loyaltyConfig);
        if (earned > 0) {
          const nextBal = balance + earned;
          const { error: earnErr } = await adminSupa.from("customer_loyalty_ledger").insert({
            business_id: businessId,
            channel: "pos",
            customer_id: customerId,
            order_id: orderId,
            entry_type: "earn",
            points_delta: earned,
            balance_after: nextBal,
            bill_amount: Math.round((verified.totalCents / 100) * 100) / 100,
            note: `Earned on Bill #${orderNumber}`,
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
      }
    }

    return NextResponse.json({
      ok: true,
      order_id: orderId,
      token_number: tokenNumber,
      order_number: orderNumber,
      subtotal_cents: verified.subtotalCents,
      tax_cents: verified.taxCents,
      discount_cents: verified.totalDiscountCents,
      manual_discount_cents: verified.manualDiscountCents,
      total_cents: verified.totalCents,
      points_earned: isAdmin ? appliedEarned : 0,
      points_redeemed: isAdmin ? appliedRedeemed : 0,
    });
  } catch (err: unknown) {
    console.error("POST /api/pos/orders/complete error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
