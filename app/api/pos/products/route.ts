import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { redactProducts } from "@/lib/auth/financialRedaction";
import { getEffectiveEntitlements } from "@/lib/subscription/plans";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Internal server error";
}

interface RawPosProduct {
  id: string;
  business_id?: string | null;
  name?: string | null;
  price_cents?: number | null;
  category_id?: string | null;
  unit_label?: string | null;
  subtitle?: string | null;
  image_url?: string | null;
  active?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
}

interface RawPosCategory {
  id: string;
  business_id?: string | null;
  name?: string | null;
  icon_emoji?: string | null;
  icon_url?: string | null;
  updated_at?: string | null;
}

function formatProduct(
  p: RawPosProduct,
  costMap: Map<string, number>,
  isAdmin: boolean
) {
  const priceCents = Math.max(0, Math.round(Number(p.price_cents) || 0));
  const sellingPrice = round2(priceCents / 100);
  const base = {
    id: String(p.id),
    business_id: p.business_id || undefined,
    name: String(p.name || "").trim() || "Menu Item",
    price_cents: priceCents,
    selling_price: sellingPrice,
    category_id: p.category_id ? String(p.category_id) : null,
    unit_label: String(p.unit_label || "Pcs").trim() || "Pcs",
    unit: String(p.unit_label || "Pcs").trim() || "Pcs",
    subtitle: p.subtitle ? String(p.subtitle).trim() : "",
    image_url: p.image_url ?? null,
    active: p.active !== false,
    is_active: p.active !== false,
    created_at: p.created_at ?? null,
    updated_at: p.updated_at ?? null,
  };

  if (!isAdmin) {
    return base;
  }

  const makingCost = round2(Math.max(0, costMap.get(base.id) ?? 0));
  const unitProfit = round2(sellingPrice - makingCost);
  const profitMarginPct =
    sellingPrice > 0 ? Math.round((unitProfit / sellingPrice) * 1000) / 10 : 0;

  return {
    ...base,
    making_cost: makingCost,
    unit_profit: unitProfit,
    profit_margin_pct: profitMarginPct,
  };
}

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
    const includeInactive = searchParams.get("include_inactive") === "1" && isAdmin;

    if (
      requestedBizId &&
      requestedBizId !== "default" &&
      requestedBizId !== caller.businessId
    ) {
      return NextResponse.json(
        { error: "Forbidden: Cannot access menu of another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    const [catsResInit, prodsResInit, costsRes] = await Promise.all([
      supa
        .from("categories")
        .select("*")
        .eq("business_id", businessId)
        .order("name", { ascending: true }),
      supa
        .from("products")
        .select("*")
        .eq("business_id", businessId)
        .order("name", { ascending: true }),
      isAdmin
        ? supa
            .from("pos_product_costs")
            .select("product_id, making_cost")
            .eq("business_id", businessId)
        : Promise.resolve({ data: null, error: null }),
    ]);

    let catsRes = catsResInit;
    let prodsRes = prodsResInit;

    if (catsRes.error) {
      catsRes = await supa
        .from("categories")
        .select("id, business_id, name")
        .eq("business_id", businessId);
    }
    if (prodsRes.error) {
      prodsRes = await supa
        .from("products")
        .select("id, business_id, name, price_cents, category_id")
        .eq("business_id", businessId);
    }

    const rawCategories = (catsRes.data || []) as RawPosCategory[];
    const allProducts = (prodsRes.data || []) as RawPosProduct[];
    const rawProducts = includeInactive
      ? allProducts
      : allProducts.filter((p) => p.active !== false);

    const costMap = new Map<string, number>();
    if (isAdmin && Array.isArray(costsRes.data)) {
      for (const row of costsRes.data as Array<{ product_id: string; making_cost: number }>) {
        costMap.set(String(row.product_id), Number(row.making_cost) || 0);
      }
    }

    const formattedProducts = rawProducts.map((p) => formatProduct(p, costMap, isAdmin));
    const safeProducts = isAdmin ? formattedProducts : redactProducts(formattedProducts);

    const categories = rawCategories.map((c) => ({
      id: String(c.id),
      business_id: c.business_id || businessId,
      name: String(c.name || "Category").trim(),
      icon_emoji: c.icon_emoji || "☕",
      icon_url: c.icon_url ?? null,
    }));

    return NextResponse.json({
      ok: true,
      products: safeProducts,
      categories,
    });
  } catch (err: unknown) {
    console.error("GET /api/pos/products error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    if (
      typeof body.business_id === "string" &&
      body.business_id !== "default" &&
      body.business_id !== caller.businessId
    ) {
      return NextResponse.json(
        { error: "Forbidden: Cannot modify menu of another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const cleanName = String(body.name || "").trim().slice(0, 120);
    if (!cleanName) {
      return NextResponse.json({ error: "Product name is required." }, { status: 400 });
    }

    const rawId = typeof body.id === "string" ? body.id.trim() : "";
    const id = UUID_REGEX.test(rawId) ? rawId : crypto.randomUUID();

    // Prevent duplicate product names within the same business (case-insensitive)
    const normalizedTargetName = cleanName.replace(/\s+/g, " ").toLowerCase();
    const { data: existingPosProds } = await supa
      .from("products")
      .select("id, name")
      .eq("business_id", businessId);

    const dupPosProd = (existingPosProds || []).find(
      (p: any) =>
        String(p.id) !== id &&
        String(p.name || "").trim().replace(/\s+/g, " ").toLowerCase() === normalizedTargetName
    );
    if (dupPosProd) {
      return NextResponse.json(
        {
          error: `Product "${dupPosProd.name}" already exists in your menu. Edit the existing product instead.`,
          code: "DUPLICATE_PRODUCT_NAME",
        },
        { status: 409 }
      );
    }

    const rawSelling =
      body.selling_price !== undefined && body.selling_price !== null
        ? Number(body.selling_price)
        : Number(body.price_cents || 0) / 100;
    const sellingPrice = round2(Math.max(0, Number.isFinite(rawSelling) ? rawSelling : 0));
    const priceCents = Math.max(0, Math.round(sellingPrice * 100));

    const rawCost = Number(body.making_cost ?? 0);
    const makingCost = round2(Math.max(0, Number.isFinite(rawCost) ? rawCost : 0));

    const rawCatId = typeof body.category_id === "string" ? body.category_id.trim() : "";
    const categoryId = rawCatId && UUID_REGEX.test(rawCatId) ? rawCatId : null;

    const unitLabel =
      String(body.unit_label ?? body.unit ?? "Pcs")
        .trim()
        .slice(0, 30) || "Pcs";
    const subtitle = String(body.subtitle ?? "").trim().slice(0, 140) || null;
    const active =
      body.active !== undefined
        ? Boolean(body.active)
        : body.is_active !== undefined
          ? Boolean(body.is_active)
          : true;

    // Enforce subscription active-product cap on creation or reactivation
    if (active) {
      const { data: existingProd } = await supa
        .from("products")
        .select("id, active")
        .eq("id", id)
        .eq("business_id", businessId)
        .maybeSingle();

      const isNewOrReactivating = !existingProd || existingProd.active === false;
      if (isNewOrReactivating) {
        const entitlements = await getEffectiveEntitlements(supa, businessId);
        if (
          entitlements.maxActiveProducts !== null &&
          entitlements.usage.activeProducts >= entitlements.maxActiveProducts
        ) {
          return NextResponse.json(
            {
              error: `Active product limit (${entitlements.usage.activeProducts}/${entitlements.maxActiveProducts} on ${entitlements.planName} plan) reached. Upgrade your plan or archive existing items.`,
              code: "SUBSCRIPTION_PRODUCT_LIMIT_REACHED",
            },
            { status: 403 }
          );
        }
      }
    }

    const nowIso = new Date().toISOString();
    const productPayload = {
      id,
      business_id: businessId,
      name: cleanName,
      price_cents: priceCents,
      category_id: categoryId,
      unit_label: unitLabel,
      subtitle,
      active,
      updated_at: nowIso,
    };

    let { data: savedRow, error: saveErr } = await supa
      .from("products")
      .upsert(productPayload, { onConflict: "id" })
      .select("id, business_id, name, price_cents, category_id, unit_label, subtitle, image_url, active, created_at, updated_at")
      .maybeSingle();

    // Graceful fallback if optional columns haven't been migrated yet
    if (
      saveErr &&
      (saveErr.code === "PGRST204" || saveErr.message?.includes("column"))
    ) {
      const retry = await supa
        .from("products")
        .upsert(
          {
            id,
            business_id: businessId,
            name: cleanName,
            price_cents: priceCents,
            category_id: categoryId,
            active,
          },
          { onConflict: "id" }
        )
        .select("id, business_id, name, price_cents, category_id, active")
        .maybeSingle();
      savedRow = retry.data as typeof savedRow;
      saveErr = retry.error;
    }

    if (saveErr) {
      return NextResponse.json({ error: saveErr.message }, { status: 500 });
    }

    // Persist admin-only manual making cost in zero-trust pos_product_costs table
    await supa
      .from("pos_product_costs")
      .upsert(
        {
          product_id: id,
          business_id: businessId,
          making_cost: makingCost,
          updated_at: nowIso,
        },
        { onConflict: "product_id" }
      )
      .then(() => {});

    const costMap = new Map<string, number>([[id, makingCost]]);
    const product = formatProduct(
      (savedRow || productPayload) as RawPosProduct,
      costMap,
      true
    );

    return NextResponse.json({ ok: true, product });
  } catch (err: unknown) {
    console.error("POST /api/pos/products error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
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
    const id = searchParams.get("id")?.trim();
    const requestedBizId = searchParams.get("business_id");

    if (!id) {
      return NextResponse.json({ error: "Product id is required." }, { status: 400 });
    }
    if (
      requestedBizId &&
      requestedBizId !== "default" &&
      requestedBizId !== caller.businessId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const businessId = caller.businessId;

    const { error: delErr } = await supa
      .from("products")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId);

    let archived = false;
    if (delErr) {
      // If referenced by historical order_items FK, safely archive instead of breaking receipts
      if (delErr.code === "23503" || delErr.message?.toLowerCase().includes("foreign key")) {
        const { error: archErr } = await supa
          .from("products")
          .update({ active: false, updated_at: new Date().toISOString() })
          .eq("id", id)
          .eq("business_id", businessId);
        if (archErr) {
          return NextResponse.json({ error: archErr.message }, { status: 500 });
        }
        archived = true;
      } else {
        return NextResponse.json({ error: delErr.message }, { status: 500 });
      }
    }

    if (!archived) {
      await supa
        .from("pos_product_costs")
        .delete()
        .eq("product_id", id)
        .eq("business_id", businessId)
        .then(() => {});
    }

    return NextResponse.json({ ok: true, id, archived });
  } catch (err: unknown) {
    console.error("DELETE /api/pos/products error:", err);
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
