"use client";

import React, { useMemo, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useChannelInventoryActions } from "@/lib/hooks/useChannelInventory";
import {
  computeRecipeUnitCost,
  convertInventoryQty,
  getCompatibleUnits,
  roundCurrency,
  type ChannelMaterial,
  type ChannelProductRecipe,
  type InventoryChannel,
  type MaterialKind,
  type RecipeExtraCharge,
  type RecipeIngredientLine,
} from "@/lib/services/channelInventoryEngine";
import { cn } from "@/lib/utils/cn";
import { ChefHat, Flame, Loader2, Package, Plus, Sparkles, Trash2 } from "lucide-react";

export type ActiveInventoryTrackingMode = "recipe" | "ready_stock";

export interface ProductCostAndStockDraft {
  trackingMode: ActiveInventoryTrackingMode;
  manualCost: string;
  batchYield: string;
  ingredients: RecipeIngredientLine[];
  extraCharges: RecipeExtraCharge[];
  readyStock: string;
  readyCost: string;
  readyLowLevel: string;
}

const RAW_MATERIAL_UNITS = ["kg", "g", "L", "ml", "pcs", "box", "pack", "roll", "bag"];
const QUICK_CHARGE_LABELS = ["Gas", "Electricity", "Labour", "Packaging"];

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export function buildInitialProductCostDraft(params: {
  manualCost?: number;
  existingRecipe?: ChannelProductRecipe | null;
  linkedReadyMaterial?: ChannelMaterial | null;
  rawMaterials: ChannelMaterial[];
  defaultTrackingMode?: ActiveInventoryTrackingMode;
}): ProductCostAndStockDraft {
  const {
    manualCost = 0,
    existingRecipe,
    linkedReadyMaterial,
    rawMaterials,
    defaultTrackingMode = "recipe",
  } = params;

  const trackingMode: ActiveInventoryTrackingMode =
    existingRecipe?.tracking_mode === "ready_stock"
      ? "ready_stock"
      : existingRecipe?.tracking_mode === "recipe"
        ? "recipe"
        : linkedReadyMaterial
          ? "ready_stock"
          : defaultTrackingMode;

  const fallbackIngredients: RecipeIngredientLine[] =
    rawMaterials.length > 0
      ? [
          {
            material_id: "",
            qty: 0,
            unit: "",
          },
        ]
      : [];

  return {
    trackingMode,
    manualCost: manualCost > 0 ? String(manualCost) : "",
    batchYield: String(existingRecipe?.batch_yield || 1),
    ingredients:
      existingRecipe?.ingredients && existingRecipe.ingredients.length > 0
        ? existingRecipe.ingredients.map((i) => ({ ...i }))
        : fallbackIngredients,
    extraCharges:
      existingRecipe?.extra_charges && existingRecipe.extra_charges.length > 0
        ? existingRecipe.extra_charges.map((c) => ({ ...c }))
        : [],
    readyStock:
      linkedReadyMaterial && linkedReadyMaterial.current_stock > 0
        ? String(linkedReadyMaterial.current_stock)
        : "",
    readyCost:
      linkedReadyMaterial && linkedReadyMaterial.cost_per_unit > 0
        ? String(linkedReadyMaterial.cost_per_unit)
        : manualCost > 0
          ? String(manualCost)
          : "",
    readyLowLevel: String(linkedReadyMaterial?.low_stock_level ?? 5),
  };
}

export function computeDraftUnitCost(params: {
  inventoryEnabled: boolean;
  draft: ProductCostAndStockDraft;
  materials: ChannelMaterial[];
}): number {
  const { inventoryEnabled, draft, materials } = params;
  if (!inventoryEnabled) {
    return Math.max(0, Number(draft.manualCost) || 0);
  }
  if (draft.trackingMode === "ready_stock") {
    return Math.max(0, Number(draft.readyCost) || 0);
  }
  const materialsById = new Map(materials.map((m) => [m.id, m]));
  return computeRecipeUnitCost(
    {
      batch_yield: Math.max(1, Number(draft.batchYield) || 1),
      ingredients: draft.ingredients,
      extra_charges: draft.extraCharges,
    },
    materialsById
  );
}

