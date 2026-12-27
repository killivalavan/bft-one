import {
  computeSaleStockDeductions,
  normalizeChannelMaterial,
  normalizeChannelRecipe,
  type ChannelMaterial,
  type ChannelProductRecipe,
  type ChannelWasteLog,
  type InventoryChannel,
  type ProductLookupInput,
  type SaleLineInput,
} from "./channelInventoryEngine.ts";
import {
  CHANNEL_MATERIAL_PUBLIC_COLUMNS,
  mergeAdminMaterialCosts,
  readPrivateStoreKey,
} from "../auth/serverCostSheet.ts";

export function getChannelInventoryFlagKey(channel: InventoryChannel) {
  if (channel === "pos") return "pos_inventory_enabled";
  return channel === "b2b" ? "b2b_inventory_enabled" : "b2c_inventory_enabled";
}

export function getChannelInventoryFallbackKey(channel: InventoryChannel) {
  if (channel === "pos") return "_pos_inventory";
  return channel === "b2b" ? "_b2b_inventory" : "_b2c_inventory";
}

export interface ChannelInventorySnapshot {
  enabled: boolean;
  source: "relational_tables" | "modules_fallback";
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
  wasteLogs: ChannelWasteLog[];
  enabledModules: Record<string, any>;
}

/**
 * Loads channel inventory state from relational tables with transparent fallback to
 * `businesses.enabled_modules._b2b_inventory` / `_b2c_inventory`.
 */
