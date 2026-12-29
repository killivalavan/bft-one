const COST_AND_PROFIT_KEYS = [
  "making_cost",
  "unit_profit",
  "profit_margin_pct",
  "cost_per_unit",
  "unit_cost",
  "total_cost",
  "cost",
  "profit",
  "cost_loss",
  "has_verified_cost",
  "purchase_cost",
  "bill_amount",
  "ready_cost",
  "extra_charges",
] as const;

export function redactCost<T extends Record<string, any>>(obj: T): T {
  if (!obj || typeof obj !== "object") return obj;
  const clone: Record<string, any> = { ...obj };
  for (const key of COST_AND_PROFIT_KEYS) {
    if (key in clone) {
      delete clone[key];
    }
  }
  if (clone.b2c_meta && typeof clone.b2c_meta === "object") {
    clone.b2c_meta = redactCost(clone.b2c_meta);
  }
  return clone as T;
}

export function redactProducts<T extends Record<string, any>>(list: T[]): T[] {
  if (!Array.isArray(list)) return [];
  return list.map((item) => redactCost(item));
}

export function redactMaterials<T extends Record<string, any>>(list: T[]): T[] {
  if (!Array.isArray(list)) return [];
  return list.map((mat) => {
    const cleaned = redactCost(mat);
    if ("restock_history" in cleaned) {
      delete (cleaned as Record<string, any>).restock_history;
    }
    if ("bills" in cleaned) {
      delete (cleaned as Record<string, any>).bills;
    }
    return cleaned;
  });
}