export function ProductCostAndStockFields({
  bizId,
  channel,
  inventoryEnabled,
  sellingPrice,
  unit,
  currencySymbol = "₹",
  materials,
  draft,
  onChange,
}: {
  bizId: string;
  channel: InventoryChannel;
  inventoryEnabled: boolean;
  sellingPrice: number;
  unit: string;
  currencySymbol?: string;
  materials: ChannelMaterial[];
  draft: ProductCostAndStockDraft;
  onChange: React.Dispatch<React.SetStateAction<ProductCostAndStockDraft>>;
}) {
  const { toast } = useToast();
  const actions = useChannelInventoryActions(bizId, channel);

  const rawMaterials = useMemo(
    () => materials.filter((m) => m.kind !== "ready_item" && m.is_active !== false),
    [materials]
  );
  const materialsById = useMemo(
    () => new Map(rawMaterials.map((m) => [m.id, m])),
    [rawMaterials]
  );

  // Inline quick raw material creator inside recipe tab
  const [quickMatOpen, setQuickMatOpen] = useState(false);
  const [qName, setQName] = useState("");
  const [qKind, setQKind] = useState<MaterialKind>("ingredient");
  const [qUnit, setQUnit] = useState("kg");
  const [qStock, setQStock] = useState("");
  const [qBill, setQBill] = useState("");
  const [qUnitCost, setQUnitCost] = useState("");

  const effectiveUnitCost = useMemo(
    () =>
      computeDraftUnitCost({
        inventoryEnabled,
        draft,
        materials: rawMaterials,
      }),
    [inventoryEnabled, draft, rawMaterials]
  );

  const parsedBatchYield = Math.max(1, Number(draft.batchYield) || 1);
  const hasAnyIngredientQty = useMemo(
    () => draft.ingredients.some((ing) => Number(ing.qty) > 0),
    [draft.ingredients]
  );
  const extraChargesTotal = useMemo(
    () =>
      roundCurrency(
        (draft.extraCharges || []).reduce(
          (sum, c) => sum + Math.max(0, Number(c.amount) || 0),
          0
        )
      ),
    [draft.extraCharges]
  );
  const usedMaterialIds = useMemo(
    () => new Set(draft.ingredients.map((ing) => ing.material_id).filter(Boolean)),
    [draft.ingredients]
  );
  const canAddMoreIngredients = draft.ingredients.length < rawMaterials.length;
  const isRecipeIncomplete =
    inventoryEnabled &&
    draft.trackingMode === "recipe" &&
    !hasAnyIngredientQty;

  const previewProfit = roundCurrency(Math.max(0, sellingPrice) - effectiveUnitCost);
  const previewMargin =
    sellingPrice > 0 ? Math.round((previewProfit / sellingPrice) * 100) : 0;

  const handleQuickBillChange = (billStr: string, stockStr = qStock) => {
    setQBill(billStr);
    const bill = Number(billStr);
    const qty = Number(stockStr);
    if (Number.isFinite(bill) && bill > 0 && Number.isFinite(qty) && qty > 0) {
      setQUnitCost(String(roundCurrency(bill / qty)));
    } else {
      setQUnitCost("");
    }
  };

  const handleQuickCreateMaterial = async () => {
    const cleanName = qName.trim().replace(/\s+/g, " ");
    if (!cleanName) {
      toast({ title: "Enter material name", variant: "error" });
      return;
    }
    const existingMat = rawMaterials.find(
      (m) => m.name.trim().replace(/\s+/g, " ").toLowerCase() === cleanName.toLowerCase()
    );
    if (existingMat) {
      toast({
        title: "Ingredient already exists",
        description: `"${existingMat.name}" is already in Raw Materials.`,
        variant: "error",
      });
      return;
    }
    const formattedName = cleanName.replace(/\b\w/g, (c) => c.toUpperCase());
    try {
      const res = await actions.saveMaterial.mutateAsync({
        name: formattedName,
        kind: qKind,
        unit: qUnit,
        current_stock: Math.max(0, Number(qStock) || 0),
        cost_per_unit: Math.max(0, Number(qUnitCost) || 0),
        low_stock_level: 5,
      });
      const created: ChannelMaterial | undefined = res?.material;
      if (created?.id) {
        onChange((prev) => ({
          ...prev,
          ingredients: prev.ingredients.some((ing) => ing.material_id === created.id)
            ? prev.ingredients
            : [
                ...prev.ingredients.filter((ing) => ing.material_id),
                {
                  material_id: created.id,
                  qty: 0,
                  unit: getCompatibleUnits(created.unit)[0],
                },
              ],
        }));
      }
      toast({ title: `${formattedName} added to Raw Materials`, variant: "success" });
      setQName("");
      setQStock("");
      setQBill("");
      setQUnitCost("");
      setQuickMatOpen(false);
    } catch (err: unknown) {
      toast({ title: "Could not add material", description: getErrorMessage(err), variant: "error" });
    }
  };

  if (!inventoryEnabled) {
    return (
      <div className="space-y-3.5">
        <div>
          <label className="text-xs font-semibold text-slate-700 block mb-1.5">
            Making / Buying Cost ({currencySymbol})
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
              {currencySymbol}
            </span>
            <input
              type="number"
              step="0.5"
              min="0"
              placeholder="18"
              value={draft.manualCost}
              onWheel={(e) => e.currentTarget.blur()}
              onChange={(e) => onChange((prev) => ({ ...prev, manualCost: e.target.value }))}
              className="w-full h-10 pl-7 pr-3 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-all"
            />
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            Materials, packaging, or buying cost per {unit || "unit"}
          </span>
        </div>

        <ProfitPreviewCard
          currencySymbol={currencySymbol}
          unit={unit}
          sellingPrice={sellingPrice}
          unitCost={effectiveUnitCost}
          profit={previewProfit}
          margin={previewMargin}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* 2-Option Segmented Selector */}
      <div>
        <label className="text-xs font-semibold text-slate-700 block mb-1.5">
          Stock &amp; Cost Tracking
        </label>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100/90 border border-slate-200/80">
          <button
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, trackingMode: "recipe" }))}
            className={cn(
              "py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
              draft.trackingMode === "recipe"
                ? "bg-white text-[#2563EB] shadow-xs ring-1 ring-slate-200/80"
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            <ChefHat size={14} className="shrink-0" />
            <span>Made from Recipe</span>
          </button>
          <button
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, trackingMode: "ready_stock" }))}
            className={cn(
              "py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
              draft.trackingMode === "ready_stock"
                ? "bg-white text-[#2563EB] shadow-xs ring-1 ring-slate-200/80"
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            <Package size={14} className="shrink-0" />
            <span>Ready Item Stock</span>
          </button>
        </div>
      </div>

      {/* Option 1: Made from Recipe */}
      {draft.trackingMode === "recipe" && (
        <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-3">
          {/* Plain-English Yield Header */}
          <div className="pb-2.5 border-b border-slate-200/70 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Ingredients for</span>
                <div className="inline-flex items-center h-8 rounded-lg border border-slate-200 bg-white overflow-hidden focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/15 transition-all">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    aria-label="Recipe yield quantity"
                    value={draft.batchYield}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => onChange((prev) => ({ ...prev, batchYield: e.target.value }))}
                    className="w-12 h-full px-2 text-center text-xs font-bold text-slate-900 tabular-nums focus:outline-none"
                  />
                  <span className="h-full px-2.5 flex items-center bg-slate-50 border-l border-slate-200 text-[11px] font-semibold text-slate-600">
                    {unit || "Unit"}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setQuickMatOpen((v) => !v)}
                className={cn(
                  "px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1",
                  quickMatOpen
                    ? "bg-slate-200/70 text-slate-700 border-slate-300"
                    : "bg-white text-[#2563EB] border-slate-200 hover:border-blue-300 hover:bg-blue-50/50"
                )}
              >
                <Plus size={12} className={cn("transition-transform", quickMatOpen && "rotate-45")} />
                <span>{quickMatOpen ? "Close" : "New Raw Material"}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {parsedBatchYield > 1
                ? `Batch recipe for ${parsedBatchYield} ${unit || "units"} — cost per ${unit || "unit"} is automatically divided by ${parsedBatchYield}.`
                : `Amounts below are for 1 ${unit || "unit"}. Increase this number if you prepare in batches (e.g. 10).`}
            </p>
          </div>

          {/* Inline Quick Material Drawer */}
          {quickMatOpen && (
            <div className="p-3 rounded-xl bg-white border border-blue-200/80 shadow-2xs space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#2563EB]">
                <Sparkles size={12} />
                <span>Quick Add Raw Material</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2">
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                    Material Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Milk, Tea Powder, Sugar"
                    value={qName}
                    onChange={(e) => setQName(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-900 capitalize focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                    Type
                  </label>
                  <select
                    value={qKind}
                    onChange={(e) => setQKind(e.target.value as MaterialKind)}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value="ingredient">Ingredient</option>
                    <option value="packaging">Packaging</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                    Buy Unit
                  </label>
                  <select
                    value={qUnit}
                    onChange={(e) => setQUnit(e.target.value)}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:border-[#2563EB]"
                  >
                    {RAW_MATERIAL_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                    Stock ({qUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="e.g. 10"
                    value={qStock}
                    onChange={(e) => {
                      setQStock(e.target.value);
                      handleQuickBillChange(qBill, e.target.value);
                    }}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                    Total Bill ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="e.g. 600"
                    value={qBill}
                    onChange={(e) => handleQuickBillChange(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                    Auto Cost / {qUnit}
                  </label>
                  <input
                    type="text"
                    disabled
                    readOnly
                    placeholder="Bill ÷ Stock"
                    value={qUnitCost ? `${currencySymbol}${qUnitCost}/${qUnit}` : ""}
                    title="Auto-calculated from Total Bill ÷ Stock"
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 tabular-nums cursor-not-allowed"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={actions.saveMaterial.isPending}
                    onClick={handleQuickCreateMaterial}
                    className="w-full h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-60"
                  >
                    {actions.saveMaterial.isPending ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Plus size={12} />
                    )}
                    <span>Add &amp; Attach</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {rawMaterials.length === 0 ? (
            <p className="text-xs text-slate-500 py-1.5">
              No raw materials yet — click <strong className="text-slate-700">New Raw Material</strong> above to add flour, milk, sugar, or packaging.
            </p>
          ) : (
            <div className="space-y-2">
              {draft.ingredients.length > 0 && (
                <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_76px_74px_56px_28px] gap-2 px-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <span>Ingredient</span>
                  <span className="text-center">Qty</span>
                  <span>Unit</span>
                  <span className="text-right">Cost</span>
                  <span />
                </div>
              )}

              {draft.ingredients.map((ing, idx) => {
                const mat = materialsById.get(ing.material_id);
                const compatUnits = mat ? getCompatibleUnits(mat.unit) : [];
                const lineCost = mat
                  ? roundCurrency(
                      convertInventoryQty(ing.qty, ing.unit, mat.unit) * mat.cost_per_unit
                    )
                  : 0;

                return (
                  <div
                    key={`${ing.material_id || "empty"}-${idx}`}
                    className="grid grid-cols-12 sm:grid-cols-[minmax(0,1fr)_76px_74px_56px_28px] gap-1.5 sm:gap-2 items-center"
                  >
                    <select
                      aria-label="Ingredient"
                      value={ing.material_id}
                      onChange={(e) => {
                        const chosenId = e.target.value;
                        if (
                          chosenId &&
                          chosenId !== ing.material_id &&
                          draft.ingredients.some((row, i) => i !== idx && row.material_id === chosenId)
                        ) {
                          toast({
                            title: "Ingredient already added",
                            description: "Update the quantity on the existing row instead.",
                            variant: "error",
                          });
                          return;
                        }
                        const nextMat = chosenId ? materialsById.get(chosenId) : undefined;
                        const nextUnit = nextMat ? getCompatibleUnits(nextMat.unit)[0] : "";
                        onChange((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.map((row, i) =>
                            i === idx ? { ...row, material_id: chosenId, unit: nextUnit } : row
                          ),
                        }));
                      }}
                      className={cn(
                        "col-span-5 sm:col-span-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium truncate focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15",
                        ing.material_id ? "text-slate-800" : "text-slate-400"
                      )}
                    >
                      <option value="">Select ingredient…</option>
                      {rawMaterials.map((m) => {
                        const usedElsewhere =
                          m.id !== ing.material_id && usedMaterialIds.has(m.id);
                        return (
                          <option key={m.id} value={m.id} disabled={usedElsewhere}>
                            {m.name} ({currencySymbol}{m.cost_per_unit}/{m.unit})
                            {usedElsewhere ? " — Added" : ""}
                          </option>
                        );
                      })}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={!mat}
                      aria-label="Quantity"
                      value={ing.qty || ""}
                      placeholder="0"
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        onChange((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.map((row, i) =>
                            i === idx ? { ...row, qty: val } : row
                          ),
                        }));
                      }}
                      className="col-span-3 sm:col-span-1 h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 text-center tabular-nums placeholder:text-slate-300 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                    />
                    <select
                      aria-label="Ingredient unit"
                      disabled={!mat}
                      value={mat ? ing.unit : ""}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.map((row, i) =>
                            i === idx ? { ...row, unit: e.target.value } : row
                          ),
                        }))
                      }
                      className="col-span-2 sm:col-span-1 h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                    >
                      {!mat && <option value="">—</option>}
                      {compatUnits.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <span className="col-span-1 sm:col-span-1 text-right text-xs font-semibold text-slate-600 tabular-nums">
                      {currencySymbol}{lineCost}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.filter((_, i) => i !== idx),
                        }))
                      }
                      className="col-span-1 sm:col-span-1 h-7 w-7 mx-auto rounded-md flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      title="Remove ingredient"
                      aria-label="Remove ingredient"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}

              {canAddMoreIngredients ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange((prev) => ({
                      ...prev,
                      ingredients: [
                        ...prev.ingredients,
                        {
                          material_id: "",
                          qty: 0,
                          unit: "",
                        },
                      ],
                    }));
                  }}
                  className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer pt-1 transition-colors"
                >
                  <Plus size={13} />
                  <span>Add Ingredient</span>
                </button>
              ) : (
                <p className="text-[11px] text-slate-400 pt-1">
                  All raw materials added — click <strong className="text-slate-600">New Raw Material</strong> above to add another.
                </p>
              )}
            </div>
          )}

          {/* Additional Charges (Approx.) — Gas, Electricity, Labour, etc. */}
          <div className="pt-3 border-t border-slate-200/70 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Flame size={13} className="text-amber-500 shrink-0" />
                <span className="text-xs font-semibold text-slate-700">
                  Additional Charges
                </span>
                <span className="text-[10px] font-medium text-slate-400">
                  (approx. per {parsedBatchYield > 1 ? `${parsedBatchYield} ${unit || "units"}` : unit || "unit"})
                </span>
              </div>
              {extraChargesTotal > 0 && (
                <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                  {currencySymbol}{extraChargesTotal}
                  {parsedBatchYield > 1 && (
                    <span className="text-slate-400 font-medium">
                      {" "}({currencySymbol}{roundCurrency(extraChargesTotal / parsedBatchYield)}/{unit || "Unit"})
                    </span>
                  )}
                </span>
              )}
            </div>

            {draft.extraCharges.length > 0 && (
              <div className="space-y-1.5">
                {draft.extraCharges.map((charge, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[minmax(0,1fr)_96px_28px] gap-1.5 sm:gap-2 items-center"
                  >
                    <input
                      type="text"
                      placeholder="e.g. Gas, Electricity, Water"
                      value={charge.label}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          extraCharges: prev.extraCharges.map((row, i) =>
                            i === idx ? { ...row, label: e.target.value } : row
                          ),
                        }))
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 capitalize focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                        {currencySymbol}
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="0"
                        aria-label="Approx charge amount"
                        value={charge.amount || ""}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          onChange((prev) => ({
                            ...prev,
                            extraCharges: prev.extraCharges.map((row, i) =>
                              i === idx ? { ...row, amount: val } : row
                            ),
                          }));
                        }}
                        className="w-full h-9 pl-6 pr-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          extraCharges: prev.extraCharges.filter((_, i) => i !== idx),
                        }))
                      }
                      className="h-7 w-7 mx-auto rounded-md flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      title="Remove charge"
                      aria-label="Remove charge"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {QUICK_CHARGE_LABELS.filter(
                (label) =>
                  !draft.extraCharges.some(
                    (c) => c.label.trim().toLowerCase() === label.toLowerCase()
                  )
              ).map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() =>
                    onChange((prev) => ({
                      ...prev,
                      extraCharges: [...prev.extraCharges, { label, amount: 0 }],
                    }))
                  }
                  className="px-2 py-1 rounded-md text-[11px] font-medium text-slate-600 bg-white border border-slate-200 hover:border-blue-300 hover:text-[#2563EB] hover:bg-blue-50/40 transition-colors cursor-pointer"
                >
                  + {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    extraCharges: [...prev.extraCharges, { label: "", amount: 0 }],
                  }))
                }
                className="px-2 py-1 rounded-md text-[11px] font-semibold text-[#2563EB] hover:bg-blue-50/60 transition-colors cursor-pointer inline-flex items-center gap-1"
              >
                <Plus size={11} />
                <span>Custom</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Option 2: Ready Item Stock */}
      {draft.trackingMode === "ready_stock" && (
        <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="text-[11px] font-semibold text-slate-600 block mb-1">
              Opening Stock ({unit || "Unit"})
            </label>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="e.g. 50"
              value={draft.readyStock}
              onChange={(e) => onChange((prev) => ({ ...prev, readyStock: e.target.value }))}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 tabular-nums placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-600 block mb-1">
              Cost / {unit || "Unit"}
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                {currencySymbol}
              </span>
              <input
                type="number"
                min="0"
                step="any"
                placeholder="e.g. 15"
                value={draft.readyCost}
                onChange={(e) => onChange((prev) => ({ ...prev, readyCost: e.target.value }))}
                className="w-full h-9 pl-6 pr-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 tabular-nums placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-600 block mb-1">
              Low Stock Alert
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={draft.readyLowLevel}
              onChange={(e) => onChange((prev) => ({ ...prev, readyLowLevel: e.target.value }))}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>
        </div>
      )}

      <ProfitPreviewCard
        currencySymbol={currencySymbol}
        unit={unit}
        sellingPrice={sellingPrice}
        unitCost={effectiveUnitCost}
        profit={previewProfit}
        margin={previewMargin}
        isRecipeIncomplete={isRecipeIncomplete}
      />
    </div>
  );
}

