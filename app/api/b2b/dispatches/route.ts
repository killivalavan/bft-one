import { NextResponse, after } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { normalizeDispatch } from "@/lib/utils/b2bSlipWhatsapp";
import { applyChannelInventorySaleDeduction } from "@/lib/services/serverChannelInventory";
import { readPrivateStoreKey } from "@/lib/auth/serverCostSheet";

export const dynamic = "force-dynamic";

export { normalizeDispatch };

function toIsoDateOnly(input: any): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  if (input) {
    const parsed = new Date(input);
    if (!isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, "0");
      const d = String(parsed.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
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
        { error: "Forbidden: Cannot access dispatches belonging to another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    // 1. Try relational table
    const { data: tableData, error: tableError } = await supa
      .from("b2b_dispatches")
      .select("*")
      .eq("business_id", businessId)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false });

    if (!tableError && tableData && tableData.length > 0) {
      const b2bRows = tableData.filter((d: any) => !d.channel || d.channel === "b2b");
      if (b2bRows.length > 0) {
        return NextResponse.json({ ok: true, dispatches: b2bRows.map(normalizeDispatch), source: "table" });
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
    const dispatches = Array.isArray(privateData?.invoices) ? privateData.invoices : [];
    return NextResponse.json({ ok: true, dispatches: dispatches.map(normalizeDispatch), source: "modules_fallback" });
  } catch (err: any) {
    console.error("GET /api/b2b/dispatches error:", err);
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
        { error: "Forbidden: Cannot create dispatches for another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const id = body.id || `inv-disp-${Date.now()}`;
    const slipNumber = body.invoiceNumber || body.slip_number || `DSP-${Date.now().toString().slice(-5)}`;

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) {
      return NextResponse.json(
        { error: "Dispatches must include between 1 and 200 line items." },
        { status: 400 }
      );
    }

    const hasExplicitItemFlags = rawItems.some(
      (raw: any) =>
        raw &&
        (typeof raw.isReturn === "boolean" ||
          typeof raw.is_return === "boolean" ||
          Number(raw.amount) < 0)
    );
    const titleUpper = String(body.title || "").toUpperCase();
    const slipLevelPureReturn = Boolean(
      !hasExplicitItemFlags &&
        (body.isReturn ||
          body.is_return ||
          slipNumber.startsWith("RET-") ||
          (titleUpper.includes("RETURN") && !titleUpper.includes("DELIVERY")) ||
          Number(body.totalAmount ?? body.total_amount ?? 0) < 0)
    );

    const items = [];
    for (const raw of rawItems) {
      const qty = Number(raw?.qty);
      const rate = Number(raw?.rate);
      if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(rate) || rate < 0) {
        return NextResponse.json(
          { error: "Each dispatch item must have a positive quantity and non-negative rate." },
          { status: 400 }
        );
      }
      const itemIsReturn = Boolean(
        raw?.isReturn === true ||
          raw?.is_return === true ||
          Number(raw?.amount) < 0 ||
          (raw?.isReturn !== false && raw?.is_return !== false && slipLevelPureReturn)
      );
      const lineAbs = Math.round(qty * rate * 100) / 100;
      items.push({
        ...raw,
        qty,
        rate,
        amount: itemIsReturn ? -lineAbs : lineAbs,
        isReturn: itemIsReturn,
      });
    }

    const deliveredItems = items.filter((it) => !it.isReturn);
    const returnedItems = items.filter((it) => it.isReturn);
    const grossDelivered = Math.round(deliveredItems.reduce((sum, it) => sum + Math.abs(it.amount), 0) * 100) / 100;
    const returnDeduction = Math.round(returnedItems.reduce((sum, it) => sum + Math.abs(it.amount), 0) * 100) / 100;

    if ((!Number.isFinite(grossDelivered) && !Number.isFinite(returnDeduction)) || (grossDelivered <= 0 && returnDeduction <= 0)) {
      return NextResponse.json(
        { error: "Dispatch must have a non-zero delivered or returned value." },
        { status: 400 }
      );
    }

    const isMixed = deliveredItems.length > 0 && returnedItems.length > 0;
    const isPureReturn = deliveredItems.length === 0 && returnedItems.length > 0;
    const totalAmount = Math.round((grossDelivered - returnDeduction) * 100) / 100;
    const isReturn = isPureReturn || totalAmount < 0;

    const rawPaid = Number(body.paidAmount ?? body.paid_amount ?? 0);
    if (!Number.isFinite(rawPaid) || rawPaid < 0) {
      return NextResponse.json(
        { error: "Paid amount cannot be negative." },
        { status: 400 }
      );
    }

    let paidAmount = 0;
    let balanceDue = 0;
    let status: "paid" | "pending" | "unpaid" = "pending";

    if (totalAmount > 0) {
      paidAmount = Math.min(rawPaid, totalAmount);
      balanceDue = Math.round(Math.max(0, totalAmount - paidAmount) * 100) / 100;
      status = balanceDue <= 0 ? "paid" : "pending";
    } else if (totalAmount === 0) {
      paidAmount = 0;
      balanceDue = 0;
      status = "paid";
    } else {
      const absCredit = Math.abs(totalAmount);
      paidAmount = Math.min(rawPaid, absCredit);
      balanceDue = paidAmount >= absCredit ? 0 : -Math.round((absCredit - paidAmount) * 100) / 100;
      status = paidAmount >= absCredit ? "paid" : "unpaid";
    }

    const isoDate = toIsoDateOnly(body.dateIso || body.date);
    const isoDueDate = body.dueDate ? toIsoDateOnly(body.dueDate) : null;
    const nowIso = new Date().toISOString();
    const createdAtIso =
      typeof body.createdAt === "string" && !isNaN(new Date(body.createdAt).getTime())
        ? body.createdAt
        : typeof body.created_at === "string" && !isNaN(new Date(body.created_at).getTime())
          ? body.created_at
          : nowIso;

    const dispatchPayload = {
      id,
      business_id: businessId,
      slip_number: slipNumber,
      date: isoDate,
      due_date: isoDueDate,
      client_id: body.clientId || body.client_id || "",
      client_name: body.customerName || body.client_name || "Partner Store",
      client_phone: body.customerPhone || body.client_phone || "",
      client_address: body.customerAddress || body.client_address || "",
      items,
      subtotal: totalAmount,
      tax_amount: 0,
      total_amount: totalAmount,
      paid_amount: paidAmount,
      balance_due: balanceDue,
      status,
      delivery_status: body.deliveryStatus || (isPureReturn ? "returned" : "dispatched"),
      notes: body.notes || "",
      vehicle_no: body.vehicleNo || "",
      driver_name: body.driverName || "",
      created_at: createdAtIso,
      updated_at: nowIso,
    };

    // 1. Try relational table upsert
    const { data: tableData, error: tableError } = await supa
      .from("b2b_dispatches")
      .upsert(dispatchPayload, { onConflict: "id" })
      .select()
      .maybeSingle();

    if (!tableError) {
      if (deliveredItems.length > 0) {
        after(() =>
          applyChannelInventorySaleDeduction({ supa, businessId, channel: "b2b", items: deliveredItems })
        );
      }
      return NextResponse.json({ ok: true, dispatch: normalizeDispatch(tableData || dispatchPayload), source: "table" });
    }

    console.warn("POST /api/b2b/dispatches relational upsert fallback:", tableError.message);

    // 2. Dual-engine fallback: business_private_store._b2b_data -> enabled_modules._b2b_data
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
    const existing: any[] = Array.isArray(b2bData.invoices) ? b2bData.invoices : [];

    // Also format in the shape expected by B2B UI components
    const legacyUiRecord = {
      ...dispatchPayload,
      invoiceNumber: slipNumber,
      customerName: dispatchPayload.client_name,
      customerPhone: dispatchPayload.client_phone,
      isReturn,
      isMixed,
      grossDelivered,
      returnDeduction,
      totalAmount,
      paidAmount,
      balanceDue,
      createdAt: createdAtIso,
    };

    const updatedInvoices = [
      legacyUiRecord,
      ...existing.filter((item) => item.id !== id && item.invoiceNumber !== slipNumber),
    ];

    const nextB2BData = {
      ...b2bData,
      invoices: updatedInvoices,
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
      const nextModules = {
        ...(biz?.enabled_modules || {}),
        _b2b_data: nextB2BData,
      };
      const { error: updateError } = await supa
        .from("businesses")
        .update({ enabled_modules: nextModules })
        .eq("id", businessId);

      if (updateError) {
        return NextResponse.json({ error: updateError.message }, { status: 500 });
      }
    }

    if (deliveredItems.length > 0) {
      after(() =>
        applyChannelInventorySaleDeduction({ supa, businessId, channel: "b2b", items: deliveredItems })
      );
    }

    return NextResponse.json({ ok: true, dispatch: normalizeDispatch(legacyUiRecord), source: "modules_fallback" });
  } catch (err: any) {
    console.error("POST /api/b2b/dispatches error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
