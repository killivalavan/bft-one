import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { readPrivateStoreKey } from "@/lib/auth/serverCostSheet";
import { toLocalIsoDate } from "@/lib/utils/bakerUtils";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot access expenses of another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    // 1. Try relational table
    const { data: tableData, error: tableError } = await supa
      .from("b2b_expenses")
      .select("*")
      .eq("business_id", businessId)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false });

    if (!tableError && tableData && tableData.length > 0) {
      return NextResponse.json({ ok: true, expenses: tableData, source: "table" });
    }

    // 2. Fallback to daily_expenses if b2b_expenses has no records yet
    const { data: dailyExp } = await supa
      .from("daily_expenses")
      .select("*")
      .eq("business_id", businessId)
      .order("expense_date", { ascending: false });

    if (dailyExp && dailyExp.length > 0) {
      const mapped = dailyExp.map((d: any) => ({
        id: d.id,
        business_id: businessId,
        date: d.expense_date,
        name: d.item_name || "Bakery Operating Expense",
        category: d.item_name?.toLowerCase().includes("box") ? "Packaging & Boxes" : "Raw Materials & Supplies",
        amount: ((Number(d.price_cents) || 0) * (Number(d.quantity) || 1)) / 100,
        notes: "Auto-synced from daily_expenses",
        created_at: d.created_at,
      }));
      supa.from("b2b_expenses").upsert(mapped, { onConflict: "id" }).then(() => {});
      return NextResponse.json({ ok: true, expenses: mapped, source: "daily_expenses_fallback" });
    }

    // 3. Dual-engine fallback (via business_private_store)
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
    const expenses = Array.isArray(privateData?.expenses) ? privateData.expenses : [];
    return NextResponse.json({ ok: true, expenses, source: "modules_fallback" });
  } catch (err: any) {
    console.error("GET /api/b2b/expenses error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot record expenses for another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "A positive expense amount is required" },
        { status: 400 }
      );
    }

    const id = body.id || `exp-${Date.now()}`;
    const expensePayload = {
      id,
      business_id: businessId,
      date: toLocalIsoDate(body.dateIso || body.date),
      name: body.name?.trim() || "Bakery Operating Expense",
      category: body.category || "Raw Materials",
      amount,
      notes: body.notes || "",
      created_at: new Date().toISOString(),
    };

    // 1. Try relational table upsert (idempotent for offline sync retries)
    const { data: tableData, error: tableError } = await supa
      .from("b2b_expenses")
      .upsert(expensePayload, { onConflict: "id" })
      .select()
      .maybeSingle();

    if (!tableError) {
      return NextResponse.json({
        ok: true,
        expense: tableData || expensePayload,
        source: "table",
      });
    }

    // 2. Dual-engine fallback (strictly via business_private_store so expenses are never exposed in enabled_modules)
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
    const existing: any[] = Array.isArray(b2bData.expenses) ? b2bData.expenses : [];
    const updated = [expensePayload, ...existing.filter((e) => e.id !== id)];

    const { error: privateErr } = await supa.from("business_private_store").upsert(
      {
        business_id: businessId,
        key: "_b2b_data",
        data: {
          ...b2bData,
          expenses: updated,
          lastUpdated: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,key" }
    );

    if (privateErr) {
      return NextResponse.json({ error: tableError.message || privateErr.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      expense: expensePayload,
      source: "modules_fallback",
    });
  } catch (err: any) {
    console.error("POST /api/b2b/expenses error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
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
    const id = searchParams.get("id");
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot delete expenses of another business." },
        { status: 403 }
      );
    }

    if (!id) {
      return NextResponse.json({ error: "Expense ID is required" }, { status: 400 });
    }

    const businessId = caller.businessId;

    await supa
      .from("b2b_expenses")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId);

    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    // Remove from business_private_store (_b2b_data & _b2c_data) so fallback deletes persist
    for (const storeKey of ["_b2b_data", "_b2c_data"] as const) {
      const privateData = await readPrivateStoreKey<any>(
        supa,
        businessId,
        storeKey,
        biz?.enabled_modules?.[storeKey]
      );
      const existingList: any[] = Array.isArray(privateData?.expenses) ? privateData.expenses : [];
      const filteredList = existingList.filter((e: any) => String(e?.id) !== String(id));
      if (existingList.length !== filteredList.length) {
        await supa.from("business_private_store").upsert(
          {
            business_id: businessId,
            key: storeKey,
            data: {
              ...privateData,
              expenses: filteredList,
              lastUpdated: new Date().toISOString(),
            },
            updated_at: new Date().toISOString(),
          },
          { onConflict: "business_id,key" }
        );
      }
    }

    if (biz?.enabled_modules) {
      const mods = biz.enabled_modules || {};
      const b2bData = mods._b2b_data || {};
      const b2cData = mods._b2c_data || {};
      const nextB2BExpenses = Array.isArray(b2bData.expenses)
        ? b2bData.expenses.filter((e: any) => String(e?.id) !== String(id))
        : [];
      const nextB2CExpenses = Array.isArray(b2cData.expenses)
        ? b2cData.expenses.filter((e: any) => String(e?.id) !== String(id))
        : [];

      const b2bChanged = Array.isArray(b2bData.expenses) && nextB2BExpenses.length !== b2bData.expenses.length;
      const b2cChanged = Array.isArray(b2cData.expenses) && nextB2CExpenses.length !== b2cData.expenses.length;
      if (b2bChanged || b2cChanged) {
        await supa
          .from("businesses")
          .update({
            enabled_modules: {
              ...mods,
              ...(b2bChanged ? { _b2b_data: { ...b2bData, expenses: nextB2BExpenses } } : {}),
              ...(b2cChanged ? { _b2c_data: { ...b2cData, expenses: nextB2CExpenses } } : {}),
            },
          })
          .eq("id", businessId);
      }
    }

    return NextResponse.json({ ok: true, id });
  } catch (err: any) {
    console.error("DELETE /api/b2b/expenses error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
