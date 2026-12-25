import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { supabaseAdmin } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller } = auth;
    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const { searchParams } = new URL(req.url);
    const dateStr = searchParams.get("date");

    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return NextResponse.json({ error: "Invalid date parameter" }, { status: 400 });
    }

    const adminSupa = supabaseAdmin();
    const [salesRes, expRes] = await Promise.all([
      adminSupa
        .from("daily_sales")
        .select("*")
        .eq("business_id", caller.businessId)
        .eq("sale_date", dateStr)
        .maybeSingle(),
      adminSupa
        .from("daily_expenses")
        .select("price_cents, quantity, expense_type, payment_mode")
        .eq("business_id", caller.businessId)
        .eq("expense_date", dateStr),
    ]);

    if (salesRes.error) {
      return NextResponse.json({ error: salesRes.error.message }, { status: 500 });
    }

    const row = salesRes.data;
    const sanitizedRow = row
      ? isAdmin
        ? row
        : {
            id: row.id,
            business_id: row.business_id,
            sale_date: row.sale_date,
            drawer_cash_cents: row.drawer_cash_cents,
            daily_expense_cents: row.daily_expense_cents,
            total_cash_cents: row.total_cash_cents,
            cash_submitted_by: row.cash_submitted_by,
            denominations: row.denominations,
            notes: row.notes,
            created_at: row.created_at,
            updated_at: row.updated_at,
          }
      : null;

    let cashExpensesCents = 0;
    if (!expRes.error && Array.isArray(expRes.data)) {
      for (const e of expRes.data) {
        const mode = String((e as any).payment_mode || (e as any).expense_type || "").toLowerCase();
        if (!mode || mode.includes("cash")) {
          cashExpensesCents += (Number((e as any).price_cents) || 0) * (Number((e as any).quantity) || 1);
        }
      }
    }

    return NextResponse.json({
      ok: true,
      settlement: sanitizedRow,
      cashExpensesCents,
    });
  } catch (err: any) {
    console.error("GET /api/sales/settlement error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller } = auth;
    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const body = await req.json().catch(() => ({}));

    const saleDate = String(body.sale_date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) {
      return NextResponse.json({ error: "Invalid sale_date" }, { status: 400 });
    }

    const kind = String(body.kind || "cash");
    if ((kind === "upi" || kind === "clear_cash") && !isAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Only store administrators can perform this action." },
        { status: 403 }
      );
    }

    const adminSupa = supabaseAdmin();
    const { data: existing, error: fetchErr } = await adminSupa
      .from("daily_sales")
      .select("*")
      .eq("business_id", caller.businessId)
      .eq("sale_date", saleDate)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    if (kind === "cash") {
      if (existing && existing.total_cash_cents !== null && !isAdmin) {
        return NextResponse.json(
          { error: "Forbidden: Only store administrators can edit a saved cash entry." },
          { status: 403 }
        );
      }

      const drawerCashCents = Math.max(0, Math.round(Number(body.drawer_cash_cents) || 0));
      const dailyExpenseCents = Math.max(0, Math.round(Number(body.daily_expense_cents) || 0));
      const totalCashCents = Math.max(0, Math.round(Number(body.total_cash_cents) || 0));
      const payload: Record<string, any> = {
        business_id: caller.businessId,
        sale_date: saleDate,
        drawer_cash_cents: drawerCashCents,
        daily_expense_cents: dailyExpenseCents,
        total_cash_cents: totalCashCents,
        cash_submitted_by: caller.id,
        ...(existing ? { updated_at: new Date().toISOString() } : {}),
      };
      if (body.denominations !== undefined) {
        payload.denominations = body.denominations;
      }
      if (body.notes !== undefined) {
        payload.notes = body.notes;
      }

      let { error: saveErr } = existing
        ? await adminSupa.from("daily_sales").update(payload).eq("id", existing.id)
        : await adminSupa.from("daily_sales").insert(payload);

      if (
        saveErr &&
        (saveErr.message?.includes("drawer_cash_cents") ||
          saveErr.message?.includes("daily_expense_cents") ||
          saveErr.message?.includes("denominations") ||
          saveErr.message?.includes("notes"))
      ) {
        const fallbackPayload: Record<string, any> = {
          business_id: caller.businessId,
          sale_date: saleDate,
          total_cash_cents: totalCashCents,
          cash_submitted_by: caller.id,
          ...(existing ? { updated_at: new Date().toISOString() } : {}),
        };
        const fbRes = existing
          ? await adminSupa.from("daily_sales").update(fallbackPayload).eq("id", existing.id)
          : await adminSupa.from("daily_sales").insert(fallbackPayload);
        saveErr = fbRes.error;
      }

      if (saveErr) {
        return NextResponse.json({ error: saveErr.message }, { status: 500 });
      }

      return NextResponse.json({ ok: true });
    }

    if (kind === "clear_cash") {
      if (!existing) {
        return NextResponse.json({ ok: true, message: "Nothing to clear" });
      }
      const { error: clrErr } = await adminSupa
        .from("daily_sales")
        .update({
          total_cash_cents: null,
          drawer_cash_cents: null,
          daily_expense_cents: null,
          cash_submitted_by: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);
      if (clrErr) {
        return NextResponse.json({ error: clrErr.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true });
    }

    if (kind === "upi") {
      const upiCents = Math.max(0, Math.round(Number(body.upi_amount_cents) || 0));
      const payload: Record<string, any> = {
        business_id: caller.businessId,
        sale_date: saleDate,
        upi_amount_cents: upiCents,
        upi_submitted_by: caller.id,
      };

      const op = existing
        ? adminSupa.from("daily_sales").update(payload).eq("id", existing.id)
        : adminSupa.from("daily_sales").insert(payload);

      const { error: saveErr } = await op;
      if (saveErr) {
        return NextResponse.json({ error: saveErr.message }, { status: 500 });
      }

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Invalid settlement kind" }, { status: 400 });
  } catch (err: any) {
    console.error("POST /api/sales/settlement error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
