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
  type RecipeIngredientLine,
} from "@/lib/services/channelInventoryEngine";
import { cn } from "@/lib/utils/cn";
import { ChefHat, Loader2, Package, Plus, Sparkles, Trash2 } from "lucide-react";

export type ActiveInventoryTrackingMode = "recipe" | "ready_stock";

export interface ProductCostAndStockDraft {
  trackingMode: ActiveInventoryTrackingMode;
  manualCost: string;
  batchYield: string;
  ingredients: RecipeIngredientLine[];
  readyStock: string;
  readyCost: string;
  readyLowLevel: string;
}

const RAW_MATERIAL_UNITS = ["kg", "g", "L", "ml", "pcs", "box", "pack", "roll", "bag"];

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
            material_id: rawMaterials[0].id,
            qty: 0,
            unit: getCompatibleUnits(rawMaterials[0].unit)[0],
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
    if (!qName.trim()) {
      toast({ title: "Enter material name", variant: "error" });
      return;
    }
    try {
      const res = await actions.saveMaterial.mutateAsync({
        name: qName.trim(),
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
          ingredients: [
            ...prev.ingredients.filter((ing) => ing.material_id),
            {
              material_id: created.id,
              qty: 0,
              unit: getCompatibleUnits(created.unit)[0],
            },
          ],
        }));
      }
      toast({ title: `${qName.trim()} added to Raw Materials`, variant: "success" });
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
      <div className="space-y-3">
        <div>
          <label className="text-xs font-bold text-[#0F172A] block mb-1">
            Making / Buying Cost ({currencySymbol})
          </label>
          <input
            type="number"
            step="0.5"
            min="0"
            placeholder="18"
            value={draft.manualCost}
            onChange={(e) => onChange((prev) => ({ ...prev, manualCost: e.target.value }))}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold text-slate-700"
          />
          <span className="text-[10px] text-slate-400 block mt-0.5">
            Materials, packaging, or buying cost per {unit || "unit"}
          </span>
        </div>

        <ProfitPreviewCard
          currencySymbol={currencySymbol}
          unit={unit}
          unitCost={effectiveUnitCost}
          profit={previewProfit}
          margin={previewMargin}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* 2-Option Selector */}
      <div>
        <label className="text-xs font-bold text-[#0F172A] block mb-1.5">
          How do you track stock &amp; cost?
        </label>
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200">
          <button
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, trackingMode: "recipe" }))}
            className={cn(
              "py-2 px-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
              draft.trackingMode === "recipe"
                ? "bg-[#2563EB] text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <ChefHat size={14} className="shrink-0" />
            <span>Made from Recipe</span>
          </button>
          <button
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, trackingMode: "ready_stock" }))}
            className={cn(
              "py-2 px-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
              draft.trackingMode === "ready_stock"
                ? "bg-[#2563EB] text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Package size={14} className="shrink-0" />
            <span>Ready Item Stock</span>
          </button>
        </div>
      </div>

      {/* Option 1: Made from Recipe */}
      {draft.trackingMode === "recipe" && (
        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
              <span>1 Batch makes</span>
              <input
                type="number"
                min="1"
                step="any"
                value={draft.batchYield}
                onChange={(e) => onChange((prev) => ({ ...prev, batchYield: e.target.value }))}
                className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white text-center font-black"
              />
              <span>{unit || "Unit"}</span>
            </div>

            <button
              type="button"
              onClick={() => setQuickMatOpen((v) => !v)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 cursor-pointer inline-flex items-center gap-1"
            >
              <Plus size={12} />
              <span>{quickMatOpen ? "Close" : "New Raw Material"}</span>
            </button>
          </div>

          {/* Inline Quick Material Drawer */}
          {quickMatOpen && (
            <div className="p-2.5 rounded-xl bg-white border border-blue-200 space-y-2">
              <div className="flex items-center gap-1 text-[11px] font-extrabold text-blue-700">
                <Sparkles size={12} />
                <span>Quick Add Raw Material</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  placeholder="Name (e.g. Flour, Sugar)"
                  value={qName}
                  onChange={(e) => setQName(e.target.value)}
                  className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
                />
                <select
                  value={qKind}
                  onChange={(e) => setQKind(e.target.value as MaterialKind)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white"
                >
                  <option value="ingredient">Ingredient</option>
                  <option value="packaging">Packaging</option>
                </select>
                <select
                  value={qUnit}
                  onChange={(e) => setQUnit(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white"
                >
                  {RAW_MATERIAL_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder={`Stock (${qUnit})`}
                  value={qStock}
                  onChange={(e) => {
                    setQStock(e.target.value);
                    handleQuickBillChange(qBill, e.target.value);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold"
                />
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder={`Total Bill (${currencySymbol})`}
                  value={qBill}
                  onChange={(e) => handleQuickBillChange(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold"
                />
                <input
                  type="text"
                  disabled
                  readOnly
                  placeholder={`Auto Cost/${qUnit} (${currencySymbol})`}
                  value={qUnitCost ? `${currencySymbol}${qUnitCost}/${qUnit}` : ""}
                  title="Auto-calculated from Total Bill ÷ Stock"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100 text-xs font-bold text-slate-600 cursor-not-allowed"
                />
                <button
                  type="button"
                  disabled={actions.saveMaterial.isPending}
                  onClick={handleQuickCreateMaterial}
                  className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold cursor-pointer inline-flex items-center justify-center gap-1"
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
          )}

          {rawMaterials.length === 0 ? (
            <p className="text-[11px] text-slate-500 py-1">
              No raw materials yet — tap <strong>New Raw Material</strong> above to add flour, milk, sugar, or boxes.
            </p>
          ) : (
            <div className="space-y-1.5">
              {draft.ingredients.map((ing, idx) => {
                const mat = materialsById.get(ing.material_id);
                const compatUnits = mat ? getCompatibleUnits(mat.unit) : ["pcs"];
                const lineCost = mat
                  ? roundCurrency(
                      convertInventoryQty(ing.qty, ing.unit, mat.unit) * mat.cost_per_unit
                    )
                  : 0;

                return (
                  <div
                    key={`${ing.material_id}-${idx}`}
                    className="grid grid-cols-12 gap-1.5 items-center"
                  >
                    <select
                      value={ing.material_id}
                      onChange={(e) => {
                        const nextMat = materialsById.get(e.target.value);
                        const nextUnit = nextMat ? getCompatibleUnits(nextMat.unit)[0] : "pcs";
                        onChange((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.map((row, i) =>
                            i === idx ? { ...row, material_id: e.target.value, unit: nextUnit } : row
                          ),
                        }));
                      }}
                      className="col-span-5 px-2 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                    >
                      {rawMaterials.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({currencySymbol}{m.cost_per_unit}/{m.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={ing.qty || ""}
                      placeholder="Qty"
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        onChange((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.map((row, i) =>
                            i === idx ? { ...row, qty: val } : row
                          ),
                        }));
                      }}
                      className="col-span-3 px-2 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-center placeholder:text-slate-400 placeholder:font-semibold"
                    />
                    <select
                      value={ing.unit}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.map((row, i) =>
                            i === idx ? { ...row, unit: e.target.value } : row
                          ),
                        }))
                      }
                      className="col-span-2 px-1.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    >
                      {compatUnits.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <div className="col-span-2 flex items-center justify-end gap-0.5">
                      <span className="text-[10.5px] font-bold text-slate-600 tabular-nums">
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
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remove ingredient"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  const first = rawMaterials[0];
                  if (!first) return;
                  onChange((prev) => ({
                    ...prev,
                    ingredients: [
                      ...prev.ingredients,
                      {
                        material_id: first.id,
                        qty: 0,
                        unit: getCompatibleUnits(first.unit)[0],
                      },
                    ],
                  }));
                }}
                className="text-xs font-extrabold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer pt-0.5"
              >
                <Plus size={13} />
                <span>Add Ingredient</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Option 2: Ready Item Stock */}
      {draft.trackingMode === "ready_stock" && (
        <div className="p-3 rounded-2xl bg-blue-50/50 border border-blue-200/80 grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10.5px] font-bold text-slate-700 block mb-1">
              Stock ({unit || "Unit"})
            </label>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="e.g. 50"
              value={draft.readyStock}
              onChange={(e) => onChange((prev) => ({ ...prev, readyStock: e.target.value }))}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-black placeholder:text-slate-400 placeholder:font-semibold"
            />
          </div>
          <div>
            <label className="text-[10.5px] font-bold text-slate-700 block mb-1">
              Cost/{unit || "Unit"} ({currencySymbol})
            </label>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="e.g. 15"
              value={draft.readyCost}
              onChange={(e) => onChange((prev) => ({ ...prev, readyCost: e.target.value }))}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-black placeholder:text-slate-400 placeholder:font-semibold"
            />
          </div>
          <div>
            <label className="text-[10.5px] font-bold text-slate-700 block mb-1">
              Low Alert At
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={draft.readyLowLevel}
              onChange={(e) => onChange((prev) => ({ ...prev, readyLowLevel: e.target.value }))}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-black"
            />
          </div>
        </div>
      )}

      <ProfitPreviewCard
        currencySymbol={currencySymbol}
        unit={unit}
        unitCost={effectiveUnitCost}
        profit={previewProfit}
        margin={previewMargin}
      />
    </div>
  );
}

function ProfitPreviewCard({
  currencySymbol,
  unit,
  unitCost,
  profit,
  margin,
}: {
  currencySymbol: string;
  unit: string;
  unitCost: number;
  profit: number;
  margin: number;
}) {
  return (
    <div className="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 flex items-center justify-between gap-2">
      <div>
        <p className="text-[10px] font-extrabold text-emerald-800 uppercase tracking-wider">
          Per Item Net Profit (Cost {currencySymbol}{unitCost})
        </p>
        <p className="text-base font-black text-emerald-700 mt-0.5">
          {currencySymbol}
          {profit > 0 ? profit : 0}{" "}
          <span className="text-xs font-bold">/ {unit || "Unit"}</span>
        </p>
      </div>
      <div className="text-right shrink-0">
        <span className="text-[10px] font-extrabold text-emerald-800 uppercase tracking-wider block">
          Margin
        </span>
        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-emerald-200/60 text-emerald-900 border border-emerald-300">
          {margin}%
        </span>
      </div>
    </div>
  );
}
