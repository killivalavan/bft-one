export const B2B_PRODUCT_PUBLIC_COLUMNS =
  "id, business_id, channel, name, category, rate, unit, is_active, min_order_qty, stock_available, b2c_meta, created_at, updated_at";

export const CHANNEL_MATERIAL_PUBLIC_COLUMNS =
  "id, business_id, channel, name, kind, unit, current_stock, low_stock_level, linked_product_id, is_active, created_at, updated_at";

export async function mergeAdminProductCosts<T extends Record<string, any>>(
  supa: any,
  isAdmin: boolean,
  products: T[]
): Promise<T[]> {
  if (!isAdmin || !Array.isArray(products) || products.length === 0) {
    return products;
  }
  const { data: costRows, error } = await supa.rpc("get_tenant_cost_sheet", {
    p_kind: "b2b_products",
  });
  if (error || !Array.isArray(costRows)) {
    return products;
  }
  const byId = new Map<string, any>();
  for (const row of costRows) {
    byId.set(String(row.id), row);
  }
  return products.map((p) => {
    const cost = byId.get(String(p.id));
    if (!cost) return p;
    return {
      ...p,
      making_cost: Number(cost.cost_value ?? 0),
      unit_profit: Number(cost.unit_profit ?? 0),
      profit_margin_pct: Number(cost.profit_margin_pct ?? 0),
    };
  });
}

export async function mergeAdminMaterialCosts<T extends Record<string, any>>(
  supa: any,
  isAdmin: boolean,
  materials: T[]
): Promise<T[]> {
  if (!isAdmin || !Array.isArray(materials) || materials.length === 0) {
    return materials;
  }
  const { data: costRows, error } = await supa.rpc("get_tenant_cost_sheet", {
    p_kind: "channel_inventory_materials",
  });
  if (error || !Array.isArray(costRows)) {
    return materials;
  }
  const byId = new Map<string, number>();
  for (const row of costRows) {
    byId.set(String(row.id), Number(row.cost_value ?? 0));
  }
  return materials.map((m) => {
    const cost = byId.get(String(m.id));
    if (cost === undefined) return m;
    return {
      ...m,
      cost_per_unit: cost,
    };
  });
}

export async function readPrivateStoreKey<T = any>(
  supa: any,
  businessId: string,
  key: string,
  legacyValue?: T
): Promise<T | undefined> {
  const { data } = await supa
    .from("business_private_store")
    .select("data")
    .eq("business_id", businessId)
    .eq("key", key)
    .maybeSingle();
  if (data?.data !== undefined && data?.data !== null) {
    return data.data as T;
  }
  if (legacyValue !== undefined && legacyValue !== null) {
    return legacyValue;
  }
  return undefined;
}
