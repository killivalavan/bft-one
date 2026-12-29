import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { redactProducts } from "@/lib/auth/financialRedaction";
import {
  B2B_PRODUCT_PUBLIC_COLUMNS,
  mergeAdminProductCosts,
  readPrivateStoreKey,
} from "@/lib/auth/serverCostSheet";
import { normalizeB2BProduct } from "@/lib/utils/bakerUtils";
import { getEffectiveEntitlements } from "@/lib/subscription/plans";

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
        { error: "Forbidden: Cannot access products of another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    // 1. Try relational table
    const { data: tableData, error: tableError } = await supa
      .from("b2b_products")
      .select(B2B_PRODUCT_PUBLIC_COLUMNS)
      .eq("business_id", businessId)
      .order("name", { ascending: true });

    if (!tableError && tableData && tableData.length > 0) {
      const b2bOnly = tableData.filter((p: any) => !p.channel || p.channel === "b2b");
      if (b2bOnly.length > 0) {
        const merged = await mergeAdminProductCosts(supa, isAdmin, b2bOnly);
        const normalized = merged.map(normalizeB2BProduct);
        return NextResponse.json({
          ok: true,
          products: isAdmin ? normalized : redactProducts(normalized),
          source: "table",
        });
      }
    }

    // 2. Dual-engine fallback (also used when relational table is empty)
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const privateB2bData = await readPrivateStoreKey<any>(
      supa,
      businessId,
      "_b2b_data",
      biz?.enabled_modules?._b2b_data
    );
    const rawProducts = privateB2bData?.products;
    if (Array.isArray(rawProducts)) {
      const normalized = rawProducts.map(normalizeB2BProduct);
      return NextResponse.json({
        ok: true,
        products: isAdmin ? normalized : redactProducts(normalized),
        source: "modules_fallback",
      });
    }
    return NextResponse.json({ ok: true, products: [], source: !tableError ? "table" : "modules_fallback" });
  } catch (err: any) {
    console.error("GET /api/b2b/products error:", err);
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
    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const body = await req.json().catch(() => ({}));

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot create products for another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const id = body.id || `prod-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const rawPrice = Number(body.selling_price !== undefined && body.selling_price !== null ? body.selling_price : (body.rate ?? body.price ?? 0));
    const sPrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
    const rawCost = Number(body.making_cost !== undefined && body.making_cost !== null ? body.making_cost : (sPrice > 0 ? Math.round(sPrice * 0.42) : 0));
    const mCost = Number.isFinite(rawCost) ? Math.max(0, rawCost) : 0;
    const rawProfit = Number(body.unit_profit !== undefined && body.unit_profit !== null ? body.unit_profit : (sPrice - mCost));
    const uProfit = Math.round((Number.isFinite(rawProfit) ? rawProfit : sPrice - mCost) * 100) / 100;
    const rawMargin = Number(
      body.profit_margin_pct !== undefined && body.profit_margin_pct !== null
        ? body.profit_margin_pct
        : (sPrice > 0 ? Math.round(((uProfit / sPrice) * 100) * 10) / 10 : 0)
    );
    const mPct = Number.isFinite(rawMargin) ? rawMargin : 0;

    const productPayload = {
      id,
      business_id: businessId,
      name: body.name?.trim() || "Bakery Item",
      category: body.category || "General",
      rate: sPrice,
      selling_price: sPrice,
      making_cost: mCost,
      unit_profit: uProfit,
      profit_margin_pct: mPct,
      unit: body.unit || "Unit",
      is_active: body.is_active !== undefined ? Boolean(body.is_active) : true,
      min_order_qty: Number(body.min_order_qty || 1),
      stock_available: Number(body.stock_available || 0),
      updated_at: new Date().toISOString(),
    };

    // 0a. Prevent duplicate product names within the same business (case-insensitive)
    const normalizedTargetName = productPayload.name.replace(/\s+/g, " ").toLowerCase();
    const { data: existingBusinessProducts } = await supa
      .from("b2b_products")
      .select("id, name, channel")
      .eq("business_id", businessId);

    const dupInTable = (existingBusinessProducts || []).find(
      (p: any) =>
        p.id !== id &&
        (!p.channel || p.channel === "b2b") &&
        String(p.name || "").trim().replace(/\s+/g, " ").toLowerCase() === normalizedTargetName
    );
    if (dupInTable) {
      return NextResponse.json(
        {
          error: `Product "${dupInTable.name}" already exists in your catalog. Edit the existing product instead.`,
          code: "DUPLICATE_PRODUCT_NAME",
        },
        { status: 409 }
      );
    }

    // 0. Check Active Product Subscription Limit if creating a new active product or reactivating an inactive one
    const willBeActive = productPayload.is_active !== false;
    if (willBeActive) {
      const { data: existingProd } = await supa
        .from("b2b_products")
        .select("id, is_active")
        .eq("id", id)
        .eq("business_id", businessId)
        .maybeSingle();

      const isNewOrReactivating = !existingProd || existingProd.is_active === false;
      if (isNewOrReactivating) {
        const entitlements = await getEffectiveEntitlements(supa, businessId);
        if (
          entitlements.maxActiveProducts !== null &&
          entitlements.usage.activeProducts >= entitlements.maxActiveProducts
        ) {
          return NextResponse.json(
            {
              error: `Active product limit (${entitlements.usage.activeProducts}/${entitlements.maxActiveProducts} on ${entitlements.planName} plan) reached. Upgrade your plan or archive existing products.`,
              code: "SUBSCRIPTION_PRODUCT_LIMIT_REACHED",
            },
            { status: 403 }
          );
        }
      }
    }

    // 1. Try relational table upsert
    const { data: tableData, error: tableError } = await supa
      .from("b2b_products")
      .upsert(productPayload, { onConflict: "id" })
      .select(B2B_PRODUCT_PUBLIC_COLUMNS)
      .maybeSingle();

    if (tableError?.message?.includes("SUBSCRIPTION_PRODUCT_LIMIT_REACHED")) {
      return NextResponse.json(
        {
          error: "Active product limit reached for your current subscription plan. Please upgrade or archive existing products.",
          code: "SUBSCRIPTION_PRODUCT_LIMIT_REACHED",
        },
        { status: 403 }
      );
    }

    if (!tableError) {
      return NextResponse.json({
        ok: true,
        product: tableData ? { ...tableData, making_cost: mCost, unit_profit: uProfit, profit_margin_pct: mPct, selling_price: sPrice } : productPayload,
        source: "table",
      });
    }

    // 2. Dual-engine fallback (strictly via business_private_store so making_cost is never exposed in enabled_modules)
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
    const existing: any[] = Array.isArray(b2bData.products) ? b2bData.products : [];
    const updated = [productPayload, ...existing.filter((p) => p.id !== id)];
    const nextB2bData = {
      ...b2bData,
      products: updated,
      lastUpdated: new Date().toISOString(),
    };

    const { error: privateErr } = await supa.from("business_private_store").upsert(
      {
        business_id: businessId,
        key: "_b2b_data",
        data: nextB2bData,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,key" }
    );

    if (privateErr) {
      return NextResponse.json({ error: tableError.message || privateErr.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      product: productPayload,
      source: "modules_fallback",
    });
  } catch (err: any) {
    console.error("POST /api/b2b/products error:", err);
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
    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => ({}));
    const id = String(searchParams.get("id") || body.id || "").trim();
    const requestedBizId = searchParams.get("business_id") || body.business_id;

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot delete products of another business." },
        { status: 403 }
      );
    }

    if (!id) {
      return NextResponse.json({ error: "Product id is required" }, { status: 400 });
    }

    const businessId = caller.businessId;

    // 1. Delete from relational table
    const { error: tableError } = await supa
      .from("b2b_products")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId);

    // 2. Dual-engine fallback: remove from business_private_store._b2b_data.products
    // and legacy businesses.enabled_modules._b2b_data.products
    const { data: biz, error: bizReadErr } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const privateB2bData =
      (await readPrivateStoreKey<any>(
        supa,
        businessId,
        "_b2b_data",
        biz?.enabled_modules?._b2b_data
      )) || {};
    const privateExisting: any[] = Array.isArray(privateB2bData.products)
      ? privateB2bData.products
      : [];
    const privateUpdated = privateExisting.filter((p) => String(p?.id) !== id);

    let privateUpdateErr: any = null;
    if (privateExisting.length !== privateUpdated.length) {
      const { error: pErr } = await supa.from("business_private_store").upsert(
        {
          business_id: businessId,
          key: "_b2b_data",
          data: {
            ...privateB2bData,
            products: privateUpdated,
            lastUpdated: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,key" }
      );
      privateUpdateErr = pErr;
    }

    const legacyB2bData = biz?.enabled_modules?._b2b_data || {};
    const legacyExisting: any[] = Array.isArray(legacyB2bData.products)
      ? legacyB2bData.products
      : [];
    const legacyUpdated = legacyExisting.filter((p) => String(p?.id) !== id);

    let bizUpdateErr: any = null;
    if (legacyExisting.length !== legacyUpdated.length) {
      const nextModules = {
        ...(biz?.enabled_modules || {}),
        _b2b_data: {
          ...legacyB2bData,
          products: legacyUpdated,
          lastUpdated: new Date().toISOString(),
        },
      };

      const { error: upErr } = await supa
        .from("businesses")
        .update({ enabled_modules: nextModules })
        .eq("id", businessId);
      bizUpdateErr = upErr;
    }

    if (tableError && (bizReadErr || privateUpdateErr || bizUpdateErr)) {
      return NextResponse.json(
        {
          error:
            tableError.message ||
            privateUpdateErr?.message ||
            bizUpdateErr?.message ||
            "Failed to delete product",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      deletedId: id,
      source: !tableError ? "table" : "modules_fallback",
    });
  } catch (err: any) {
    console.error("DELETE /api/b2b/products error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