function ProfitPreviewCard({
  currencySymbol,
  unit,
  sellingPrice,
  unitCost,
  profit,
  margin,
  isRecipeIncomplete = false,
}: {
  currencySymbol: string;
  unit: string;
  sellingPrice: number;
  unitCost: number;
  profit: number;
  margin: number;
  isRecipeIncomplete?: boolean;
}) {
  const isLoss = sellingPrice > 0 && profit < 0;
  const isLowMargin = !isRecipeIncomplete && !isLoss && sellingPrice > 0 && margin < 15;
  const isNeutral = isRecipeIncomplete || sellingPrice <= 0;

  const containerTone = isLoss
    ? "bg-rose-50/80 border-rose-200"
    : isLowMargin
      ? "bg-amber-50/80 border-amber-200"
      : isNeutral
        ? "bg-slate-50 border-slate-200/80"
        : "bg-emerald-50/70 border-emerald-200/80";

  const profitTone = isLoss
    ? "text-rose-700"
    : isLowMargin
      ? "text-amber-800"
      : isNeutral
        ? "text-slate-700"
        : "text-emerald-700";

  const badgeTone = isLoss
    ? "bg-rose-100 text-rose-800 border-rose-200"
    : isLowMargin
      ? "bg-amber-100 text-amber-900 border-amber-200"
      : isNeutral
        ? "bg-slate-200/70 text-slate-600 border-slate-300/80"
        : "bg-emerald-100 text-emerald-800 border-emerald-200";

  const formattedProfit =
    profit < 0
      ? `-${currencySymbol}${Math.abs(profit)}`
      : `${currencySymbol}${profit}`;

  return (
    <div className={cn("p-3 rounded-xl border transition-colors", containerTone)}>
      <div className="grid grid-cols-3 gap-2 items-center">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
            Unit Cost
          </span>
          <span className="text-sm font-bold text-slate-800 tabular-nums">
            {currencySymbol}{unitCost}
          </span>
        </div>

        <div className="border-x border-slate-200/70 px-2.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
            {isLoss ? "Loss / " : "Profit / "}
            {unit || "Unit"}
          </span>
          <span className={cn("text-sm font-extrabold tabular-nums", profitTone)}>
            {formattedProfit}
          </span>
        </div>

        <div className="text-right">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
            Margin
          </span>
          <span
            className={cn(
              "inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold border tabular-nums",
              badgeTone
            )}
          >
            {isRecipeIncomplete ? "—" : `${margin}%`}
          </span>
        </div>
      </div>

      {isRecipeIncomplete && (
        <p className="text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-200/70">
          Enter ingredient quantities above to calculate true recipe cost &amp; margin.
        </p>
      )}
    </div>
  );
}
