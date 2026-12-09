import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { redactProducts } from "@/lib/auth/financialRedaction";
import {
  B2B_PRODUCT_PUBLIC_COLUMNS,
  mergeAdminProductCosts,
  readPrivateStoreKey,
} from "@/lib/auth/serverCostSheet";
import {
  normalizeB2CCustomer,
  normalizeB2CDelivery,
  normalizeB2CProduct,
} from "@/lib/services/b2cEngine";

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
        { error: "Forbidden: Cannot access B2C workspace belonging to another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    const [clientsRes, productsRes, deliveriesRes, paymentsRes, expensesRes, bizRes] =
      await Promise.all([
        supa
          .from("b2b_clients")
          .select("*")
          .eq("business_id", businessId)
          .eq("channel", "b2c")
          .order("name", { ascending: true }),
        supa
          .from("b2b_products")
          .select(B2B_PRODUCT_PUBLIC_COLUMNS)
          .eq("business_id", businessId)
          .eq("channel", "b2c"),
        supa
          .from("b2b_dispatches")
          .select("*")
          .eq("business_id", businessId)
          .eq("channel", "b2c")
          .order("date", { ascending: false })
          .limit(5000),
        supa
          .from("b2b_payments")
          .select("*")
          .eq("business_id", businessId)
          .eq("channel", "b2c")
          .order("date", { ascending: false })
          .limit(5000),
        supa
          .from("b2b_expenses")
          .select("*")
          .eq("business_id", businessId)
          .order("date", { ascending: false })
          .limit(5000),
        supa
          .from("businesses")
          .select("enabled_modules")
          .eq("id", businessId)
          .maybeSingle(),
      ]);

    const b2cFallback =
      (isAdmin
        ? await readPrivateStoreKey<any>(supa, businessId, "_b2c_data", bizRes.data?.enabled_modules?._b2c_data)
        : bizRes.data?.enabled_modules?._b2c_data) || {};
    const b2bFallback =
      (isAdmin
        ? await readPrivateStoreKey<any>(supa, businessId, "_b2b_data", bizRes.data?.enabled_modules?._b2b_data)
        : bizRes.data?.enabled_modules?._b2b_data) || {};
    const vendorPreset = b2cFallback.vendorPreset || null;

    const mergedFallbackExpenses = Array.from(
      new Map(
        [
          ...(Array.isArray(b2bFallback.expenses) ? b2bFallback.expenses : []),
          ...(Array.isArray(b2cFallback.expenses) ? b2cFallback.expenses : []),
        ].map((exp: any) => [String(exp?.id || Math.random()), exp])
      ).values()
    );

    const hasChannelTables =
      !clientsRes.error && !productsRes.error && !deliveriesRes.error && !paymentsRes.error;

    if (hasChannelTables) {
      let expenses = !expensesRes.error && Array.isArray(expensesRes.data) ? expensesRes.data : [];
      if (expenses.length === 0 && mergedFallbackExpenses.length > 0) {
        expenses = mergedFallbackExpenses;
      }

      const mergedProducts = await mergeAdminProductCosts(supa, isAdmin, productsRes.data || []);
      const normalizedProducts = mergedProducts.map(normalizeB2CProduct);

      return NextResponse.json({
        ok: true,
        source: "relational_tables",
        vendorPreset,
        customers: (clientsRes.data || []).map(normalizeB2CCustomer),
        products: isAdmin ? normalizedProducts : redactProducts(normalizedProducts),
        deliveries: (deliveriesRes.data || []).map(normalizeB2CDelivery),
        payments: (paymentsRes.data || []).map((p: any) => ({
          id: p.id,
          date: p.date,
          client_id: p.client_id,
          client_name: p.client_name,
          amount: Number(p.amount) || 0,
          payment_method: p.payment_method || "UPI",
          type: p.b2c_meta?.type === "wallet_topup" ? "wallet_topup" : "khata_collection",
          notes: p.notes || "",
          created_at: p.created_at,
        })),
        expenses: isAdmin ? expenses : [],
      });
    }

    // Dual-engine fallback: businesses.enabled_modules._b2c_data & _b2c_clients
    const rawCustomers = Array.isArray(bizRes.data?.enabled_modules?._b2c_clients)
      ? bizRes.data.enabled_modules._b2c_clients
      : [];

    const fallbackProducts = (Array.isArray(b2cFallback.products) ? b2cFallback.products : []).map(
      normalizeB2CProduct
    );

    return NextResponse.json({
      ok: true,
      source: "modules_fallback",
      vendorPreset,
      customers: rawCustomers.map(normalizeB2CCustomer),
      products: isAdmin ? fallbackProducts : redactProducts(fallbackProducts),
      deliveries: (Array.isArray(b2cFallback.deliveries) ? b2cFallback.deliveries : []).map(
        normalizeB2CDelivery
      ),
      payments: Array.isArray(b2cFallback.payments) ? b2cFallback.payments : [],
      expenses: isAdmin ? mergedFallbackExpenses : [],
    });
  } catch (err: any) {
    console.error("GET /api/b2c/workspace error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
