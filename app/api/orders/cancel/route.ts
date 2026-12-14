import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { isOrderCancelled } from "@/lib/services/posOrderIntegrity";
import { applyChannelInventoryVoidRestock } from "@/lib/services/serverChannelInventory";

export const dynamic = "force-dynamic";

// POST { order_id: string, reason?: string }
export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requiredPermission: "orders:cancel" });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const callerBusinessId = caller.businessId;

    const body = (await req.json().catch(() => ({}))) as {
      order_id?: string;
      reason?: string;
    };
    const order_id = body.order_id?.trim();
    const cancelReason =
      typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 200)
        : "Voided by store admin";

    if (!order_id) return NextResponse.json({ error: "order_id required" }, { status: 400 });

    // Fetch order to ensure it exists and belongs to caller's verified business context
    const { data: ord, error: ordErr } = await supa
      .from("orders")
      .select("id, status, business_id, order_number")
      .eq("id", order_id)
      .eq("business_id", callerBusinessId)
      .maybeSingle();

    if (ordErr) return NextResponse.json({ error: ordErr.message }, { status: 500 });
    if (!ord) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    // Strict Tenant Boundary Check: fail closed if business_id is missing or belongs to another business
    if (!ord.business_id || ord.business_id !== callerBusinessId) {
      return NextResponse.json(
        { error: "Unauthorized: Cannot cancel order of another business" },
        { status: 403 }
      );
    }

    // Idempotency: Prevent duplicate restock / loyalty reversal if order was already cancelled
    if (isOrderCancelled(ord.status)) {
      return NextResponse.json({
        ok: true,
        message: "Order is already cancelled",
        restocked: 0,
        points_reversed: 0,
      });
    }

    const targetBizId = callerBusinessId;
    const adminSupa = supabaseAdmin();

    // Fetch items strictly scoped to business_id
    const { data: items, error: itemsErr } = await adminSupa
      .from("order_items")
      .select("product_id, qty")
      .eq("order_id", order_id)
      .eq("business_id", targetBizId);
    if (itemsErr) return NextResponse.json({ error: itemsErr.message }, { status: 500 });

    // 1. Restock legacy product_stocks (if rows exist)
    const updates: Array<{ product_id: string; business_id: string; available_qty: number }> = [];
    const saleLines: Array<{ product_id: string; qty: number }> = [];
    for (const it of items || []) {
      const pid = it.product_id;
      const qty = Math.max(0, Math.floor(it.qty || 0));
      if (!pid || qty === 0) continue;
      saleLines.push({ product_id: pid, qty });

      const { data: s } = await adminSupa
        .from("product_stocks")
        .select("available_qty")
        .eq("product_id", pid)
        .eq("business_id", targetBizId)
        .maybeSingle();
      if (s) {
        const before = s.available_qty || 0;
        updates.push({ product_id: pid, business_id: targetBizId, available_qty: before + qty });
      }
    }

    if (updates.length > 0) {
      await adminSupa.from("product_stocks").upsert(updates, { onConflict: "product_id" });
    }

    // 2. Restock POS channel recipe ingredients / ready stock (only when pos_inventory_enabled)
    const channelRestocked = await applyChannelInventoryVoidRestock({
      supa: adminSupa,
      businessId: targetBizId,
      channel: "pos",
      items: saleLines,
      idempotencyKey: `pos_void_${order_id}`,
    });

    // 3. Reverse any loyalty earn/redeem points linked to this order (idempotent via unique order_id + entry_type)
    let pointsReversed = 0;
    const { data: ledgerRows } = await adminSupa
      .from("customer_loyalty_ledger")
      .select("id, customer_id, entry_type, points_delta")
      .eq("business_id", targetBizId)
      .eq("channel", "pos")
      .eq("order_id", order_id)
      .in("entry_type", ["earn", "redeem"]);

    if (Array.isArray(ledgerRows) && ledgerRows.length > 0) {
      const netEarnedOnOrder = ledgerRows.reduce(
        (sum, row) => sum + (Number(row.points_delta) || 0),
        0
      );
      const customerId = String(ledgerRows[0].customer_id);
      if (netEarnedOnOrder !== 0 && customerId) {
        const { data: cust } = await adminSupa
          .from("pos_customers")
          .select("id, points_balance")
          .eq("id", customerId)
          .eq("business_id", targetBizId)
          .maybeSingle();

        if (cust) {
          const curBal = Number(cust.points_balance) || 0;
          const reverseDelta = -netEarnedOnOrder;
          const nextBal = Math.max(0, curBal + reverseDelta);
          const orderRef = ord.order_number || `ORD-${order_id.slice(0, 8).toUpperCase()}`;

          const { error: adjErr } = await adminSupa.from("customer_loyalty_ledger").insert({
            business_id: targetBizId,
            channel: "pos",
            customer_id: customerId,
            order_id,
            entry_type: "adjust",
            points_delta: reverseDelta,
            balance_after: nextBal,
            bill_amount: 0,
            note: `Voided Bill #${orderRef}: ${cancelReason}`,
            created_by: caller.id,
          });

          if (!adjErr) {
            await adminSupa
              .from("pos_customers")
              .update({
                points_balance: nextBal,
                updated_at: new Date().toISOString(),
              })
              .eq("id", customerId)
              .eq("business_id", targetBizId);
            pointsReversed = Math.abs(reverseDelta);
          }
        }
      }
    }

    // 4. Mark order cancelled (canonical 2-'l' spelling) with safe fallback if columns not migrated yet
    const nowIso = new Date().toISOString();
    let { error: updErr } = await adminSupa
      .from("orders")
      .update({
        status: "cancelled",
        cancel_reason: cancelReason,
        cancelled_at: nowIso,
        cancelled_by: caller.id,
      })
      .eq("id", order_id)
      .eq("business_id", targetBizId);

    if (
      updErr &&
      (updErr.code === "PGRST204" ||
        updErr.message?.includes("column") ||
        updErr.message?.includes("schema cache"))
    ) {
      const retry = await adminSupa
        .from("orders")
        .update({ status: "cancelled" })
        .eq("id", order_id)
        .eq("business_id", targetBizId);
      updErr = retry.error;
    }

    if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });

    // 5. Immutable audit log
    try {
      const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
      const clientMeta = extractClientMetadata(req);
      await logAuditEvent({
        businessId: targetBizId,
        actorId: caller.id,
        actorEmail: caller.email,
        action: "ORDER_CANCELLED",
        targetType: "order",
        targetId: order_id,
        details: {
          order_number: ord.order_number || null,
          reason: cancelReason,
          restocked_legacy: updates.length,
          restocked_channel_materials: channelRestocked,
          points_reversed: pointsReversed,
        },
        ...clientMeta,
      });
    } catch {
      // Non-blocking audit log
    }

    return NextResponse.json({
      ok: true,
      status: "cancelled",
      restocked: updates.length + channelRestocked,
      points_reversed: pointsReversed,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
