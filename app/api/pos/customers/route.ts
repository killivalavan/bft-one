import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import {
  aggregateCustomerMetrics,
  normalizeCustomerPhone,
  normalizeLoyaltyConfig,
  validateIndianMobile,
  type CustomerOrderHistoryItem,
  type CustomerProfileRecord,
  type LoyaltyChannel,
  type LoyaltyLedgerEntry,
  type OrderForAggregation,
} from "@/lib/services/customerLoyaltyEngine";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseChannel(raw: string | null | undefined): LoyaltyChannel {
  if (raw === "b2c") return "b2c";
  if (raw === "b2b") return "b2b";
  return "pos";
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Internal server error";
}

interface RawPosOrder {
  id: string;
  total_cents?: number | null;
  subtotal_cents?: number | null;
  tax_cents?: number | null;
  discount_cents?: number | null;
  payment_mode?: string | null;
  status?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  table_number?: string | null;
  token_number?: number | null;
  order_number?: string | null;
  created_at: string;
  order_items?: Array<{
    qty?: number | null;
    price_cents?: number | null;
    products?: { name?: string | null } | null;
  }> | null;
}

interface RawDispatchRow {
  id: string;
  slip_number?: string | null;
  client_id?: string | null;
  client_name?: string | null;
  client_phone?: string | null;
  date?: string | null;
  created_at?: string | null;
  total_amount?: number | null;
  status?: string | null;
  items?: Array<{ name?: string; qty?: number; rate?: number; amount?: number }> | null;
  b2c_meta?: { payment_mode?: string } | null;
}

