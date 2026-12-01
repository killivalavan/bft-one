import { getEffectiveEntitlements } from "@/lib/subscription/plans";
import {
  B2C_VENDOR_PRESETS,
  normalizeB2CProduct,
  type B2CProduct,
  type B2CVendorPresetKey,
} from "@/lib/services/b2cEngine";

export type B2COnboardingPresetSelection = B2CVendorPresetKey | "custom";

export function isValidB2CPresetKey(val: unknown): val is B2CVendorPresetKey {
  return val === "water_can" || val === "home_food" || val === "milk_daily";
}

export type SeedB2CPresetResult =
  | {
      ok: true;
      vendorPreset: B2CVendorPresetKey | null;
      products: B2CProduct[];
      source: "config_only" | "relational_tables" | "modules_fallback";
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    };

/**
 * Persists a business's B2C vendor preset and optionally seeds its starter products
 * into `b2b_products` (with automatic fallback to `enabled_modules._b2c_data.products`).
 * Deduplicates by case-insensitive item name so updates are always non-destructive.
 */
export async function seedB2CVendorPresetForBusiness(params: {
  supa: any;
  businessId: string;
  presetKey: B2COnboardingPresetSelection | string | null | undefined;
  seedProducts?: boolean;
  maxActiveProductsOverride?: number | null;
  strictLimitError?: boolean;
}): Promise<SeedB2CPresetResult> {
  const {
    supa,
    businessId,
    presetKey,
    seedProducts = true,
    maxActiveProductsOverride,
    strictLimitError = false,
  } = params;

  const { data: biz } = await supa
    .from("businesses")
    .select("enabled_modules")
    .eq("id", businessId)
    .maybeSingle();

  const existingMods = (biz?.enabled_modules && typeof biz.enabled_modules === "object"
    ? biz.enabled_modules
    : {}) as Record<string, any>;
  const existingB2cData = (existingMods._b2c_data && typeof existingMods._b2c_data === "object"
    ? existingMods._b2c_data
    : {}) as Record<string, any>;

  const resolvedPreset: B2CVendorPresetKey | null = isValidB2CPresetKey(presetKey)
    ? presetKey
    : null;

  if (!resolvedPreset || seedProducts === false) {
    await supa
      .from("businesses")
      .update({
        enabled_modules: {
          ...existingMods,
          _b2c_data: {
            ...existingB2cData,
            vendorPreset: resolvedPreset,
          },
        },
      })
      .eq("id", businessId);

    return {
      ok: true,
      vendorPreset: resolvedPreset,
      products: [],
      source: "config_only",
    };
  }

  const preset = B2C_VENDOR_PRESETS.find((p) => p.key === resolvedPreset);
  const rawSeeded = (preset?.products || []).map((p, idx) =>
    normalizeB2CProduct({
      ...p,
      id: `b2c-prod-${resolvedPreset}-${Date.now()}-${idx}`,
    })
  );

  // Avoid duplicating existing active B2C products by name across both relational and fallback storage
  const { data: existingRows } = await supa
    .from("b2b_products")
    .select("id, name, is_active")
    .eq("business_id", businessId)
    .eq("channel", "b2c");

  const fallbackProducts = Array.isArray(existingB2cData.products)
    ? existingB2cData.products
    : [];

  const existingNames = new Set<string>([
    ...(existingRows || [])
      .filter((r: any) => r?.is_active !== false && r?.name)
      .map((r: any) => String(r.name).trim().toLowerCase()),
    ...fallbackProducts
      .filter((p: any) => p?.is_active !== false && p?.name)
      .map((p: any) => String(p.name).trim().toLowerCase()),
  ]);

  let productsToInsert = rawSeeded.filter(
    (p) => !existingNames.has(p.name.trim().toLowerCase())
  );

  if (productsToInsert.length > 0) {
    if (maxActiveProductsOverride !== undefined) {
      if (maxActiveProductsOverride !== null) {
        const remainingSlots = Math.max(0, maxActiveProductsOverride - existingNames.size);
        productsToInsert = productsToInsert.slice(0, remainingSlots);
      }
    } else {
      const entitlements = await getEffectiveEntitlements(supa, businessId);
      if (entitlements.maxActiveProducts !== null) {
        const remainingSlots = Math.max(
          0,
          entitlements.maxActiveProducts - entitlements.usage.activeProducts
        );
        if (remainingSlots === 0 && strictLimitError) {
          return {
            ok: false,
            status: 403,
            code: "SUBSCRIPTION_PRODUCT_LIMIT_REACHED",
            error: `Active item limit (${entitlements.usage.activeProducts}/${entitlements.maxActiveProducts} on ${entitlements.planName} plan) reached. Delete unused items or upgrade your plan.`,
          };
        }
        productsToInsert = productsToInsert.slice(0, remainingSlots);
      }
    }
  }

  if (productsToInsert.length > 0) {
    const { error: tblErr } = await supa.from("b2b_products").upsert(
      productsToInsert.map((prod) => ({
        id: prod.id,
        business_id: businessId,
        name: prod.name,
        category: prod.category,
        rate: prod.selling_price,
        unit: prod.unit,
        is_active: true,
        channel: "b2c",
        b2c_meta: { ...prod.b2c_meta, making_cost: prod.making_cost },
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "id" }
    );

    if (tblErr?.message?.includes("SUBSCRIPTION_PRODUCT_LIMIT_REACHED")) {
      if (strictLimitError) {
        return {
          ok: false,
          status: 403,
          code: "SUBSCRIPTION_PRODUCT_LIMIT_REACHED",
          error:
            "Active item limit reached for your current subscription plan. Please upgrade or delete unused items.",
        };
      }
      productsToInsert = [];
    } else {
      const nextB2cData = tblErr
        ? {
            ...existingB2cData,
            vendorPreset: resolvedPreset,
            products: [...productsToInsert, ...fallbackProducts],
          }
        : {
            ...existingB2cData,
            vendorPreset: resolvedPreset,
            products: fallbackProducts.length > 0 ? fallbackProducts : [],
          };

      await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...existingMods,
            _b2c_data: nextB2cData,
          },
        })
        .eq("id", businessId);

      return {
        ok: true,
        vendorPreset: resolvedPreset,
        products: productsToInsert,
        source: tblErr ? "modules_fallback" : "relational_tables",
      };
    }
  }

  await supa
    .from("businesses")
    .update({
      enabled_modules: {
        ...existingMods,
        _b2c_data: { ...existingB2cData, vendorPreset: resolvedPreset },
      },
    })
    .eq("id", businessId);

  return {
    ok: true,
    vendorPreset: resolvedPreset,
    products: [],
    source: "relational_tables",
  };
}
