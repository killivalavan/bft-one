export type InventoryChannel = "b2b" | "b2c" | "pos";
export type MaterialKind = "ingredient" | "packaging" | "ready_item";
export type ProductTrackingMode = "none" | "recipe" | "ready_stock";
export type StockStatus = "untracked" | "ok" | "low" | "out";

export interface ChannelMaterial {
  id: string;
  business_id?: string;
  channel: InventoryChannel;
  name: string;
  kind: MaterialKind;
  unit: string;
  cost_per_unit: number;
  current_stock: number;
  low_stock_level: number;
  linked_product_id?: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface RecipeIngredientLine {
  material_id: string;
  qty: number;
  unit: string;
}

export interface RecipeExtraCharge {
  label: string;
  amount: number;
}

export const RECIPE_CHARGE_PREFIX = "__charge__:";

export interface ChannelProductRecipe {
  id: string;
  business_id?: string;
  channel: InventoryChannel;
  product_id: string;
  tracking_mode: ProductTrackingMode;
  batch_yield: number;
  ingredients: RecipeIngredientLine[];
  extra_charges?: RecipeExtraCharge[];
  updated_at?: string;
}

export interface ChannelWasteLog {
  id: string;
  business_id?: string;
  channel: InventoryChannel;
  date: string;
  target_type: "material" | "product";
  target_id: string;
  target_name: string;
  quantity: number;
  unit: string;
  cost_loss: number;
  reason: string;
  notes?: string;
  created_at?: string;
}

export interface ProductInventoryMetrics {
  trackingMode: ProductTrackingMode;
  effectiveCost: number;
  source: "manual" | "recipe" | "ready_stock";
  /** For ready_stock: exact stock count. For recipe: theoretical exclusive max if all shared ingredients go only to this product. */
  availableUnits: number | null;
  lowThreshold: number | null;
  stockStatus: StockStatus;
  linkedMaterialId?: string;
  /** Recipe-only metadata for honest status badges & shared-ingredient awareness */
  ingredientCount?: number;
  limitingMaterialName?: string | null;
  lowMaterials?: string[];
  outMaterials?: string[];
  sharedIngredientCount?: number;
}

export interface SaleLineInput {
  product_id?: string;
  name?: string;
  qty?: number;
}

export interface ProductLookupInput {
  id: string;
  name: string;
  making_cost?: number;
  unit?: string;
}

export interface StockDeductionResult {
  updatedMaterials: ChannelMaterial[];
  deductedByMaterialId: Record<string, number>;
}

const WEIGHT_TO_G: Record<string, number> = {
  kg: 1000,
  g: 1,
  gm: 1,
  gms: 1,
};

const VOLUME_TO_ML: Record<string, number> = {
  l: 1000,
  ltr: 1000,
  litre: 1000,
  litres: 1000,
  ml: 1,
};

function normUnit(u?: string): string {
  return String(u || "pcs").trim().toLowerCase();
}

export function roundQty(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n * 1000) / 1000);
}