export async function loadChannelInventorySnapshot(
  supa: any,
  businessId: string,
  channel: InventoryChannel,
  isAdmin = false
): Promise<ChannelInventorySnapshot> {
  const flagKey = getChannelInventoryFlagKey(channel);
  const fallbackKey = getChannelInventoryFallbackKey(channel);

  const [bizRes, matRes, recRes, wasteRes] = await Promise.all([
    supa.from("businesses").select("enabled_modules").eq("id", businessId).maybeSingle(),
    supa
      .from("channel_inventory_materials")
      .select(CHANNEL_MATERIAL_PUBLIC_COLUMNS)
      .eq("business_id", businessId)
      .eq("channel", channel)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supa
      .from("channel_product_recipes")
      .select("*")
      .eq("business_id", businessId)
      .eq("channel", channel),
    isAdmin
      ? supa
          .from("channel_waste_logs")
          .select("*")
          .eq("business_id", businessId)
          .eq("channel", channel)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const enabledModules: Record<string, any> = bizRes.data?.enabled_modules || {};
  const enabled = Boolean(enabledModules[flagKey]);
  const hasTables = !matRes.error && !recRes.error;

  if (hasTables) {
    const mergedMaterials = await mergeAdminMaterialCosts(supa, isAdmin, matRes.data || []);
    return {
      enabled,
      source: "relational_tables",
      materials: mergedMaterials.map((m: any) => normalizeChannelMaterial(m, channel)),
      recipes: (recRes.data || []).map((r: any) => normalizeChannelRecipe(r, channel)),
      wasteLogs: Array.isArray(wasteRes.data) ? wasteRes.data : [],
      enabledModules,
    };
  }

  const fallback =
    (await readPrivateStoreKey<any>(supa, businessId, fallbackKey, enabledModules[fallbackKey])) ||
    {};
  const materials = Array.isArray(fallback.materials)
    ? fallback.materials
        .map((m: any) => normalizeChannelMaterial(m, channel))
        .filter((m: ChannelMaterial) => m.is_active !== false)
    : [];
  const recipes = Array.isArray(fallback.recipes)
    ? fallback.recipes.map((r: any) => normalizeChannelRecipe(r, channel))
    : [];
  const wasteLogs = Array.isArray(fallback.wasteLogs) ? fallback.wasteLogs : [];

  return {
    enabled,
    source: "modules_fallback",
    materials,
    recipes,
    wasteLogs,
    enabledModules,
  };
}

/**
 * Loads active products for the channel so sale/waste deductions can match by product_id or name.
 */
export async function loadChannelProductsForInventory(
  supa: any,
  businessId: string,
  channel: InventoryChannel,
  enabledModules: Record<string, any>
): Promise<ProductLookupInput[]> {
  if (channel === "pos") {
    const { data: posData, error: posErr } = await supa
      .from("products")
      .select("id, name, unit_label")
      .eq("business_id", businessId);

    if (!posErr && Array.isArray(posData) && posData.length > 0) {
      return posData.map((p: any) => ({
        id: String(p.id),
        name: String(p.name || ""),
        making_cost: 0,
        unit: String(p.unit_label || "Pcs"),
      }));
    }
    return [];
  }

  let query = supa
    .from("b2b_products")
    .select("id, name, unit")
    .eq("business_id", businessId);

  if (channel === "b2c") {
    query = query.eq("channel", "b2c");
  } else {
    query = query.or("channel.is.null,channel.eq.b2b");
  }

  const { data, error } = await query;
  if (!error && Array.isArray(data) && data.length > 0) {
    return data.map((p: any) => ({
      id: String(p.id),
      name: String(p.name || ""),
      making_cost: Number(p.making_cost) || 0,
      unit: String(p.unit || "pcs"),
    }));
  }

  const fallbackDataKey = channel === "b2b" ? "_b2b_data" : "_b2c_data";
  const privateData = await readPrivateStoreKey<any>(
    supa,
    businessId,
    fallbackDataKey,
    enabledModules?.[fallbackDataKey]
  );
  const fallbackList = privateData?.products;

  if (Array.isArray(fallbackList)) {
    return fallbackList.map((p: any) => ({
      id: String(p.id),
      name: String(p.name || ""),
      making_cost: Number(p.making_cost) || 0,
      unit: String(p.unit || "pcs"),
    }));
  }

  return [];
}

/**
 * Persists updated material balances after sale/waste deduction (relational or JSONB fallback).
 */
export async function persistUpdatedMaterials(params: {
  supa: any;
  businessId: string;
  channel: InventoryChannel;
  snapshot: ChannelInventorySnapshot;
  updatedMaterials: ChannelMaterial[];
  changedIds: string[];
  includeCost?: boolean;
}) {
  const { supa, businessId, channel, snapshot, updatedMaterials, changedIds, includeCost = false } =
    params;
  if (changedIds.length === 0) return;

  if (snapshot.source === "relational_tables") {
    const changedSet = new Set(changedIds);
    await Promise.all(
      updatedMaterials
        .filter((m) => changedSet.has(m.id))
        .map((m) =>
          supa
            .from("channel_inventory_materials")
            .update({
              current_stock: m.current_stock,
              ...(includeCost ? { cost_per_unit: m.cost_per_unit } : {}),
              updated_at: new Date().toISOString(),
            })
            .eq("id", m.id)
            .eq("business_id", businessId)
            .eq("channel", channel)
        )
    );
    return;
  }

  const fallbackKey = getChannelInventoryFallbackKey(channel);
  const existing =
    (await readPrivateStoreKey<any>(
      supa,
      businessId,
      fallbackKey,
      snapshot.enabledModules[fallbackKey]
    )) || {};
  const updatedMap = new Map(updatedMaterials.map((m) => [m.id, m]));
  const rawList: any[] = Array.isArray(existing.materials) ? existing.materials : [];
  const merged = rawList.map((m: any) => updatedMap.get(m.id) || m);
  const nextBlob = {
    ...existing,
    materials: merged,
    updatedAt: new Date().toISOString(),
  };

  const { error: privateErr } = await supa.from("business_private_store").upsert(
    {
      business_id: businessId,
      key: fallbackKey,
      data: nextBlob,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "business_id,key" }
  );

  if (privateErr) {
    await supa
      .from("businesses")
      .update({
        enabled_modules: {
          ...snapshot.enabledModules,
          [fallbackKey]: nextBlob,
        },
      })
      .eq("id", businessId);
  }
}

const recentDeductionKeys = new Map<string, number>();

/**
 * Automatically deducts ready stock or recipe ingredients on B2B dispatch / B2C / POS sale
 * ONLY when the channel's inventory toggle is ON. Never throws or blocks the sale.
 */
export async function applyChannelInventorySaleDeduction(params: {
  supa: any;
  businessId: string;
  channel: InventoryChannel;
  items: SaleLineInput[];
  idempotencyKey?: string | null;
}): Promise<void> {
  const { supa, businessId, channel, items, idempotencyKey } = params;
  if (!businessId || !Array.isArray(items) || items.length === 0) return;

  if (idempotencyKey) {
    const cacheKey = `${businessId}:${channel}:${idempotencyKey}`;
    const now = Date.now();
    if (recentDeductionKeys.size > 500) {
      for (const [k, ts] of recentDeductionKeys.entries()) {
        if (now - ts > 10 * 60 * 1000) recentDeductionKeys.delete(k);
      }
    }
    const prevTs = recentDeductionKeys.get(cacheKey);
    if (prevTs && now - prevTs < 10 * 60 * 1000) {
      return;
    }
    recentDeductionKeys.set(cacheKey, now);
  }

  try {
    // Fast-path: check only the channel inventory toggle before querying materials, recipes, or waste logs.
    const flagKey = getChannelInventoryFlagKey(channel);
    const { data: bizFlagRow } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();
    if (!bizFlagRow?.enabled_modules?.[flagKey]) return;

    // isAdmin = false skips unused 500-row waste_logs and cost-sheet merges during stock deduction
    const snapshot = await loadChannelInventorySnapshot(supa, businessId, channel, false);
    if (!snapshot.enabled) return;

    const products = await loadChannelProductsForInventory(
      supa,
      businessId,
      channel,
      snapshot.enabledModules
    );

    const { updatedMaterials, deductedByMaterialId } = computeSaleStockDeductions({
      materials: snapshot.materials,
      recipes: snapshot.recipes,
      products,
      items,
    });

    const changedIds = Object.keys(deductedByMaterialId);
    if (changedIds.length === 0) return;

    await persistUpdatedMaterials({
      supa,
      businessId,
      channel,
      snapshot,
      updatedMaterials,
      changedIds,
    });
  } catch (err) {
    console.warn(`[channelInventory] non-blocking ${channel} deduction skipped:`, err);
  }
}

/**
 * Restores channel inventory (recipe ingredients or ready stock) when an order
 * is voided/cancelled, ONLY when the channel's inventory toggle is ON.
 */
export async function applyChannelInventoryVoidRestock(params: {
  supa: any;
  businessId: string;
  channel: InventoryChannel;
  items: SaleLineInput[];
  idempotencyKey?: string | null;
}): Promise<number> {
  const { supa, businessId, channel, items, idempotencyKey } = params;
  if (!businessId || !Array.isArray(items) || items.length === 0) return 0;

  if (idempotencyKey) {
    const cacheKey = `${businessId}:${channel}:void:${idempotencyKey}`;
    if (recentDeductionKeys.has(cacheKey)) return 0;
    recentDeductionKeys.set(cacheKey, Date.now());
  }

  try {
    const flagKey = getChannelInventoryFlagKey(channel);
    const { data: bizFlagRow } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();
    if (!bizFlagRow?.enabled_modules?.[flagKey]) return 0;

    const snapshot = await loadChannelInventorySnapshot(supa, businessId, channel, false);
    if (!snapshot.enabled) return 0;

    const products = await loadChannelProductsForInventory(
      supa,
      businessId,
      channel,
      snapshot.enabledModules
    );

    // Compute exact un-clamped BOM/ready-stock usage by simulating ample stock
    const probeMaterials = snapshot.materials.map((m) => ({
      ...m,
      current_stock: 1_000_000_000,
    }));
    const { deductedByMaterialId } = computeSaleStockDeductions({
      materials: probeMaterials,
      recipes: snapshot.recipes,
      products,
      items,
    });

    const changedIds = Object.keys(deductedByMaterialId);
    if (changedIds.length === 0) return 0;

    const updatedMaterials = snapshot.materials.map((m) => {
      const addBack = deductedByMaterialId[m.id] || 0;
      if (addBack <= 0) return m;
      return {
        ...m,
        current_stock: Math.round((m.current_stock + addBack) * 10000) / 10000,
      };
    });

    await persistUpdatedMaterials({
      supa,
      businessId,
      channel,
      snapshot,
      updatedMaterials,
      changedIds,
    });
    return changedIds.length;
  } catch (err) {
    console.warn(`[channelInventory] non-blocking ${channel} void restock skipped:`, err);
    return 0;
  }
}