function formatPosOrder(
  o: RawPosOrder,
  ledgerByOrder: Map<string, { earned: number; redeemed: number }>
): CustomerOrderHistoryItem {
  const total = Math.round(((Number(o.total_cents) || 0) / 100) * 100) / 100;
  const subtotal =
    o.subtotal_cents !== undefined && o.subtotal_cents !== null
      ? Math.round((Number(o.subtotal_cents) / 100) * 100) / 100
      : total;
  const tax = Math.round(((Number(o.tax_cents) || 0) / 100) * 100) / 100;
  const discount = Math.round(((Number(o.discount_cents) || 0) / 100) * 100) / 100;
  const pts = ledgerByOrder.get(o.id);

  return {
    id: o.id,
    order_code: o.order_number || `ORD-${o.id.slice(0, 8).toUpperCase()}`,
    order_number: o.order_number ?? null,
    token_number: o.token_number ?? null,
    created_at: o.created_at,
    payment_mode: String(o.payment_mode || "cash").toUpperCase(),
    status: String(o.status || "completed"),
    table_number: o.table_number ?? null,
    subtotal,
    tax,
    discount,
    total,
    points_earned: pts?.earned || 0,
    points_redeemed: pts?.redeemed || 0,
    items: (o.order_items || []).map((it) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const unitPrice = Math.round(((Number(it.price_cents) || 0) / 100) * 100) / 100;
      return {
        name: it.products?.name || "Menu Item",
        qty,
        unit_price: unitPrice,
        line_total: Math.round(unitPrice * qty * 100) / 100,
      };
    }),
  };
}

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const channel = parseChannel(searchParams.get("channel"));
    const requestedBizId = searchParams.get("business_id");
    const detailPhone = normalizeCustomerPhone(searchParams.get("phone"));
    const detailCustomerId = searchParams.get("customer_id")?.trim() || "";
    const detailName = searchParams.get("name")?.trim() || "";

    if (
      requestedBizId &&
      requestedBizId !== "default" &&
      requestedBizId !== caller.businessId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const businessId = caller.businessId;

    const [bizRes, custRes] = await Promise.all([
      supa.from("businesses").select("enabled_modules").eq("id", businessId).maybeSingle(),
      supa
        .from("pos_customers")
        .select("*")
        .eq("business_id", businessId)
        .eq("channel", channel)
        .order("updated_at", { ascending: false }),
    ]);

    const enabledModules = (bizRes.data?.enabled_modules || {}) as Record<string, unknown>;
    const loyaltyConfig = normalizeLoyaltyConfig(enabledModules.loyalty_config);
    const savedCustomers: CustomerProfileRecord[] = ((custRes.data || []) as Array<Record<string, unknown>>).map(
      (c) => ({
        id: String(c.id),
        business_id: String(c.business_id || businessId),
        channel,
        phone: String(c.phone || ""),
        name: String(c.name || "Customer"),
        email: c.email ? String(c.email) : null,
        notes: String(c.notes || ""),
        tags: Array.isArray(c.tags) ? c.tags.map(String) : [],
        points_balance: Number(c.points_balance) || 0,
        lifetime_points_earned: Number(c.lifetime_points_earned) || 0,
        lifetime_points_redeemed: Number(c.lifetime_points_redeemed) || 0,
        created_at: c.created_at ? String(c.created_at) : undefined,
        updated_at: c.updated_at ? String(c.updated_at) : undefined,
      })
    );

    // SINGLE CUSTOMER FULL HISTORY + POINTS LEDGER
    if (detailCustomerId || detailPhone || detailName) {
      const matchedCustomer = savedCustomers.find(
        (c) =>
          (detailCustomerId && c.id === detailCustomerId) ||
          (detailPhone && normalizeCustomerPhone(c.phone) === detailPhone)
      );

      let ledger: LoyaltyLedgerEntry[] = [];
      if (matchedCustomer && UUID_REGEX.test(matchedCustomer.id)) {
        const { data: ledgerRows } = await supa
          .from("customer_loyalty_ledger")
          .select("*")
          .eq("business_id", businessId)
          .eq("customer_id", matchedCustomer.id)
          .order("created_at", { ascending: false })
          .limit(200);
        ledger = ((ledgerRows || []) as Array<Record<string, unknown>>).map((r) => ({
          id: String(r.id),
          customer_id: String(r.customer_id),
          channel,
          order_id: r.order_id ? String(r.order_id) : null,
          entry_type: (r.entry_type as LoyaltyLedgerEntry["entry_type"]) || "adjust",
          points_delta: Number(r.points_delta) || 0,
          balance_after: Number(r.balance_after) || 0,
          bill_amount: Number(r.bill_amount) || 0,
          note: String(r.note || ""),
          created_by: r.created_by ? String(r.created_by) : null,
          created_at: String(r.created_at || new Date().toISOString()),
        }));
      }

      const ledgerByOrder = new Map<string, { earned: number; redeemed: number }>();
      for (const entry of ledger) {
        if (!entry.order_id) continue;
        const cur = ledgerByOrder.get(entry.order_id) || { earned: 0, redeemed: 0 };
        if (entry.entry_type === "earn") cur.earned += Math.max(0, entry.points_delta);
        if (entry.entry_type === "redeem") cur.redeemed += Math.abs(entry.points_delta);
        ledgerByOrder.set(entry.order_id, cur);
      }

      let history: CustomerOrderHistoryItem[] = [];
      const targetPhone = detailPhone || normalizeCustomerPhone(matchedCustomer?.phone);
      const targetName = (detailName || matchedCustomer?.name || "").trim().toLowerCase();

      if (channel === "pos") {
        const { data: orderRowsInit, error: ordErr } = await supa
          .from("orders")
          .select("*, order_items(qty, price_cents, products(name))")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(1000);

        let orderRows = orderRowsInit;
        if (ordErr) {
          const fallback = await supa
            .from("orders")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", { ascending: false })
            .limit(1000);
          orderRows = fallback.data as typeof orderRows;
        }

        const filtered = ((orderRows || []) as unknown as RawPosOrder[]).filter((o) => {
          if (matchedCustomer && o.customer_id && o.customer_id === matchedCustomer.id) return true;
          if (ledgerByOrder.has(o.id)) return true;
          const op = normalizeCustomerPhone(o.customer_phone);
          if (targetPhone && op) return op === targetPhone;
          if (!targetPhone && targetName) {
            return String(o.customer_name || "").trim().toLowerCase() === targetName;
          }
          return false;
        });
        history = filtered.map((o) => formatPosOrder(o, ledgerByOrder));
      } else {
        let dispQuery = supa
          .from("b2b_dispatches")
          .select("id, slip_number, client_id, client_name, client_phone, date, created_at, total_amount, status, items, b2c_meta")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(500);
        if (channel === "b2c") {
          dispQuery = dispQuery.eq("channel", "b2c");
        } else {
          dispQuery = dispQuery.or("channel.is.null,channel.eq.b2b");
        }
        const { data: dispRows } = await dispQuery;
        const filtered = ((dispRows || []) as unknown as RawDispatchRow[]).filter((d) => {
          const dp = normalizeCustomerPhone(d.client_phone);
          if (targetPhone && dp) return dp === targetPhone;
          if (detailCustomerId && d.client_id === detailCustomerId) return true;
          if (targetName) return String(d.client_name || "").trim().toLowerCase() === targetName;
          return false;
        });

        history = filtered.map((d) => {
          const pts = ledgerByOrder.get(d.id);
          const total = Math.round((Number(d.total_amount) || 0) * 100) / 100;
          return {
            id: d.id,
            order_code: d.slip_number || `SLP-${d.id.slice(0, 8).toUpperCase()}`,
            created_at: d.created_at || (d.date ? `${d.date}T12:00:00.000Z` : new Date().toISOString()),
            payment_mode: String(d.b2c_meta?.payment_mode || d.status || "RECORDED").toUpperCase(),
            status: String(d.status || "completed"),
            table_number: null,
            subtotal: total,
            tax: 0,
            discount: 0,
            total,
            points_earned: pts?.earned || 0,
            points_redeemed: pts?.redeemed || 0,
            items: (Array.isArray(d.items) ? d.items : []).map((it) => ({
              name: String(it.name || "Item"),
              qty: Math.max(1, Number(it.qty) || 1),
              unit_price: Number(it.rate) || 0,
              line_total: Number(it.amount) || 0,
            })),
          };
        });
      }

      return NextResponse.json({
        ok: true,
        channel,
        loyaltyConfig,
        customer: matchedCustomer || null,
        history,
        ledger,
      });
    }

    // DIRECTORY LIST MODE
    let ordersForAgg: OrderForAggregation[] = [];
    if (channel === "pos") {
      const [ordersRes, ledgerLinksRes] = await Promise.all([
        supa
          .from("orders")
          .select("*, order_items(qty, products(name))")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(2000),
        supa
          .from("customer_loyalty_ledger")
          .select("order_id, customer_id")
          .eq("business_id", businessId)
          .eq("channel", "pos")
          .not("order_id", "is", null)
          .limit(2000),
      ]);

      let orderRows = ordersRes.data;
      if (ordersRes.error) {
        const fallback = await supa
          .from("orders")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(2000);
        orderRows = fallback.data as typeof orderRows;
      }

      const customerById = new Map(savedCustomers.map((c) => [c.id, c]));
      const customerByOrderId = new Map<string, CustomerProfileRecord>();
      for (const row of (ledgerLinksRes.data || []) as Array<{
        order_id?: string | null;
        customer_id?: string | null;
      }>) {
        if (!row.order_id || !row.customer_id) continue;
        const cust = customerById.get(String(row.customer_id));
        if (cust) customerByOrderId.set(String(row.order_id), cust);
      }

      ordersForAgg = ((orderRows || []) as unknown as RawPosOrder[]).map((o) => {
        const linkedCust =
          (o.customer_id ? customerById.get(o.customer_id) : undefined) ||
          customerByOrderId.get(o.id);
        return {
          id: o.id,
          customer_name: o.customer_name || linkedCust?.name || null,
          customer_phone: o.customer_phone || linkedCust?.phone || null,
          total_rupees: Math.round(((Number(o.total_cents) || 0) / 100) * 100) / 100,
          created_at: o.created_at,
          status: o.status,
          items: (o.order_items || []).map((it) => ({
            name: it.products?.name || "Menu Item",
            qty: Math.max(1, Number(it.qty) || 1),
          })),
        };
      });
    }

    const customers = aggregateCustomerMetrics({
      channel,
      savedCustomers,
      orders: ordersForAgg,
    });

    return NextResponse.json({
      ok: true,
      channel,
      loyaltyConfig,
      customers,
    });
  } catch (err: unknown) {
    console.error("GET /api/pos/customers error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || "upsert_customer");
    const channel = parseChannel(typeof body.channel === "string" ? body.channel : "pos");
    const businessId = caller.businessId;

    // 1. Save Loyalty Settings
    if (action === "save_loyalty_settings") {
      const nextConfig = normalizeLoyaltyConfig(body.config);
      const { data: biz } = await supa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", businessId)
        .maybeSingle();

      const { error } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...((biz?.enabled_modules || {}) as Record<string, unknown>),
            loyalty_config: nextConfig,
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", businessId);

      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, loyaltyConfig: nextConfig });
    }

    // 2. Upsert Customer Profile
    if (action === "upsert_customer") {
      const cleanName = String(body.name || "").trim().slice(0, 120);
      const phoneCheck = validateIndianMobile(
        typeof body.phone === "string" ? body.phone : "",
        { required: true }
      );
      if (!cleanName) {
        return NextResponse.json({ error: "Customer name is required." }, { status: 400 });
      }
      if (!phoneCheck.valid) {
        return NextResponse.json(
          { error: phoneCheck.error || "Valid 10-digit mobile number is required." },
          { status: 400 }
        );
      }
      const normPhone = phoneCheck.normalized;

      const rawId = typeof body.id === "string" ? body.id.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().slice(0, 120) || null : null;
      const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
      const tags = Array.isArray(body.tags)
        ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
        : [];
      const nowIso = new Date().toISOString();

      if (UUID_REGEX.test(rawId)) {
        const { data, error } = await supa
          .from("pos_customers")
          .update({
            name: cleanName,
            phone: normPhone,
            email,
            notes,
            tags,
            updated_at: nowIso,
          })
          .eq("id", rawId)
          .eq("business_id", businessId)
          .select()
          .maybeSingle();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ ok: true, customer: data });
      }

      const { data, error } = await supa
        .from("pos_customers")
        .upsert(
          {
            business_id: businessId,
            channel,
            phone: normPhone,
            name: cleanName,
            email,
            notes,
            tags,
            updated_at: nowIso,
          },
          { onConflict: "business_id,channel,phone" }
        )
        .select()
        .maybeSingle();

      if (error) return NextResponse.json({ error: error.message }, { status: 500 });

      // Optional: backfill past name-only walk-in orders when enrolling a phone number
      const backfillName =
        typeof body.backfill_name === "string" ? body.backfill_name.trim() : "";
      if (data && backfillName && channel === "pos") {
        const { error: bfErr } = await supa
          .from("orders")
          .update({ customer_id: data.id, customer_phone: normPhone })
          .eq("business_id", businessId)
          .is("customer_phone", null)
          .ilike("customer_name", backfillName);
        if (bfErr && (bfErr.code === "PGRST204" || bfErr.message?.includes("customer_id"))) {
          await supa
            .from("orders")
            .update({ customer_phone: normPhone })
            .eq("business_id", businessId)
            .is("customer_phone", null)
            .ilike("customer_name", backfillName);
        }
      }

      return NextResponse.json({ ok: true, customer: data });
    }

    // 3. Award Bonus or Manually Redeem / Adjust Points
    if (action === "adjust_points") {
      const rawCustomerId = typeof body.customer_id === "string" ? body.customer_id.trim() : "";
      const normPhone = normalizeCustomerPhone(typeof body.phone === "string" ? body.phone : "");
      const fallbackName = String(body.name || "Customer").trim().slice(0, 120);
      const rawDelta = Math.trunc(Number(body.points_delta) || 0);
      const note = String(body.note || "").trim().slice(0, 200);

      if (rawDelta === 0) {
        return NextResponse.json({ error: "Points amount must be non-zero." }, { status: 400 });
      }

      let customerRow: Record<string, unknown> | null = null;
      if (UUID_REGEX.test(rawCustomerId)) {
        const { data } = await supa
          .from("pos_customers")
          .select("*")
          .eq("id", rawCustomerId)
          .eq("business_id", businessId)
          .maybeSingle();
        customerRow = data as Record<string, unknown> | null;
      }

      if (!customerRow && normPhone) {
        const { data } = await supa
          .from("pos_customers")
          .upsert(
            {
              business_id: businessId,
              channel,
              phone: normPhone,
              name: fallbackName || `Customer ${normPhone.slice(-4)}`,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "business_id,channel,phone" }
          )
          .select()
          .maybeSingle();
        customerRow = data as Record<string, unknown> | null;
      }

      if (!customerRow) {
        return NextResponse.json(
          { error: "Customer phone is required before awarding points." },
          { status: 400 }
        );
      }

      const prevBalance = Number(customerRow.points_balance) || 0;
      const nextBalance = prevBalance + rawDelta;
      if (nextBalance < 0) {
        return NextResponse.json(
          { error: `Insufficient points balance (${prevBalance} pts available).` },
          { status: 400 }
        );
      }

      const prevEarned = Number(customerRow.lifetime_points_earned) || 0;
      const prevRedeemed = Number(customerRow.lifetime_points_redeemed) || 0;
      const entryType: LoyaltyLedgerEntry["entry_type"] =
        rawDelta > 0 ? "bonus" : "redeem";
      const nowIso = new Date().toISOString();

      const { data: updatedCustomer, error: upErr } = await supa
        .from("pos_customers")
        .update({
          points_balance: nextBalance,
          lifetime_points_earned: rawDelta > 0 ? prevEarned + rawDelta : prevEarned,
          lifetime_points_redeemed: rawDelta < 0 ? prevRedeemed + Math.abs(rawDelta) : prevRedeemed,
          updated_at: nowIso,
        })
        .eq("id", String(customerRow.id))
        .eq("business_id", businessId)
        .select()
        .maybeSingle();

      if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

      const { data: ledgerEntry, error: ledErr } = await supa
        .from("customer_loyalty_ledger")
        .insert({
          business_id: businessId,
          channel,
          customer_id: String(customerRow.id),
          entry_type: entryType,
          points_delta: rawDelta,
          balance_after: nextBalance,
          bill_amount: 0,
          note: note || (rawDelta > 0 ? "Admin bonus points" : "Points redeemed by admin"),
          created_by: caller.id,
        })
        .select()
        .maybeSingle();

      if (ledErr) return NextResponse.json({ error: ledErr.message }, { status: 500 });

      return NextResponse.json({
        ok: true,
        customer: updatedCustomer,
        ledgerEntry,
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: unknown) {
    console.error("POST /api/pos/customers error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id")?.trim();

    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Valid customer id is required." }, { status: 400 });
    }

    const { error } = await supa
      .from("pos_customers")
      .delete()
      .eq("id", id)
      .eq("business_id", caller.businessId);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, id });
  } catch (err: unknown) {
    console.error("DELETE /api/pos/customers error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
