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
} from "@/lib/services/channelInventoryEngine";
import {
  CHANNEL_MATERIAL_PUBLIC_COLUMNS,
  mergeAdminMaterialCosts,
} from "@/lib/auth/serverCostSheet";

export function getChannelInventoryFlagKey(channel: InventoryChannel) {
  return channel === "b2b" ? "b2b_inventory_enabled" : "b2c_inventory_enabled";
}

export function getChannelInventoryFallbackKey(channel: InventoryChannel) {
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

  const fallback = enabledModules[fallbackKey] || {};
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

  const fallbackList =
    channel === "b2b"
      ? enabledModules?._b2b_data?.products
      : enabledModules?._b2c_data?.products;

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
}) {
  const { supa, businessId, channel, snapshot, updatedMaterials, changedIds } = params;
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
              cost_per_unit: m.cost_per_unit,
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
  const existing = snapshot.enabledModules[fallbackKey] || {};
  const updatedMap = new Map(updatedMaterials.map((m) => [m.id, m]));
  const rawList: any[] = Array.isArray(existing.materials) ? existing.materials : [];
  const merged = rawList.map((m: any) => updatedMap.get(m.id) || m);

  await supa
    .from("businesses")
    .update({
      enabled_modules: {
        ...snapshot.enabledModules,
        [fallbackKey]: {
          ...existing,
          materials: merged,
          updatedAt: new Date().toISOString(),
        },
      },
    })
    .eq("id", businessId);
}

/**
 * Automatically deducts ready stock or recipe ingredients on B2B dispatch / B2C sale
 * ONLY when the channel's inventory toggle is ON. Never throws or blocks the sale.
 */
export async function applyChannelInventorySaleDeduction(params: {
  supa: any;
  businessId: string;
  channel: InventoryChannel;
  items: SaleLineInput[];
}): Promise<void> {
  const { supa, businessId, channel, items } = params;
  if (!businessId || !Array.isArray(items) || items.length === 0) return;

  try {
    const snapshot = await loadChannelInventorySnapshot(supa, businessId, channel);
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
