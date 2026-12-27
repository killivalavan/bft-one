import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { computeB2BPaymentAllocations, toLocalIsoDate } from "@/lib/utils/bakerUtils";
import { readPrivateStoreKey } from "@/lib/auth/serverCostSheet";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot access payments belonging to another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    // 1. Try relational table
    const { data: tableData, error: tableError } = await supa
      .from("b2b_payments")
      .select("*")
      .eq("business_id", businessId)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false });

    if (!tableError && tableData && tableData.length > 0) {
      const b2bPayments = tableData.filter((p: any) => !p.channel || p.channel === "b2b");
      if (b2bPayments.length > 0) {
        return NextResponse.json({ ok: true, payments: b2bPayments, source: "table" });
      }
    }

    // 2. Dual-engine fallback (business_private_store -> enabled_modules)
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
    const payments = Array.isArray(privateData?.payments) ? privateData.payments : [];
    return NextResponse.json({ ok: true, payments, source: "modules_fallback" });
  } catch (err: any) {
    console.error("GET /api/b2b/payments error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot record payments for another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const id = body.id || `pay-${Date.now()}`;
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount === 0) {
      return NextResponse.json(
        { error: "A valid non-zero payment amount is required." },
        { status: 400 }
      );
    }

    const referenceNo = String(body.referenceNo || body.reference_no || body.invoiceNumber || "").trim();
    const clientName = String(body.clientName || body.client_name || body.storeName || "Partner Store").trim();
    const clientId = String(body.clientId || body.client_id || "").trim();
    const alreadyAppliedOnSlip = Boolean(body.alreadyAppliedOnSlip || body.already_applied_on_slip);
    const preAppliedSlipId = String(body.slipId || body.slip_id || "").trim();
    const isRefund = amount < 0;

    // Derive authoritative slip allocations on the server bounded strictly by Math.abs(amount)
    // (skip re-allocation if this payment was already embedded in paid_amount during dispatch creation).
    let serverAllocations: Array<{ id: string; amount: number; slip: any }> = [];
    if (!alreadyAppliedOnSlip) {
      const { data: candidateSlips } = await supa
        .from("b2b_dispatches")
        .select("id, slip_number, client_id, client_name, channel, total_amount, paid_amount, balance_due, status, date, created_at")
        .eq("business_id", businessId)
        .neq("status", "paid")
        .order("date", { ascending: true })
        .order("created_at", { ascending: true });

      const b2bCandidateSlips = (candidateSlips || []).filter(
        (s: any) => !s.channel || s.channel === "b2b"
      );

      serverAllocations = computeB2BPaymentAllocations({
        slips: b2bCandidateSlips,
        amount,
        clientName,
        clientId,
        referenceNo,
      });
    }

    if (isRefund && !alreadyAppliedOnSlip && serverAllocations.length === 0 && !caller.isAdmin && !caller.isSuperAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Only store administrators can record unallocated refunds." },
        { status: 403 }
      );
    }

    const allocatedSlipsMeta = alreadyAppliedOnSlip
      ? preAppliedSlipId
        ? [{ slipId: preAppliedSlipId, amount: Math.abs(amount) }]
        : []
      : serverAllocations.map((a) => ({ slipId: a.id, amount: a.amount }));

    const paymentPayload = {
      id,
      business_id: businessId,
      date: toLocalIsoDate(body.dateIso || body.date),
      client_id: clientId,
      client_name: clientName,
      amount,
      payment_method: body.paymentMethod || body.payment_method || body.paymentMode || "UPI",
      reference_no: referenceNo,
      notes: body.notes || "",
      allocated_slips: allocatedSlipsMeta,
      recorded_by: caller.email,
      created_at: new Date().toISOString(),
    };

    // 1. Try relational table insert
    const { data: tableData, error: tableError } = await supa
      .from("b2b_payments")
      .insert(paymentPayload)
      .select()
      .maybeSingle();

    // Update primary relational table b2b_dispatches using server-verified allocations only
    if (!tableError && serverAllocations.length > 0) {
      if (!isRefund) {
        const { error: rpcErr } = await supa.rpc("apply_b2b_payment_atomic", {
          p_business_id: businessId,
          p_allocations: serverAllocations.map((a) => ({ id: a.id, amount: a.amount })),
        });

        if (rpcErr) {
          for (const alloc of serverAllocations) {
            const slipTotal = Math.max(0, Number(alloc.slip.total_amount ?? 0));
            const nextPaid = Math.max(0, Number(alloc.slip.paid_amount ?? 0)) + alloc.amount;
            const nextDue = Math.max(0, slipTotal - nextPaid);
            await supa
              .from("b2b_dispatches")
              .update({
                paid_amount: nextPaid,
                balance_due: nextDue,
                status: nextDue <= 0 ? "paid" : "pending",
                updated_at: new Date().toISOString(),
              })
              .eq("id", alloc.id)
              .eq("business_id", businessId);
          }
        }
      } else {
        for (const alloc of serverAllocations) {
          const absTotal = Math.abs(Number(alloc.slip.total_amount ?? 0));
          const nextPaid = Math.max(0, Number(alloc.slip.paid_amount ?? 0)) + alloc.amount;
          const nextDue = nextPaid >= absTotal ? 0 : -(absTotal - nextPaid);
          await supa
            .from("b2b_dispatches")
            .update({
              paid_amount: nextPaid,
              balance_due: nextDue,
              status: nextPaid >= absTotal ? "paid" : "unpaid",
              updated_at: new Date().toISOString(),
            })
            .eq("id", alloc.id)
            .eq("business_id", businessId);
        }
      }
    }

    if (!tableError) {
      return NextResponse.json({
        ok: true,
        payment: tableData || paymentPayload,
        source: "table",
      });
    }

    // 2. Legacy fallback (business_private_store -> enabled_modules)
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const b2bData =
      (await readPrivateStoreKey<any>(
        supa,
        businessId,
        "_b2b_data",
        biz?.enabled_modules?._b2b_data
      )) || {};
    const existingPayments: any[] = Array.isArray(b2bData.payments) ? b2bData.payments : [];
    const updatedPayments = [paymentPayload, ...existingPayments];
    const existingInvoices: any[] = Array.isArray(b2bData.invoices) ? b2bData.invoices : [];
    const fallbackAllocations = alreadyAppliedOnSlip
      ? []
      : computeB2BPaymentAllocations({
          slips: existingInvoices.filter((s: any) => String(s?.status || "").toLowerCase() !== "paid"),
          amount,
          clientName,
          clientId,
          referenceNo,
        });
    const allocById = new Map(fallbackAllocations.map((a) => [a.id, a.amount]));
    const updatedFallbackInvoices = existingInvoices.map((inv: any) => {
      const applied = allocById.get(inv.id);
      if (!applied) return inv;
      const absTotal = Math.abs(Number(inv.total_amount ?? inv.totalAmount ?? 0));
      const nextPaid = Math.max(0, Number(inv.paid_amount ?? inv.paidAmount ?? 0)) + applied;
      const isNeg = Number(inv.total_amount ?? inv.totalAmount ?? 0) < 0;
      const nextDue = isNeg
        ? (nextPaid >= absTotal ? 0 : -(absTotal - nextPaid))
        : Math.max(0, absTotal - nextPaid);
      const nextStatus = Math.abs(nextDue) <= 0 ? "paid" : (isNeg ? "unpaid" : "pending");
      return {
        ...inv,
        paid_amount: nextPaid,
        paidAmount: nextPaid,
        balance_due: nextDue,
        balanceDue: nextDue,
        status: nextStatus,
      };
    });
    const nextB2BData = {
      ...b2bData,
      invoices: updatedFallbackInvoices,
      payments: updatedPayments,
      lastUpdated: new Date().toISOString(),
    };

    const { error: privateErr } = await supa.from("business_private_store").upsert(
      {
        business_id: businessId,
        key: "_b2b_data",
        data: nextB2BData,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,key" }
    );

    if (privateErr) {
      await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...(biz?.enabled_modules || {}),
            _b2b_data: nextB2BData,
          },
        })
        .eq("id", businessId);
    }

    return NextResponse.json({
      ok: true,
      payment: paymentPayload,
      source: "modules_fallback",
    });
  } catch (err: any) {
    console.error("POST /api/b2b/payments error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
