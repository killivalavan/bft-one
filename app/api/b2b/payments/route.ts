import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";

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
      .order("date", { ascending: false });

    if (!tableError && tableData) {
      return NextResponse.json({ ok: true, payments: tableData, source: "table" });
    }

    // 2. Dual-engine fallback
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const payments = biz?.enabled_modules?._b2b_data?.payments || [];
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

    const targetSlips = (candidateSlips || []).filter((s: any) => {
      if (referenceNo) {
        return String(s.slip_number || "").trim() === referenceNo;
      }
      return String(s.client_name || "").toLowerCase().trim() === clientName.toLowerCase();
    });

    const serverAllocations: Array<{ id: string; amount: number; slip: any }> = [];
    let remaining = Math.abs(amount);

    for (const slip of targetSlips) {
      if (remaining <= 0) break;
      const slipTotal = Number(slip.total_amount ?? 0);
      if (isRefund) {
        if (slipTotal >= 0) continue;
        const absDue = Math.abs(Number(slip.balance_due ?? slipTotal));
        if (absDue <= 0) continue;
        const apply = Math.min(remaining, absDue);
        remaining -= apply;
        serverAllocations.push({ id: slip.id, amount: apply, slip });
      } else {
        if (slipTotal < 0) continue;
        const slipPaid = Math.max(0, Number(slip.paid_amount ?? 0));
        const slipDue = Math.max(0, Number(slip.balance_due ?? Math.max(0, slipTotal - slipPaid)));
        if (slipDue <= 0) continue;
        const apply = Math.min(remaining, slipDue);
        remaining -= apply;
        serverAllocations.push({ id: slip.id, amount: apply, slip });
      }
    }

    if (isRefund && serverAllocations.length === 0 && !caller.isAdmin && !caller.isSuperAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Only store administrators can record unallocated refunds." },
        { status: 403 }
      );
    }

    const paymentPayload = {
      id,
      business_id: businessId,
      date: body.date || new Date().toISOString().split("T")[0],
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

    // 2. Legacy modules fallback (only if relational b2b_payments table is unavailable)
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const b2bData = biz?.enabled_modules?._b2b_data || {};
    const existingPayments: any[] = Array.isArray(b2bData.payments) ? b2bData.payments : [];
    const updatedPayments = [paymentPayload, ...existingPayments];

    const nextModules = {
      ...(biz?.enabled_modules || {}),
      _b2b_data: {
        ...b2bData,
        payments: updatedPayments,
        lastUpdated: new Date().toISOString(),
      },
    };

    await supa
      .from("businesses")
      .update({ enabled_modules: nextModules })
      .eq("id", businessId);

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