export function roundCurrency(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

/**
 * Converts `qty` from `fromUnit` into `toUnit`.
 * Supports weight (kg <-> g), volume (L <-> ml), and count (1:1 fallback).
 */
export function convertInventoryQty(qty: number, fromUnit: string, toUnit: string): number {
  const safeQty = Number(qty) || 0;
  if (safeQty === 0) return 0;
  const from = normUnit(fromUnit);
  const to = normUnit(toUnit);
  if (from === to) return safeQty;

  if (from in WEIGHT_TO_G && to in WEIGHT_TO_G) {
    return (safeQty * WEIGHT_TO_G[from]) / WEIGHT_TO_G[to];
  }
  if (from in VOLUME_TO_ML && to in VOLUME_TO_ML) {
    return (safeQty * VOLUME_TO_ML[from]) / VOLUME_TO_ML[to];
  }
  return safeQty;
}

/**
 * Returns compatible recipe units for a material's base unit so users only pick valid units.
 */
export function getCompatibleUnits(baseUnit: string): string[] {
  const u = normUnit(baseUnit);
  if (u in WEIGHT_TO_G) return ["g", "kg"];
  if (u in VOLUME_TO_ML) return ["ml", "L"];
  return [baseUnit || "pcs"];
}

export function normalizeChannelMaterial(
  raw: Record<string, unknown> | null | undefined,
  channel: InventoryChannel
): ChannelMaterial {
  const cost = Number(raw?.cost_per_unit);
  const stock = Number(raw?.current_stock);
  const low = Number(raw?.low_stock_level);
  const kind: MaterialKind =
    raw?.kind === "packaging" || raw?.kind === "ready_item" ? raw.kind : "ingredient";

  return {
    id: String(raw?.id || `mat-${Date.now()}`),
    business_id: raw?.business_id ? String(raw.business_id) : undefined,
    channel: raw?.channel === "b2c" || raw?.channel === "b2b" ? raw.channel : channel,
    name: String(raw?.name || "Material").trim(),
    kind,
    unit: String(raw?.unit || "kg").trim() || "kg",
    cost_per_unit: Number.isFinite(cost) ? Math.max(0, roundCurrency(cost)) : 0,
    current_stock: Number.isFinite(stock) ? Math.max(0, roundQty(stock)) : 0,
    low_stock_level: Number.isFinite(low) ? Math.max(0, roundQty(low)) : 5,
    linked_product_id: raw?.linked_product_id ? String(raw.linked_product_id) : null,
    is_active: raw?.is_active !== false,
    created_at: typeof raw?.created_at === "string" ? raw.created_at : undefined,
    updated_at: typeof raw?.updated_at === "string" ? raw.updated_at : undefined,
  };
}

export function serializeRecipeIngredients(
  ingredients: RecipeIngredientLine[],
  extraCharges?: RecipeExtraCharge[]
): Array<Record<string, unknown>> {
  const realRows: Array<Record<string, unknown>> = (ingredients || [])
    .filter((ing) => ing && ing.material_id && !ing.material_id.startsWith(RECIPE_CHARGE_PREFIX))
    .map((ing) => ({
      material_id: String(ing.material_id),
      qty: Math.max(0, Number(ing.qty) || 0),
      unit: String(ing.unit || "pcs").trim() || "pcs",
    }));

  const chargeRows: Array<Record<string, unknown>> = (extraCharges || [])
    .filter((c) => c && String(c.label || "").trim() && Number(c.amount) > 0)
    .map((c, idx) => {
      const cleanLabel = String(c.label).trim();
      const slug = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `item-${idx}`;
      return {
        material_id: `${RECIPE_CHARGE_PREFIX}${slug}-${idx}`,
        qty: Math.max(0, Number(c.amount) || 0),
        unit: cleanLabel,
      };
    });

  return [...realRows, ...chargeRows];
}

export function normalizeChannelRecipe(
  raw: Record<string, unknown> | null | undefined,
  channel: InventoryChannel
): ChannelProductRecipe {
  const mode: ProductTrackingMode =
    raw?.tracking_mode === "recipe" || raw?.tracking_mode === "ready_stock"
      ? raw.tracking_mode
      : "none";
  const yieldVal = Number(raw?.batch_yield);
  const rawIngredients = Array.isArray(raw?.ingredients) ? raw.ingredients : [];

  const ingredients: RecipeIngredientLine[] = [];
  const embeddedCharges: RecipeExtraCharge[] = [];

  for (const ing of rawIngredients) {
    if (!ing || typeof ing !== "object" || !("material_id" in ing) || !ing.material_id) continue;
    const matId = String(ing.material_id);
    if (matId.startsWith(RECIPE_CHARGE_PREFIX)) {
      const label = String(ing.unit || "").trim();
      const amount = Math.max(0, Number(ing.qty) || 0);
      if (label && amount > 0) {
        embeddedCharges.push({ label, amount });
      }
      continue;
    }
    ingredients.push({
      material_id: matId,
      qty: Math.max(0, Number(ing.qty) || 0),
      unit: String(ing.unit || "pcs").trim() || "pcs",
    });
  }

  const rawExtraCharges = Array.isArray(raw?.extra_charges) ? raw.extra_charges : [];
  const explicitCharges: RecipeExtraCharge[] = rawExtraCharges
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
    .map((c) => ({
      label: String(c.label || "").trim(),
      amount: Math.max(0, Number(c.amount) || 0),
    }))
    .filter((c) => c.label.length > 0 && c.amount > 0);

  const extra_charges = explicitCharges.length > 0 ? explicitCharges : embeddedCharges;

  return {
    id: String(raw?.id || `rec-${String(raw?.product_id || Date.now())}`),
    business_id: raw?.business_id ? String(raw.business_id) : undefined,
    channel: raw?.channel === "b2c" || raw?.channel === "b2b" ? raw.channel : channel,
    product_id: String(raw?.product_id || ""),
    tracking_mode: mode,
    batch_yield: Number.isFinite(yieldVal) && yieldVal > 0 ? yieldVal : 1,
    ingredients,
    ...(extra_charges.length > 0 ? { extra_charges } : {}),
    updated_at: typeof raw?.updated_at === "string" ? raw.updated_at : undefined,
  };
}

/**
 * Computes the cost per 1 sold unit from a recipe, its material prices, and approx extra charges.
 */
export function computeRecipeUnitCost(
  recipe: Pick<ChannelProductRecipe, "batch_yield" | "ingredients" | "extra_charges">,
  materialsById: Map<string, ChannelMaterial>
): number {
  const batchYield = Number(recipe.batch_yield) > 0 ? Number(recipe.batch_yield) : 1;
  let batchCost = 0;

  for (const ing of recipe.ingredients || []) {
    const mat = materialsById.get(ing.material_id);
    if (!mat) continue;
    const qtyInBaseUnit = convertInventoryQty(ing.qty, ing.unit, mat.unit);
    batchCost += qtyInBaseUnit * Math.max(0, Number(mat.cost_per_unit) || 0);
  }

  for (const charge of recipe.extra_charges || []) {
    batchCost += Math.max(0, Number(charge.amount) || 0);
  }

  return roundCurrency(batchCost / batchYield);
}

/**
 * Resolves live cost and stock availability for a product.
 * Always returns manual cost + untracked when `inventoryEnabled === false`.
 */
export function resolveProductInventoryMetrics(params: {
  inventoryEnabled: boolean;
  product: ProductLookupInput;
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
}): ProductInventoryMetrics {
  const { inventoryEnabled, product, materials, recipes } = params;
  const manualCost = Math.max(0, Number(product.making_cost) || 0);

  if (!inventoryEnabled) {
    return {
      trackingMode: "none",
      effectiveCost: manualCost,
      source: "manual",
      availableUnits: null,
      lowThreshold: null,
      stockStatus: "untracked",
    };
  }

  const recipe = recipes.find((r) => r.product_id === product.id);
  const activeMaterials = materials.filter((m) => m.is_active !== false);
  const materialsById = new Map(activeMaterials.map((m) => [m.id, m]));

  // Ready-stock mode: either explicit recipe mode or a ready_item linked to this product
  const linkedReady = activeMaterials.find(
    (m) => m.kind === "ready_item" && m.linked_product_id === product.id
  );

  if (recipe?.tracking_mode === "ready_stock" || (!recipe && linkedReady)) {
    if (!linkedReady) {
      return {
        trackingMode: "ready_stock",
        effectiveCost: manualCost,
        source: "manual",
        availableUnits: 0,
        lowThreshold: 0,
        stockStatus: "out",
      };
    }

    const avail = Math.max(0, Number(linkedReady.current_stock) || 0);
    const low = Math.max(0, Number(linkedReady.low_stock_level) || 0);
    const stockStatus: StockStatus = avail <= 0 ? "out" : avail <= low ? "low" : "ok";
    const readyCost =
      linkedReady.cost_per_unit > 0 ? linkedReady.cost_per_unit : manualCost;

    return {
      trackingMode: "ready_stock",
      effectiveCost: readyCost,
      source: linkedReady.cost_per_unit > 0 ? "ready_stock" : "manual",
      availableUnits: roundQty(avail),
      lowThreshold: low,
      stockStatus,
      linkedMaterialId: linkedReady.id,
    };
  }

  if (recipe?.tracking_mode === "recipe" && recipe.ingredients.length > 0) {
    const unitCost = computeRecipeUnitCost(recipe, materialsById);
    const batchYield = recipe.batch_yield > 0 ? recipe.batch_yield : 1;

    let minMakeable = Infinity;
    let anyLow = false;
    let limitingMaterialName: string | null = null;
    const lowMaterials: string[] = [];
    const outMaterials: string[] = [];

    const otherRecipeMaterialIds = new Set<string>();
    for (const other of recipes) {
      if (other.product_id === product.id || other.tracking_mode !== "recipe") continue;
      for (const otherIng of other.ingredients || []) {
        if (otherIng.material_id) otherRecipeMaterialIds.add(otherIng.material_id);
      }
    }
    const seenSharedIds = new Set<string>();

    for (const ing of recipe.ingredients) {
      const mat = materialsById.get(ing.material_id);
      if (!mat) {
        minMakeable = 0;
        if (!outMaterials.includes("Missing item")) outMaterials.push("Missing item");
        limitingMaterialName = "Missing item";
        continue;
      }

      if (otherRecipeMaterialIds.has(mat.id)) {
        seenSharedIds.add(mat.id);
      }

      const perUnitBase = convertInventoryQty(ing.qty, ing.unit, mat.unit) / batchYield;
      const canMake =
        perUnitBase > 0
          ? Math.floor((Math.max(0, mat.current_stock) + 1e-9) / perUnitBase)
          : Infinity;

      if (perUnitBase > 0 && canMake < minMakeable) {
        minMakeable = canMake;
        limitingMaterialName = mat.name;
      }

      if (mat.current_stock <= 0 || (perUnitBase > 0 && canMake <= 0)) {
        if (!outMaterials.includes(mat.name)) outMaterials.push(mat.name);
        if (minMakeable === 0 && !limitingMaterialName) {
          limitingMaterialName = mat.name;
        }
      } else if (mat.current_stock <= mat.low_stock_level) {
        anyLow = true;
        if (!lowMaterials.includes(mat.name)) lowMaterials.push(mat.name);
      }
    }

    const availableUnits = Number.isFinite(minMakeable) ? Math.max(0, minMakeable) : 0;
    const stockStatus: StockStatus =
      availableUnits <= 0 ? "out" : anyLow || availableUnits <= 5 ? "low" : "ok";

    return {
      trackingMode: "recipe",
      effectiveCost: unitCost > 0 ? unitCost : manualCost,
      source: unitCost > 0 ? "recipe" : "manual",
      availableUnits,
      lowThreshold: 5,
      stockStatus,
      ingredientCount: recipe.ingredients.length,
      limitingMaterialName,
      lowMaterials,
      outMaterials,
      sharedIngredientCount: seenSharedIds.size,
    };
  }

  return {
    trackingMode: "none",
    effectiveCost: manualCost,
    source: "manual",
    availableUnits: null,
    lowThreshold: null,
    stockStatus: "untracked",
  };
}

/**
 * Computes non-blocking stock deductions (clamped to >= 0) for a completed sale or dispatch.
 */
export function computeSaleStockDeductions(params: {
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
  products: ProductLookupInput[];
  items: SaleLineInput[];
}): StockDeductionResult {
  const { materials, recipes, products, items } = params;
  const deductedByMaterialId: Record<string, number> = {};

  const prodById = new Map(products.map((p) => [p.id, p]));
  const prodByName = new Map(products.map((p) => [p.name.trim().toLowerCase(), p]));
  const recipeByProdId = new Map(recipes.map((r) => [r.product_id, r]));
  const materialsById = new Map(materials.map((m) => [m.id, m]));

  for (const line of items || []) {
    const qty = Math.max(0, Number(line?.qty) || 0);
    if (qty <= 0) continue;

    const matchedProduct =
      (line.product_id ? prodById.get(String(line.product_id)) : undefined) ||
      (line.name ? prodByName.get(String(line.name).trim().toLowerCase()) : undefined);

    if (!matchedProduct) continue;

    const recipe = recipeByProdId.get(matchedProduct.id);
    const linkedReady = materials.find(
      (m) => m.is_active !== false && m.kind === "ready_item" && m.linked_product_id === matchedProduct.id
    );

    if (recipe?.tracking_mode === "recipe" && recipe.ingredients.length > 0) {
      const batchYield = recipe.batch_yield > 0 ? recipe.batch_yield : 1;
      for (const ing of recipe.ingredients) {
        const mat = materialsById.get(ing.material_id);
        if (!mat) continue;
        const delta = (convertInventoryQty(ing.qty, ing.unit, mat.unit) / batchYield) * qty;
        if (delta > 0) {
          deductedByMaterialId[mat.id] = (deductedByMaterialId[mat.id] || 0) + delta;
        }
      }
    } else if ((recipe?.tracking_mode === "ready_stock" || (!recipe && linkedReady)) && linkedReady) {
      deductedByMaterialId[linkedReady.id] = (deductedByMaterialId[linkedReady.id] || 0) + qty;
    }
  }

  const updatedMaterials = materials.map((mat) => {
    const delta = deductedByMaterialId[mat.id];
    if (!delta) return mat;
    return {
      ...mat,
      current_stock: Math.max(0, roundQty(mat.current_stock - delta)),
      updated_at: new Date().toISOString(),
    };
  });

  return { updatedMaterials, deductedByMaterialId };
}

/**
 * Computes weighted-average unit cost & updated stock after a restock purchase.
 */
export function applyMaterialRestock(params: {
  material: ChannelMaterial;
  addedQty: number;
  totalBillPaid?: number;
  unitCostOverride?: number;
}): ChannelMaterial {
  const { material, addedQty, totalBillPaid, unitCostOverride } = params;
  const qty = Math.max(0, Number(addedQty) || 0);
  if (qty <= 0) return material;

  const prevStock = Math.max(0, Number(material.current_stock) || 0);
  const prevCost = Math.max(0, Number(material.cost_per_unit) || 0);
  const nextStock = roundQty(prevStock + qty);

  let incomingUnitCost = prevCost;
  if (unitCostOverride !== undefined && Number.isFinite(Number(unitCostOverride)) && Number(unitCostOverride) > 0) {
    incomingUnitCost = Number(unitCostOverride);
  } else if (totalBillPaid !== undefined && Number.isFinite(Number(totalBillPaid)) && Number(totalBillPaid) > 0) {
    incomingUnitCost = Number(totalBillPaid) / qty;
  }

  const weightedCost =
    nextStock > 0 && (prevCost > 0 || incomingUnitCost > 0)
      ? roundCurrency((prevStock * prevCost + qty * incomingUnitCost) / nextStock)
      : prevCost;

  return {
    ...material,
    current_stock: nextStock,
    cost_per_unit: weightedCost,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Computes material stock deductions and rupee cost loss for a wastage log entry.
 * Clamps stock at 0 (never negative).
 */
export function computeWasteDeductions(params: {
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
  products: ProductLookupInput[];
  targetType: "material" | "product";
  targetId: string;
  quantity: number;
}): {
  updatedMaterials: ChannelMaterial[];
  costLoss: number;
  unit: string;
  targetName: string;
} {
  const { materials, recipes, products, targetType, targetId, quantity } = params;
  const qty = Math.max(0, Number(quantity) || 0);
  const materialsById = new Map(materials.map((m) => [m.id, m]));

  if (targetType === "material") {
    const mat = materialsById.get(targetId);
    if (!mat) {
      return { updatedMaterials: materials, costLoss: 0, unit: "pcs", targetName: "Unknown Material" };
    }
    const costLoss = roundCurrency(qty * Math.max(0, mat.cost_per_unit));
    const updatedMaterials = materials.map((m) =>
      m.id === mat.id
        ? { ...m, current_stock: Math.max(0, roundQty(m.current_stock - qty)), updated_at: new Date().toISOString() }
        : m
    );
    return { updatedMaterials, costLoss, unit: mat.unit, targetName: mat.name };
  }

  const prod = products.find((p) => p.id === targetId);
  if (!prod) {
    return { updatedMaterials: materials, costLoss: 0, unit: "pcs", targetName: "Unknown Product" };
  }

  const metrics = resolveProductInventoryMetrics({
    inventoryEnabled: true,
    product: prod,
    materials,
    recipes,
  });
  const costLoss = roundCurrency(qty * metrics.effectiveCost);
  const { updatedMaterials } = computeSaleStockDeductions({
    materials,
    recipes,
    products,
    items: [{ product_id: prod.id, name: prod.name, qty }],
  });

  return {
    updatedMaterials,
    costLoss,
    unit: prod.unit || "pcs",
    targetName: prod.name,
  };
}

function summarizeMaterialList(names?: string[], fallback?: string | null): string {
  const list = (names || []).filter(Boolean);
  if (list.length === 0) return fallback || "";
  if (list.length === 1) return list[0];
  return `${list[0]} +${list.length - 1}`;
}

/**
 * Formats an honest, user-friendly stock/readiness badge label for product lists and POS/Dispatch screens.
 * Ready-stock products show exact countable stock; recipe products show ingredient readiness rather than
 * misleading per-product "Can make X" totals that ignore shared ingredients.
 */
export function formatProductStockBadge(
  metrics: Pick<
    ProductInventoryMetrics,
    "trackingMode" | "stockStatus" | "availableUnits" | "limitingMaterialName" | "lowMaterials" | "outMaterials"
  >,
  options?: { compact?: boolean }
): string {
  const compact = Boolean(options?.compact);

  if (metrics.trackingMode === "ready_stock") {
    const qty = metrics.availableUnits ?? 0;
    if (compact) {
      return metrics.stockStatus === "out" ? "0 stock" : `Low: ${qty}`;
    }
    return `Stock: ${qty}`;
  }

  if (metrics.trackingMode === "recipe") {
    const prefix = compact ? "" : "Recipe · ";
    if (metrics.stockStatus === "out") {
      const matLabel = summarizeMaterialList(metrics.outMaterials, metrics.limitingMaterialName);
      return matLabel ? `${prefix}Out: ${matLabel}` : `${prefix}Out of stock`;
    }
    if (metrics.stockStatus === "low") {
      const matLabel = summarizeMaterialList(metrics.lowMaterials, metrics.limitingMaterialName);
      return matLabel ? `${prefix}Low: ${matLabel}` : `${prefix}Low stock`;
    }
    return compact ? "Ready" : `${prefix}Ready`;
  }

  return "";
}
