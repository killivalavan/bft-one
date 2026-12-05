"use client";

import React, { useMemo, useState } from "react";
import { useTenant } from "@/lib/context/TenantContext";
import { useProfile } from "@/lib/hooks/useProfile";
import { useToast } from "@/components/ui/Toast";
import { useB2BWorkspace } from "@/lib/hooks/useB2BData";
import { useB2CWorkspace } from "@/lib/hooks/useB2CData";
import {
  useChannelInventory,
  useChannelInventoryActions,
} from "@/lib/hooks/useChannelInventory";
import {
  computeRecipeUnitCost,
  convertInventoryQty,
  getCompatibleUnits,
  resolveProductInventoryMetrics,
  roundCurrency,
  type ChannelMaterial,
  type InventoryChannel,
  type MaterialKind,
  type ProductLookupInput,
  type ProductTrackingMode,
  type RecipeIngredientLine,
} from "@/lib/services/channelInventoryEngine";
import { cn } from "@/lib/utils/cn";
import {
  AlertTriangle,
  Boxes,
  Check,
  ChefHat,
  Loader2,
  Package,
  Plus,
  Power,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

type InventoryTab = "products" | "materials" | "waste";

interface ProductDisplayItem extends ProductLookupInput {
  selling_price: number;
}

const MATERIAL_UNITS = ["kg", "g", "L", "ml", "pcs", "box", "pack", "roll", "bag"];
const WASTE_REASONS = ["Expired", "Damaged / Spilled", "Burnt / Prep Loss", "Sample / Tasting"];

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export default function SimpleChannelInventoryPage({
  channel,
}: {
  channel: InventoryChannel;
}) {
  const { business, isModuleEnabled, refreshBusiness } = useTenant();
  const { flags } = useProfile();
  const { toast } = useToast();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";
  const isAdmin = Boolean(flags?.isAdmin);

  const flagKey = channel === "b2b" ? "b2b_inventory_enabled" : "b2c_inventory_enabled";
  const { data: invData, isLoading } = useChannelInventory(bizId, channel);
  const actions = useChannelInventoryActions(bizId, channel);

  // Load products for the active channel only
  const b2bQuery = useB2BWorkspace(channel === "b2b" ? bizId : undefined);
  const b2cQuery = useB2CWorkspace(channel === "b2c" ? bizId : undefined);

  const products: ProductDisplayItem[] = useMemo(() => {
    const raw: Array<Record<string, unknown>> =
      channel === "b2b"
        ? ((b2bQuery.data?.products as Array<Record<string, unknown>>) || [])
        : ((b2cQuery.data?.products as unknown as Array<Record<string, unknown>>) || []);
    return raw
      .filter((p) => p && p.is_active !== false)
      .map((p) => ({
        id: String(p.id),
        name: String(p.name || "Item"),
        selling_price: Math.max(0, Number(p.selling_price ?? p.rate ?? p.price ?? 0) || 0),
        making_cost: Math.max(0, Number(p.making_cost ?? 0) || 0),
        unit: String(p.unit || "pcs"),
      }));
  }, [channel, b2bQuery.data?.products, b2cQuery.data?.products]);

  const enabled = Boolean(invData?.enabled ?? isModuleEnabled(flagKey));
  const materials = useMemo(() => invData?.materials || [], [invData?.materials]);
  const recipes = useMemo(() => invData?.recipes || [], [invData?.recipes]);
  const wasteLogs = useMemo(() => invData?.wasteLogs || [], [invData?.wasteLogs]);
  const materialsById = useMemo(
    () => new Map(materials.map((m) => [m.id, m])),
    [materials]
  );

  // Tabs & Filters
  const [activeTab, setActiveTab] = useState<InventoryTab>("products");
  const [searchQuery, setSearchQuery] = useState("");
  const [materialFilter, setMaterialFilter] = useState<"all" | "low">("all");

  // Inline Product Setup Editor State
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [draftMode, setDraftMode] = useState<ProductTrackingMode>("none");
  const [draftBatchYield, setDraftBatchYield] = useState<string>("1");
  const [draftIngredients, setDraftIngredients] = useState<RecipeIngredientLine[]>([]);
  const [draftReadyStock, setDraftReadyStock] = useState<string>("0");
  const [draftReadyCost, setDraftReadyCost] = useState<string>("0");
  const [draftReadyLow, setDraftReadyLow] = useState<string>("5");

  // Material Add/Edit Modal + Bill Calculator
  const [matModalOpen, setMatModalOpen] = useState(false);
  const [editingMat, setEditingMat] = useState<ChannelMaterial | null>(null);
  const [matName, setMatName] = useState("");
  const [matKind, setMatKind] = useState<MaterialKind>("ingredient");
  const [matUnit, setMatUnit] = useState("kg");
  const [matStock, setMatStock] = useState("0");
  const [matTotalBill, setMatTotalBill] = useState("");
  const [matUnitCost, setMatUnitCost] = useState("0");
  const [matLowLevel, setMatLowLevel] = useState("5");

  // Restock Modal
  const [restockTarget, setRestockTarget] = useState<ChannelMaterial | null>(null);
  const [restockQty, setRestockQty] = useState("");
  const [restockBill, setRestockBill] = useState("");

  // Wastage Quick Form
  const [wasteTargetType, setWasteTargetType] = useState<"material" | "product">("material");
  const [wasteTargetId, setWasteTargetId] = useState("");
  const [wasteQty, setWasteQty] = useState("1");
  const [wasteReason, setWasteReason] = useState(WASTE_REASONS[0]);
  const [wasteNotes, setWasteNotes] = useState("");

  // KPI Metrics
  const kpis = useMemo(() => {
    const stockValue = materials.reduce(
      (sum, m) => sum + Math.max(0, m.current_stock) * Math.max(0, m.cost_per_unit),
      0
    );
    const lowCount = materials.filter(
      (m) => m.current_stock <= 0 || m.current_stock <= m.low_stock_level
    ).length;
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const monthWasteLoss = wasteLogs
      .filter((w) => String(w.date || "").startsWith(monthPrefix))
      .reduce((sum, w) => sum + (Number(w.cost_loss) || 0), 0);

    return {
      stockValue: roundCurrency(stockValue),
      lowCount,
      monthWasteLoss: roundCurrency(monthWasteLoss),
    };
  }, [materials, wasteLogs]);

  // Handlers
  const handleToggleInventory = async () => {
    if (!isAdmin) {
      toast({
        title: "Admin Only",
        description: "Only the business owner or admin can turn Inventory ON or OFF.",
        variant: "error",
      });
      return;
    }
    try {
      const next = !enabled;
      await actions.toggleMode.mutateAsync(next);
      await refreshBusiness();
      toast({
        title: next
          ? `${channel.toUpperCase()} Inventory Turned ON`
          : `${channel.toUpperCase()} Inventory Turned OFF`,
        description: next
          ? "Recipes, stock counts & wastage now reflect in profit automatically."
          : "Reverted to your original manual costs & profit.",
        variant: "success",
      });
    } catch (err: unknown) {
      toast({ title: "Toggle failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  const openProductEditor = (prod: ProductDisplayItem, modeOverride?: ProductTrackingMode) => {
    const existingRecipe = recipes.find((r) => r.product_id === prod.id);
    const linkedReady = materials.find(
      (m) => m.kind === "ready_item" && m.linked_product_id === prod.id
    );
    const initialMode: ProductTrackingMode =
      modeOverride || existingRecipe?.tracking_mode || (linkedReady ? "ready_stock" : "none");

    setEditingProdId(prod.id);
    setDraftMode(initialMode);
    setDraftBatchYield(String(existingRecipe?.batch_yield || 1));
    setDraftIngredients(
      existingRecipe?.ingredients?.length
        ? existingRecipe.ingredients.map((i) => ({ ...i }))
        : materials.length > 0
          ? [{ material_id: materials[0].id, qty: 1, unit: getCompatibleUnits(materials[0].unit)[0] }]
          : []
    );
    setDraftReadyStock(String(linkedReady?.current_stock ?? 0));
    setDraftReadyCost(String(linkedReady?.cost_per_unit || prod.making_cost || 0));
    setDraftReadyLow(String(linkedReady?.low_stock_level ?? 5));
  };

  const handleSaveProductMode = async (
    prod: ProductDisplayItem,
    explicitMode?: ProductTrackingMode
  ) => {
    const mode = explicitMode || draftMode;
    try {
      await actions.saveProductSetup.mutateAsync({
        product_id: prod.id,
        product_name: prod.name,
        product_unit: prod.unit || "pcs",
        tracking_mode: mode,
        ...(mode === "recipe"
          ? {
              batch_yield: Math.max(1, Number(draftBatchYield) || 1),
              ingredients: draftIngredients.filter((ing) => ing.material_id && ing.qty > 0),
            }
          : {}),
        ...(mode === "ready_stock"
          ? {
              ready_stock: Math.max(0, Number(draftReadyStock) || 0),
              ready_cost: Math.max(0, Number(draftReadyCost) || 0),
              ready_low_level: Math.max(0, Number(draftReadyLow) || 5),
            }
          : {}),
      });
      toast({ title: `${prod.name} updated`, variant: "success" });
      if (mode === "none" || !explicitMode) {
        setEditingProdId(null);
      }
    } catch (err: unknown) {
      toast({ title: "Save failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  const openMaterialModal = (mat?: ChannelMaterial) => {
    if (mat) {
      setEditingMat(mat);
      setMatName(mat.name);
      setMatKind(mat.kind);
      setMatUnit(mat.unit);
      setMatStock(String(mat.current_stock));
      setMatTotalBill("");
      setMatUnitCost(String(mat.cost_per_unit));
      setMatLowLevel(String(mat.low_stock_level));
    } else {
      setEditingMat(null);
      setMatName("");
      setMatKind("ingredient");
      setMatUnit("kg");
      setMatStock("0");
      setMatTotalBill("");
      setMatUnitCost("0");
      setMatLowLevel("5");
    }
    setMatModalOpen(true);
  };

  const handleBillCalcChange = (billStr: string, stockStr = matStock) => {
    setMatTotalBill(billStr);
    const bill = Number(billStr);
    const qty = Number(stockStr);
    if (Number.isFinite(bill) && bill > 0 && Number.isFinite(qty) && qty > 0) {
      setMatUnitCost(String(roundCurrency(bill / qty)));
    }
  };

  const handleSaveMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matName.trim()) return;
    try {
      const res = await actions.saveMaterial.mutateAsync({
        id: editingMat?.id,
        name: matName.trim(),
        kind: matKind,
        unit: matUnit,
        current_stock: Math.max(0, Number(matStock) || 0),
        cost_per_unit: Math.max(0, Number(matUnitCost) || 0),
        low_stock_level: Math.max(0, Number(matLowLevel) || 0),
        linked_product_id: editingMat?.linked_product_id || null,
      });
      toast({ title: editingMat ? "Material updated" : "Material added", variant: "success" });
      setMatModalOpen(false);
      // If user is mid-recipe and had no ingredient row yet, attach the new material automatically
      if (!editingMat && editingProdId && res?.material?.id) {
        const newMat: ChannelMaterial = res.material;
        setDraftIngredients((prev) => [
          ...prev,
          { material_id: newMat.id, qty: 1, unit: getCompatibleUnits(newMat.unit)[0] },
        ]);
      }
    } catch (err: unknown) {
      toast({ title: "Save failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  const handleRestockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget) return;
    const qty = Number(restockQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast({ title: "Enter valid added quantity", variant: "error" });
      return;
    }
    try {
      await actions.restockMaterial.mutateAsync({
        material_id: restockTarget.id,
        added_qty: qty,
        total_bill: restockBill.trim() ? Number(restockBill) : undefined,
      });
      toast({ title: `Restocked ${restockTarget.name}`, variant: "success" });
      setRestockTarget(null);
      setRestockQty("");
      setRestockBill("");
    } catch (err: unknown) {
      toast({ title: "Restock failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  const handleLogWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(wasteQty);
    if (!wasteTargetId || !Number.isFinite(qty) || qty <= 0) {
      toast({ title: "Select item and positive quantity", variant: "error" });
      return;
    }
    try {
      await actions.logWaste.mutateAsync({
        target_type: wasteTargetType,
        target_id: wasteTargetId,
        quantity: qty,
        reason: wasteReason,
        notes: wasteNotes.trim(),
      });
      toast({ title: "Wastage logged & stock updated", variant: "success" });
      setWasteQty("1");
      setWasteNotes("");
    } catch (err: unknown) {
      toast({ title: "Failed to log wastage", description: getErrorMessage(err), variant: "error" });
    }
  };

  const previewWasteLoss = useMemo(() => {
    const qty = Math.max(0, Number(wasteQty) || 0);
    if (!wasteTargetId || qty <= 0) return 0;
    if (wasteTargetType === "material") {
      const m = materialsById.get(wasteTargetId);
      return m ? roundCurrency(qty * m.cost_per_unit) : 0;
    }
    const p = products.find((pr) => pr.id === wasteTargetId);
    if (!p) return 0;
    const metrics = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: p,
      materials,
      recipes,
    });
    return roundCurrency(qty * metrics.effectiveCost);
  }, [wasteTargetType, wasteTargetId, wasteQty, materialsById, products, materials, recipes]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return q ? products.filter((p) => p.name.toLowerCase().includes(q)) : products;
  }, [products, searchQuery]);

  const filteredMaterials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return materials.filter((m) => {
      if (materialFilter === "low" && m.current_stock > m.low_stock_level) return false;
      if (q && !m.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [materials, materialFilter, searchQuery]);

  const channelLabel = channel === "b2b" ? "B2B Supply" : "B2C Delivery";

  return (
    <div className="w-full max-w-6xl mx-auto space-y-5 pb-6">
      {/* Header + Master Toggle */}
      <div className="bg-white rounded-3xl border border-[#E2E8F0] p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center shrink-0">
              <Boxes size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-xl font-extrabold text-[#0F172A] tracking-tight">
                  {channelLabel} Inventory &amp; Recipes
                </h1>
                <span
                  className={cn(
                    "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border",
                    enabled
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-slate-100 text-slate-600 border-slate-200"
                  )}
                >
                  {enabled ? "Active" : "Optional (OFF)"}
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                {enabled
                  ? "Stock deducts automatically on sales/dispatches (clamped at 0) and live recipe/wastage costs reflect in Profit."
                  : "Currently OFF — your app uses manual product costs and profits just like before. Turn ON anytime."}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={actions.toggleMode.isPending || !isAdmin}
            onClick={handleToggleInventory}
            className={cn(
              "h-11 px-4 rounded-2xl text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0 shadow-xs active:scale-95 disabled:opacity-60",
              enabled
                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                : "bg-[#2563EB] hover:bg-blue-700 text-white"
            )}
          >
            {actions.toggleMode.isPending ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Power size={15} />
            )}
            <span>{enabled ? "Inventory ON (Tap to Turn OFF)" : "Turn Inventory ON"}</span>
          </button>
        </div>

        {/* 3 Compact Summary Cards */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-2xl bg-slate-50/80 border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block truncate">
              Stock Value
            </span>
            <span className="text-sm sm:text-lg font-black text-[#0F172A] tabular-nums">
              {sym}
              {kpis.stockValue.toLocaleString("en-IN")}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTab("materials");
              setMaterialFilter(kpis.lowCount > 0 ? "low" : "all");
            }}
            className={cn(
              "p-3 rounded-2xl border text-left transition-colors cursor-pointer",
              kpis.lowCount > 0
                ? "bg-amber-50/80 border-amber-200 hover:bg-amber-100/70"
                : "bg-slate-50/80 border-slate-200/80 hover:bg-slate-100/70"
            )}
          >
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block truncate">
              Low / Out Stock
            </span>
            <span
              className={cn(
                "text-sm sm:text-lg font-black tabular-nums",
                kpis.lowCount > 0 ? "text-amber-700" : "text-emerald-700"
              )}
            >
              {kpis.lowCount} {kpis.lowCount === 1 ? "item" : "items"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("waste")}
            className="p-3 rounded-2xl bg-rose-50/60 border border-rose-200/80 text-left hover:bg-rose-100/50 transition-colors cursor-pointer"
          >
            <span className="text-[10px] font-bold text-rose-700/80 uppercase tracking-wider block truncate">
              Month Spoilage
            </span>
            <span className="text-sm sm:text-lg font-black text-rose-700 tabular-nums">
              {sym}
              {kpis.monthWasteLoss.toLocaleString("en-IN")}
            </span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="grid grid-cols-3 sm:inline-flex gap-1 p-1 bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs">
          {[
            { id: "products" as const, label: "Products & Recipes", short: "Recipes", icon: ChefHat },
            { id: "materials" as const, label: "Raw Materials", short: "Materials", icon: Package },
            { id: "waste" as const, label: "Wastage", short: "Wastage", icon: AlertTriangle },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  "px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap",
                  active
                    ? "bg-[#2563EB] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                <Icon size={14} className="shrink-0" />
                <span className="sm:hidden">{t.short}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab !== "waste" && (
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              placeholder={
                activeTab === "products" ? "Search products..." : "Search raw materials..."
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-8 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}
      </div>

      {isLoading && (
        <div className="py-12 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
          <Loader2 size={16} className="animate-spin text-blue-600" />
          <span>Loading {channelLabel} inventory...</span>
        </div>
      )}

      {/* ================================================================ */}
      {/* TAB 1: PRODUCTS & RECIPES                                        */}
      {/* ================================================================ */}
      {!isLoading && activeTab === "products" && (
        <div className="space-y-3">
          {filteredProducts.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#E2E8F0] p-8 text-center text-xs font-semibold text-slate-500">
              No products found in {channelLabel}. Add products first in Products &amp; Rates.
            </div>
          ) : (
            filteredProducts.map((prod) => {
              const metrics = resolveProductInventoryMetrics({
                inventoryEnabled: true,
                product: prod,
                materials,
                recipes,
              });
              const isEditing = editingProdId === prod.id;
              const liveDraftRecipeCost =
                draftMode === "recipe"
                  ? computeRecipeUnitCost(
                      {
                        batch_yield: Math.max(1, Number(draftBatchYield) || 1),
                        ingredients: draftIngredients,
                      },
                      materialsById
                    )
                  : Number(draftReadyCost) || 0;
              const previewUnitProfit = roundCurrency(prod.selling_price - liveDraftRecipeCost);
              const previewMargin =
                prod.selling_price > 0
                  ? Math.round((previewUnitProfit / prod.selling_price) * 100)
                  : 0;

              return (
                <div
                  key={prod.id}
                  className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 sm:p-4 shadow-2xs space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-extrabold text-[#0F172A] truncate">
                          {prod.name}
                        </h3>
                        {metrics.trackingMode !== "none" && (
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[10px] font-black border",
                              metrics.stockStatus === "out"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : metrics.stockStatus === "low"
                                  ? "bg-amber-50 text-amber-700 border-amber-200"
                                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
                            )}
                          >
                            {metrics.trackingMode === "recipe" ? "Can make: " : "Stock: "}
                            {metrics.availableUnits ?? 0} {prod.unit}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>
                          Sell: <strong className="text-[#0F172A]">{sym}{prod.selling_price}</strong>/{prod.unit}
                        </span>
                        <span>·</span>
                        <span>
                          {metrics.source === "manual" ? "Manual Cost" : metrics.source === "recipe" ? "Recipe Cost" : "Stock Cost"}:{" "}
                          <strong className="text-blue-700">{sym}{metrics.effectiveCost}</strong>
                        </span>
                        <span>·</span>
                        <span className="text-emerald-700 font-bold">
                          Profit {sym}{roundCurrency(prod.selling_price - metrics.effectiveCost)}
                        </span>
                      </p>
                    </div>

                    {/* 3-Mode Pill */}
                    <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 shrink-0 self-start sm:self-center">
                      {(
                        [
                          { id: "none", label: "Manual" },
                          { id: "ready_stock", label: "Ready Stock" },
                          { id: "recipe", label: "Recipe" },
                        ] as const
                      ).map((m) => {
                        const activeMode = isEditing ? draftMode : metrics.trackingMode;
                        const active = activeMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              if (m.id === "none") {
                                handleSaveProductMode(prod, "none");
                              } else {
                                openProductEditor(prod, m.id);
                              }
                            }}
                            className={cn(
                              "px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer",
                              active
                                ? "bg-[#2563EB] text-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            )}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Inline Ready Stock Editor */}
                  {isEditing && draftMode === "ready_stock" && (
                    <div className="p-3 rounded-2xl bg-blue-50/50 border border-blue-200/80 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="text-[11px] font-bold text-slate-700 block mb-1">
                            Current Stock ({prod.unit})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={draftReadyStock}
                            onChange={(e) => setDraftReadyStock(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-700 block mb-1">
                            Cost per {prod.unit} ({sym})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={draftReadyCost}
                            onChange={(e) => setDraftReadyCost(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-700 block mb-1">
                            Low Alert At
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={draftReadyLow}
                            onChange={(e) => setDraftReadyLow(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingProdId(null)}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 bg-white border border-slate-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={actions.saveProductSetup.isPending}
                          onClick={() => handleSaveProductMode(prod)}
                          className="px-4 py-1.5 rounded-xl text-xs font-extrabold text-white bg-[#2563EB] hover:bg-blue-700 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Check size={13} />
                          <span>Save Stock</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Recipe Builder */}
                  {isEditing && draftMode === "recipe" && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                          <span>1 Batch makes</span>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            value={draftBatchYield}
                            onChange={(e) => setDraftBatchYield(e.target.value)}
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white text-center font-black"
                          />
                          <span>{prod.unit}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => openMaterialModal()}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Plus size={12} />
                          <span>New Material</span>
                        </button>
                      </div>

                      {materials.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          No materials yet — click <strong>New Material</strong> above to add flour, milk, sugar, cups, etc.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {draftIngredients.map((ing, idx) => {
                            const mat = materialsById.get(ing.material_id);
                            const compatUnits = mat ? getCompatibleUnits(mat.unit) : ["pcs"];
                            const lineCost = mat
                              ? roundCurrency(
                                  convertInventoryQty(ing.qty, ing.unit, mat.unit) *
                                    mat.cost_per_unit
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
                                    const nextUnit = nextMat
                                      ? getCompatibleUnits(nextMat.unit)[0]
                                      : "pcs";
                                    setDraftIngredients((prev) =>
                                      prev.map((row, i) =>
                                        i === idx
                                          ? { ...row, material_id: e.target.value, unit: nextUnit }
                                          : row
                                      )
                                    );
                                  }}
                                  className="col-span-5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                                >
                                  {materials.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.name} ({sym}{m.cost_per_unit}/{m.unit})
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
                                    setDraftIngredients((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, qty: val } : row
                                      )
                                    );
                                  }}
                                  className="col-span-3 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-center"
                                />
                                <select
                                  value={ing.unit}
                                  onChange={(e) =>
                                    setDraftIngredients((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, unit: e.target.value } : row
                                      )
                                    )
                                  }
                                  className="col-span-2 px-2 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                                >
                                  {compatUnits.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                                <div className="col-span-2 flex items-center justify-end gap-1">
                                  <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                                    {sym}{lineCost}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftIngredients((prev) =>
                                        prev.filter((_, i) => i !== idx)
                                      )
                                    }
                                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Remove ingredient"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() => {
                              const first = materials[0];
                              if (!first) return;
                              setDraftIngredients((prev) => [
                                ...prev,
                                {
                                  material_id: first.id,
                                  qty: 1,
                                  unit: getCompatibleUnits(first.unit)[0],
                                },
                              ]);
                            }}
                            className="text-xs font-extrabold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer pt-1"
                          >
                            <Plus size={13} />
                            <span>Add Ingredient</span>
                          </button>
                        </div>
                      )}

                      {/* Live Profit Preview Bar */}
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-emerald-900">
                          Recipe Cost: {sym}{liveDraftRecipeCost}/{prod.unit} · Sell: {sym}{prod.selling_price}
                        </span>
                        <span className="font-black text-emerald-700">
                          Profit: {sym}{previewUnitProfit} ({previewMargin}%)
                        </span>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingProdId(null)}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 bg-white border border-slate-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={actions.saveProductSetup.isPending}
                          onClick={() => handleSaveProductMode(prod)}
                          className="px-4 py-1.5 rounded-xl text-xs font-extrabold text-white bg-[#2563EB] hover:bg-blue-700 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Check size={13} />
                          <span>Save Recipe</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* TAB 2: RAW MATERIALS & STOCK                                     */}
      {/* ================================================================ */}
      {!isLoading && activeTab === "materials" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setMaterialFilter("all")}
                className={cn(
                  "px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer",
                  materialFilter === "all"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                All ({materials.length})
              </button>
              <button
                type="button"
                onClick={() => setMaterialFilter("low")}
                className={cn(
                  "px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer",
                  materialFilter === "low"
                    ? "bg-amber-600 text-white"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                Low / Out ({kpis.lowCount})
              </button>
            </div>

            <button
              type="button"
              onClick={() => openMaterialModal()}
              className="h-10 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus size={15} />
              <span>Add Material</span>
            </button>
          </div>

          {filteredMaterials.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#E2E8F0] p-8 text-center space-y-2">
              <p className="text-sm font-extrabold text-[#0F172A]">No materials yet</p>
              <p className="text-xs text-[#64748B]">
                Add raw ingredients, packaging boxes, or ready items to start tracking stock.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredMaterials.map((mat) => {
                const isOut = mat.current_stock <= 0;
                const isLow = !isOut && mat.current_stock <= mat.low_stock_level;
                return (
                  <div
                    key={mat.id}
                    className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-extrabold text-[#0F172A] truncate">
                          {mat.name}
                        </h3>
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-md text-[10px] font-black border",
                            isOut
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : isLow
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          )}
                        >
                          {isOut ? "Out: 0" : `${mat.current_stock} ${mat.unit}`}
                        </span>
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        {sym}{mat.cost_per_unit}/{mat.unit} · Alert below {mat.low_stock_level} {mat.unit}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setRestockTarget(mat);
                          setRestockQty("");
                          setRestockBill("");
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-extrabold cursor-pointer"
                      >
                        + Restock
                      </button>
                      <button
                        type="button"
                        onClick={() => openMaterialModal(mat)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => actions.deleteRecord.mutate({ kind: "material", id: mat.id })}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete material"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* TAB 3: WASTAGE / SPOILAGE                                        */}
      {/* ================================================================ */}
      {!isLoading && activeTab === "waste" && (
        <div className="space-y-4">
          <form
            onSubmit={handleLogWaste}
            className="bg-white rounded-3xl border border-[#E2E8F0] p-4 space-y-3 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Log Wastage / Spoilage</h2>
              {previewWasteLoss > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-black">
                  Loss: {sym}{previewWasteLoss}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <select
                value={wasteTargetType}
                onChange={(e) => {
                  setWasteTargetType(e.target.value === "product" ? "product" : "material");
                  setWasteTargetId("");
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
              >
                <option value="material">Raw Material / Ready Item</option>
                <option value="product">Finished Product</option>
              </select>

              <select
                value={wasteTargetId}
                onChange={(e) => setWasteTargetId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                required
              >
                <option value="">
                  {wasteTargetType === "material" ? "Pick material..." : "Pick product..."}
                </option>
                {(wasteTargetType === "material" ? materials : products).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>

              <input
                type="number"
                min="0.01"
                step="any"
                value={wasteQty}
                onChange={(e) => setWasteQty(e.target.value)}
                placeholder="Quantity"
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                required
              />

              <select
                value={wasteReason}
                onChange={(e) => setWasteReason(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
              >
                {WASTE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={wasteNotes}
                onChange={(e) => setWasteNotes(e.target.value)}
                placeholder="Optional note..."
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
              />
              <button
                type="submit"
                disabled={actions.logWaste.isPending}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer shrink-0"
              >
                {actions.logWaste.isPending ? "Saving..." : "Record Spoilage"}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-3xl border border-[#E2E8F0] divide-y divide-slate-100 overflow-hidden">
            {wasteLogs.length === 0 ? (
              <p className="p-6 text-center text-xs font-semibold text-slate-400">
                No spoilage recorded yet.
              </p>
            ) : (
              wasteLogs.map((w) => (
                <div
                  key={w.id}
                  className="p-3.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-extrabold text-[#0F172A] truncate">
                      {w.target_name} · {w.quantity} {w.unit}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      {w.date} · {w.reason}
                      {w.notes ? ` · ${w.notes}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-black text-rose-600">
                      -{sym}{Number(w.cost_loss || 0).toLocaleString("en-IN")}
                    </span>
                    <button
                      type="button"
                      onClick={() => actions.deleteRecord.mutate({ kind: "waste", id: w.id })}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Delete wastage entry"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* ADD / EDIT MATERIAL MODAL (WITH BILL CALCULATOR)                 */}
      {/* ================================================================ */}
      {matModalOpen && (
        <div
          onClick={() => setMatModalOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white p-5 border border-slate-200 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="font-extrabold text-base text-[#0F172A]">
                {editingMat ? "Edit Material" : "Add Raw Material / Packaging"}
              </h3>
              <button
                type="button"
                onClick={() => setMatModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveMaterial} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">
                  Material Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Maida Flour, Sugar, 250ml Cup"
                  value={matName}
                  onChange={(e) => setMatName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-bold text-[#0F172A] block mb-1">Type</label>
                  <select
                    value={matKind}
                    onChange={(e) => setMatKind(e.target.value as MaterialKind)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                  >
                    <option value="ingredient">Ingredient</option>
                    <option value="packaging">Packaging</option>
                    <option value="ready_item">Ready Item</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-[#0F172A] block mb-1">Unit</label>
                  <select
                    value={matUnit}
                    onChange={(e) => setMatUnit(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                  >
                    {MATERIAL_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-bold text-[#0F172A] block mb-1">
                    Current Stock ({matUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={matStock}
                    onChange={(e) => {
                      setMatStock(e.target.value);
                      if (matTotalBill) handleBillCalcChange(matTotalBill, e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#0F172A] block mb-1">
                    Low Stock Alert ({matUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={matLowLevel}
                    onChange={(e) => setMatLowLevel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
                  />
                </div>
              </div>

              {/* Quick Bill Calculator */}
              <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200/80 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-blue-800">
                  <Sparkles size={12} />
                  <span>Quick Bill Calculator (optional)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                      Total Bill Paid ({sym})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="e.g. 1125"
                      value={matTotalBill}
                      onChange={(e) => handleBillCalcChange(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                      Cost per {matUnit} ({sym})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={matUnitCost}
                      onChange={(e) => setMatUnitCost(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMatModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actions.saveMaterial.isPending}
                  className="flex-1 py-2.5 rounded-xl text-xs font-extrabold text-white bg-[#2563EB] hover:bg-blue-700 cursor-pointer"
                >
                  {actions.saveMaterial.isPending ? "Saving..." : "Save Material"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* RESTOCK MODAL                                                    */}
      {/* ================================================================ */}
      {restockTarget && (
        <div
          onClick={() => setRestockTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white p-5 border border-slate-200 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="font-extrabold text-sm text-[#0F172A]">
                Restock {restockTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            <form onSubmit={handleRestockSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">
                  Quantity Added ({restockTarget.unit}) *
                </label>
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  required
                  autoFocus
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">
                  Total Bill Paid ({sym}, optional)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder={`Keeps ${sym}${restockTarget.cost_per_unit}/${restockTarget.unit} if blank`}
                  value={restockBill}
                  onChange={(e) => setRestockBill(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>
              <button
                type="submit"
                disabled={actions.restockMaterial.isPending}
                className="w-full py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold cursor-pointer"
              >
                {actions.restockMaterial.isPending ? "Updating..." : "Add to Stock"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
