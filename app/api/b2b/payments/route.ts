import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { computeB2BPaymentAllocations } from "@/lib/utils/bakerUtils";
import { readPrivateStoreKey } from "@/lib/auth/serverCostSheet";

export const dynamic = "force-dynamic";

function toIsoDateOnly(input: any): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  if (input) {
    const parsed = new Date(input);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().split("T")[0];
    }
  }
  return new Date().toISOString().split("T")[0];
}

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
      .order("date", { ascending: false });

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

    const referenceNo = String(body.referenceNo || body.reference_no || "").trim();
    const clientName = String(body.clientName || body.client_name || "Partner Store").trim();
    const isRefund = amount < 0;

    // Derive authoritative slip allocations on the server bounded strictly by Math.abs(amount)
    // (never trust client-supplied paidAmount / balanceDue / status).
    const { data: candidateSlips } = await supa
      .from("b2b_dispatches")
      .select("id, slip_number, client_name, total_amount, paid_amount, balance_due, status, date")
      .eq("business_id", businessId)
      .neq("status", "paid")
      .order("date", { ascending: true });

    const serverAllocations = computeB2BPaymentAllocations({
      slips: candidateSlips || [],
      amount,
      clientName,
      referenceNo,
    });

    if (isRefund && serverAllocations.length === 0 && !caller.isAdmin && !caller.isSuperAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Only store administrators can record unallocated refunds." },
        { status: 403 }
      );
    }

    const paymentPayload = {
      id,
      business_id: businessId,
      date: toIsoDateOnly(body.date),
      client_id: body.clientId || body.client_id || "",
      client_name: clientName,
      amount,
      payment_method: body.paymentMethod || body.payment_method || "UPI",
      reference_no: referenceNo,
      notes: body.notes || "",
      allocated_slips: serverAllocations.map((a) => ({ slipId: a.id, amount: a.amount })),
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
    const fallbackAllocations = computeB2BPaymentAllocations({
      slips: existingInvoices.filter((s: any) => String(s?.status || "").toLowerCase() !== "paid"),
      amount,
      clientName,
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
