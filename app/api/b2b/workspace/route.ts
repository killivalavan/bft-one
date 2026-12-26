import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { redactProducts } from "@/lib/auth/financialRedaction";
import {
  B2B_PRODUCT_PUBLIC_COLUMNS,
  mergeAdminProductCosts,
  readPrivateStoreKey,
} from "@/lib/auth/serverCostSheet";
import { normalizeB2BProduct } from "@/lib/utils/bakerUtils";
import { normalizeDispatch } from "@/lib/utils/b2bSlipWhatsapp";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const { searchParams } = new URL(req.url);
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot access B2B workspace belonging to another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    function sanitizeInvoice(inv: any) {
      const normalized = normalizeDispatch(inv);
      return {
        ...normalized,
        items: Array.isArray(normalized?.items)
          ? normalized.items.map((it: any) => {
              const qty = Number(it.qty || 0);
              const rate = Number(it.rate ?? it.price ?? 0);
              const rawAmount = Number(it.amount !== undefined ? it.amount : qty * rate);
              return {
                ...it,
                qty: Number.isFinite(qty) ? qty : 0,
                rate: Number.isFinite(rate) ? rate : 0,
                amount: Number.isFinite(rawAmount) ? rawAmount : 0,
                isReturn: Boolean(it.isReturn || rawAmount < 0),
              };
            })
          : [],
      };
    }

    // 1. Check primary relational tables
    const [dispatchesRes, productsRes, paymentsRes, expensesRes, broadcastsRes, clientsRes] = await Promise.all([
      supa.from("b2b_dispatches").select("*").eq("business_id", businessId).order("date", { ascending: false }).order("created_at", { ascending: false }),
      supa.from("b2b_products").select(B2B_PRODUCT_PUBLIC_COLUMNS).eq("business_id", businessId),
      supa.from("b2b_payments").select("*").eq("business_id", businessId).order("date", { ascending: false }).order("created_at", { ascending: false }),
      supa.from("b2b_expenses").select("*").eq("business_id", businessId).order("date", { ascending: false }),
      supa.from("b2b_broadcasts").select("*").eq("business_id", businessId).order("created_at", { ascending: false }),
      supa.from("b2b_clients").select("*").eq("business_id", businessId).order("name", { ascending: true }),
    ]);

    const hasTables = !dispatchesRes.error || !productsRes.error;

    if (hasTables) {
      let expenses = expensesRes.data || [];

      // Dual-engine resilience: if b2b_expenses is empty, check daily_expenses & modules fallback
      if (expenses.length === 0) {
        const { data: dailyExp } = await supa
          .from("daily_expenses")
          .select("*")
          .eq("business_id", businessId)
          .order("expense_date", { ascending: false });

        if (dailyExp && dailyExp.length > 0) {
          expenses = dailyExp.map((d: any) => ({
            id: d.id,
            business_id: businessId,
            date: d.expense_date,
            name: d.item_name || "Bakery Operating Expense",
            category: d.item_name?.toLowerCase().includes("box") ? "Packaging & Boxes" : "Raw Materials & Supplies",
            amount: ((Number(d.price_cents) || 0) * (Number(d.quantity) || 1)) / 100,
            notes: "Auto-synced from daily_expenses",
            created_at: d.created_at,
          }));

          // Asynchronously persist to b2b_expenses for subsequent instant relational reads
          supa.from("b2b_expenses").upsert(expenses, { onConflict: "id" }).then(() => {});
        } else {
          const { data: biz } = await supa
            .from("businesses")
            .select("enabled_modules")
            .eq("id", businessId)
            .maybeSingle();
          const privateData = isAdmin
            ? await readPrivateStoreKey<any>(supa, businessId, "_b2b_data", biz?.enabled_modules?._b2b_data)
            : undefined;
          if (Array.isArray(privateData?.expenses) && privateData.expenses.length > 0) {
            expenses = privateData.expenses;
          }
        }
      }

      let products = await mergeAdminProductCosts(supa, isAdmin, productsRes.data || []);
      if (products.length === 0) {
        const { data: bizForProds } = await supa
          .from("businesses")
          .select("enabled_modules")
          .eq("id", businessId)
          .maybeSingle();
        const privateData = isAdmin
          ? await readPrivateStoreKey<any>(supa, businessId, "_b2b_data", bizForProds?.enabled_modules?._b2b_data)
          : bizForProds?.enabled_modules?._b2b_data;
        if (Array.isArray(privateData?.products)) {
          products = privateData.products;
        }
      }

      const normalizedProducts = products.map(normalizeB2BProduct);

      let resolvedStores = (!clientsRes.error && Array.isArray(clientsRes.data) ? clientsRes.data : [])
        .filter((c: any) => !c.channel || c.channel === "b2b")
        .map((c: any) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          address: c.address,
          business_id: c.linked_business_id || undefined,
          created_at: c.created_at,
        }));

      if (resolvedStores.length === 0) {
        const { data: bizForClients } = await supa
          .from("businesses")
          .select("enabled_modules")
          .eq("id", businessId)
          .maybeSingle();
        const fallbackClients =
          (await readPrivateStoreKey<any[]>(
            supa,
            businessId,
            "_b2b_clients",
            bizForClients?.enabled_modules?._b2b_clients
          )) || [];
        if (Array.isArray(fallbackClients) && fallbackClients.length > 0) {
          resolvedStores = [...fallbackClients].sort((a: any, b: any) =>
            (a.name || "").localeCompare(b.name || "")
          );
        }
      }

      let resolvedInvoices = (dispatchesRes.data || [])
        .filter((d: any) => !d.channel || d.channel === "b2b")
        .map(sanitizeInvoice);

      if (resolvedInvoices.length === 0) {
        const { data: bizForDispatches } = await supa
          .from("businesses")
          .select("enabled_modules")
          .eq("id", businessId)
          .maybeSingle();
        const fallbackData = await readPrivateStoreKey<any>(
          supa,
          businessId,
          "_b2b_data",
          bizForDispatches?.enabled_modules?._b2b_data
        );
        if (Array.isArray(fallbackData?.invoices) && fallbackData.invoices.length > 0) {
          resolvedInvoices = fallbackData.invoices.map(sanitizeInvoice);
        }
      }

      let resolvedPayments = (paymentsRes.data || []).filter((p: any) => !p.channel || p.channel === "b2b");
      if (resolvedPayments.length === 0) {
        const { data: bizForPayments } = await supa
          .from("businesses")
          .select("enabled_modules")
          .eq("id", businessId)
          .maybeSingle();
        const fallbackData = await readPrivateStoreKey<any>(
          supa,
          businessId,
          "_b2b_data",
          bizForPayments?.enabled_modules?._b2b_data
        );
        if (Array.isArray(fallbackData?.payments) && fallbackData.payments.length > 0) {
          resolvedPayments = fallbackData.payments;
        }
      }

      const normalizePayment = (p: any) => ({
        ...p,
        storeName: p.storeName || p.client_name || "Partner Store",
        client_name: p.client_name || p.storeName || "Partner Store",
        paymentMode: p.paymentMode || p.payment_method || "UPI",
        payment_method: p.payment_method || p.paymentMode || "UPI",
        invoiceNumber: p.invoiceNumber || p.reference_no || undefined,
        reference_no: p.reference_no || p.invoiceNumber || "",
      });

      return NextResponse.json({
        ok: true,
        source: "relational_tables",
        invoices: resolvedInvoices,
        products: isAdmin ? normalizedProducts : redactProducts(normalizedProducts),
        payments: resolvedPayments.map(normalizePayment),
        expenses: isAdmin ? expenses : [],
        broadcasts: isAdmin ? (broadcastsRes.data || []) : [],
        // Match /api/b2b/clients shape: business_id = linked partner account (not the owner tenant)
        stores: resolvedStores,
      });
    }

    // 2. Dual-engine fallback: businesses.enabled_modules._b2b_data & _b2b_clients
    const { data: biz, error: bizError } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    if (bizError) {
      return NextResponse.json({ error: bizError.message }, { status: 500 });
    }

    const b2bData =
      (isAdmin
        ? await readPrivateStoreKey<any>(supa, businessId, "_b2b_data", biz?.enabled_modules?._b2b_data)
        : biz?.enabled_modules?._b2b_data) || {};
    const rawClients =
      (isAdmin
        ? await readPrivateStoreKey<any[]>(supa, businessId, "_b2b_clients", biz?.enabled_modules?._b2b_clients)
        : biz?.enabled_modules?._b2b_clients) || [];
    const stores = [...rawClients].sort((a: any, b: any) =>
      (a.name || "").localeCompare(b.name || "")
    );

    const fallbackProducts = (b2bData.products || []).map(normalizeB2BProduct);

    return NextResponse.json({
      ok: true,
      source: "modules_fallback",
      invoices: (b2bData.invoices || []).map(sanitizeInvoice),
      products: isAdmin ? fallbackProducts : redactProducts(fallbackProducts),
      payments: (b2bData.payments || []).map((p: any) => ({
        ...p,
        storeName: p.storeName || p.client_name || "Partner Store",
        client_name: p.client_name || p.storeName || "Partner Store",
        paymentMode: p.paymentMode || p.payment_method || "UPI",
        payment_method: p.payment_method || p.paymentMode || "UPI",
        invoiceNumber: p.invoiceNumber || p.reference_no || undefined,
        reference_no: p.reference_no || p.invoiceNumber || "",
      })),
      expenses: isAdmin ? (b2bData.expenses || []) : [],
      broadcasts: isAdmin ? (b2bData.broadcasts || []) : [],
      stores,
    });
  } catch (err: any) {
    console.error("GET /api/b2b/workspace error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
