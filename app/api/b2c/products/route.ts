import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { getEffectiveEntitlements } from "@/lib/subscription/plans";
import {
  normalizeB2CProduct,
  type B2CVendorPresetKey,
} from "@/lib/services/b2cEngine";
import { seedB2CVendorPresetForBusiness } from "@/lib/services/b2cPresetSeeder";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const businessId = caller.businessId;

    // 1-Tap Starter Preset Seeding
    if (body.action === "seed_preset") {
      const presetKey = String(body.presetKey || "water_can") as B2CVendorPresetKey;
      const seedRes = await seedB2CVendorPresetForBusiness({
        supa,
        businessId,
        presetKey,
        seedProducts: true,
        strictLimitError: true,
      });

      if (!seedRes.ok) {
        return NextResponse.json(
          { error: seedRes.error, code: seedRes.code },
          { status: seedRes.status }
        );
      }

      return NextResponse.json(seedRes);
    }

    // Single product save/update
    if (!body.name || !String(body.name).trim()) {
      return NextResponse.json({ error: "Item name is required" }, { status: 400 });
    }

    const product = normalizeB2CProduct({
      ...body,
      id: body.id || `b2c-prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    });

    // Prevent duplicate item names within the same business B2C catalog (case-insensitive)
    const normalizedTargetName = product.name.trim().replace(/\s+/g, " ").toLowerCase();
    const { data: existingB2cProds } = await supa
      .from("b2b_products")
      .select("id, name, channel")
      .eq("business_id", businessId);

    const dupB2cProd = (existingB2cProds || []).find(
      (p: any) =>
        p.id !== product.id &&
        p.channel === "b2c" &&
        String(p.name || "").trim().replace(/\s+/g, " ").toLowerCase() === normalizedTargetName
    );
    if (dupB2cProd) {
      return NextResponse.json(
        {
          error: `Item "${dupB2cProd.name}" already exists in your catalog. Edit the existing item instead.`,
          code: "DUPLICATE_PRODUCT_NAME",
        },
        { status: 409 }
      );
    }

    // Check active item limit when creating a new active item or reactivating an inactive one
    if (product.is_active !== false) {
      const { data: existingProd } = await supa
        .from("b2b_products")
        .select("id, is_active")
        .eq("id", product.id)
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
              error: `Active item limit (${entitlements.usage.activeProducts}/${entitlements.maxActiveProducts} on ${entitlements.planName} plan) reached. Delete unused items or upgrade your plan.`,
              code: "SUBSCRIPTION_PRODUCT_LIMIT_REACHED",
            },
            { status: 403 }
          );
        }
      }
    }

    const { error: upsertErr } = await supa.from("b2b_products").upsert(
      {
        id: product.id,
        business_id: businessId,
        name: product.name,
        category: product.category,
        rate: product.selling_price,
        unit: product.unit,
        is_active: product.is_active,
        channel: "b2c",
        b2c_meta: { ...product.b2c_meta, making_cost: product.making_cost },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    if (upsertErr?.message?.includes("SUBSCRIPTION_PRODUCT_LIMIT_REACHED")) {
      return NextResponse.json(
        {
          error:
            "Active item limit reached for your current subscription plan. Please upgrade or delete unused items.",
          code: "SUBSCRIPTION_PRODUCT_LIMIT_REACHED",
        },
        { status: 403 }
      );
    }

    if (!upsertErr) {
      return NextResponse.json({ ok: true, product, source: "relational_tables" });
    }

    // Fallback to enabled_modules._b2c_data.products
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const mods = biz?.enabled_modules || {};
    const b2cData = mods._b2c_data || {};
    const existing: any[] = Array.isArray(b2cData.products) ? b2cData.products : [];
    const updated = [product, ...existing.filter((p) => p.id !== product.id)];

    const { error: modErr } = await supa
      .from("businesses")
      .update({
        enabled_modules: {
          ...mods,
          _b2c_data: {
            ...b2cData,
            products: updated,
          },
        },
      })
      .eq("id", businessId);

    if (modErr) {
      return NextResponse.json({ error: modErr.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, product, source: "modules_fallback" });
  } catch (err: any) {
    console.error("POST /api/b2c/products error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const requestedBizId = searchParams.get("business_id");
    const id = searchParams.get("id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!id) {
      return NextResponse.json({ error: "Product id is required" }, { status: 400 });
    }

    const businessId = caller.businessId;

    const { error: delErr } = await supa
      .from("b2b_products")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId)
      .eq("channel", "b2c");

    // Also remove matching id from enabled_modules._b2c_data.products if present
    const { data: biz, error: bizErr } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const mods = biz?.enabled_modules || {};
    const b2cData = mods._b2c_data || {};
    const existing: any[] = Array.isArray(b2cData.products) ? b2cData.products : [];
    const filtered = existing.filter((p) => String(p?.id) !== String(id));

    let modErr: any = null;
    if (existing.length !== filtered.length) {
      const { error: upErr } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...mods,
            _b2c_data: {
              ...b2cData,
              products: filtered,
            },
          },
        })
        .eq("id", businessId);
      modErr = upErr;
    }

    if (delErr && (bizErr || modErr)) {
      return NextResponse.json(
        { error: delErr.message || modErr?.message || "Failed to delete product" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      deletedId: id,
      source: !delErr ? "relational_tables" : "modules_fallback",
    });
  } catch (err: any) {
    console.error("DELETE /api/b2c/products error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
