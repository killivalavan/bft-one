"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import {
  useB2CWorkspace,
  useSaveB2CProductMutation,
  useDeleteB2CProductMutation,
} from "@/lib/hooks/useB2CData";
import { useChannelInventory, useChannelInventoryActions } from "@/lib/hooks/useChannelInventory";
import {
  formatProductStockBadge,
  resolveProductInventoryMetrics,
  roundCurrency,
  type ChannelMaterial,
} from "@/lib/services/channelInventoryEngine";
import {
  InventorySubTabsBar,
  InventoryToggleButton,
  ProductInventoryPreviewModal,
  QuickRestockModal,
  RawMaterialsPanel,
  WastagePanel,
  type InventorySubTab,
} from "@/components/inventory/ChannelInventoryPanels";
import {
  ProductCostAndStockFields,
  buildInitialProductCostDraft,
  computeDraftUnitCost,
  type ProductCostAndStockDraft,
} from "@/components/inventory/ProductCostAndStockFields";
import {
  resolveB2CContainerLabel,
  type B2CProduct,
} from "@/lib/services/b2cEngine";
import { SmartImportTriggerButton } from "@/components/smart-import/SmartImportTriggerButton";
import { cn } from "@/lib/utils/cn";
import { Plus, RotateCcw, Edit3, Trash2, X, Loader2, Package, Eye } from "lucide-react";

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export default function B2CProductsPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";

  const { data: workspace } = useB2CWorkspace(bizId);
  const { data: invData } = useChannelInventory(bizId, "b2c");
  const invActions = useChannelInventoryActions(bizId, "b2c");
  const isInventoryOn = Boolean(
    invData?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2c_inventory_enabled") : false)
  );
  const invMaterials = invData?.materials || [];
  const invRecipes = invData?.recipes || [];
  const invWasteLogs = invData?.wasteLogs || [];

  const saveProduct = useSaveB2CProductMutation(bizId);
  const deleteProduct = useDeleteB2CProductMutation(bizId);

  const products = workspace?.products || [];
  const defaultContainerLabel = resolveB2CContainerLabel(products, workspace?.vendorPreset);

  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab");
  const filterParam = searchParams?.get("filter");
  const querySyncKey = `${tabParam || ""}|${filterParam || ""}`;
  const [lastQuerySyncKey, setLastQuerySyncKey] = useState(querySyncKey);
  const [activeInvTab, setActiveInvTab] = useState<InventorySubTab>(() =>
    tabParam === "materials" || tabParam === "waste" ? tabParam : "products"
  );
  const [rawFilterMode, setRawFilterMode] = useState<"all" | "low">(
    () => (filterParam === "low" ? "low" : "all")
  );

  if (querySyncKey !== lastQuerySyncKey) {
    setLastQuerySyncKey(querySyncKey);
    if (tabParam === "materials" || tabParam === "waste" || tabParam === "products") {
      setActiveInvTab(tabParam);
    }
    if (filterParam === "low" || filterParam === "all") {
      setRawFilterMode(filterParam);
    }
  }
  const [restockTarget, setRestockTarget] = useState<ChannelMaterial | null>(null);
  const [previewProduct, setPreviewProduct] = useState<B2CProduct | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingManualCost, setEditingManualCost] = useState<number>(0);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("Can");
  const [isReturnable, setIsReturnable] = useState(true);
  const [containerLabel, setContainerLabel] = useState("Can");
  const [costDraft, setCostDraft] = useState<ProductCostAndStockDraft>(() =>
    buildInitialProductCostDraft({ rawMaterials: [], defaultTrackingMode: "ready_stock" })
  );

  const openNew = () => {
    setEditingId(null);
    setEditingManualCost(0);
    setName("");
    setPrice("");
    setUnit(defaultContainerLabel);
    setIsReturnable(true);
    setContainerLabel(defaultContainerLabel);
    setCostDraft(
      buildInitialProductCostDraft({
        rawMaterials: invMaterials.filter((m) => m.kind !== "ready_item"),
        defaultTrackingMode: "ready_stock",
      })
    );
    setIsOpen(true);
  };

  const openEdit = (p: B2CProduct) => {
    setEditingId(p.id);
    setEditingManualCost(Number(p.making_cost) || 0);
    setName(p.name);
    setPrice(String(p.selling_price));
    setUnit(p.unit);
    setIsReturnable(Boolean(p.b2c_meta?.is_returnable_container));
    setContainerLabel(p.b2c_meta?.container_label || p.unit);
    setCostDraft(
      buildInitialProductCostDraft({
        manualCost: p.making_cost,
        existingRecipe: invRecipes.find((r) => r.product_id === p.id),
        linkedReadyMaterial: invMaterials.find(
          (m) => m.kind === "ready_item" && m.linked_product_id === p.id
        ),
        rawMaterials: invMaterials.filter((m) => m.kind !== "ready_item"),
        defaultTrackingMode: "ready_stock",
      })
    );
    setIsOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const validIngredients = costDraft.ingredients.filter(
      (ing) => ing.material_id && ing.qty > 0
    );
    if (isInventoryOn && costDraft.trackingMode === "recipe" && validIngredients.length === 0) {
      toast({
        title: "Add Recipe Ingredients",
        description: "Add at least 1 raw material to the recipe, or choose Ready Item Stock.",
        variant: "error",
      });
      return;
    }

    const computedCost = computeDraftUnitCost({
      inventoryEnabled: isInventoryOn,
      draft: costDraft,
      materials: invMaterials,
    });
    const fallbackCost = isInventoryOn
      ? editingId
        ? editingManualCost
        : computedCost
      : computedCost;
    const productId =
      editingId || `b2c-prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cleanName = name.trim();
    const cleanUnit = unit.trim() || "Unit";

    try {
      await saveProduct.mutateAsync({
        id: productId,
        name: cleanName,
        category: isReturnable ? "Returnable" : "Daily Items",
        selling_price: Math.max(0, Number(price) || 0),
        making_cost: fallbackCost,
        unit: cleanUnit,
        is_active: true,
        b2c_meta: {
          is_returnable_container: isReturnable,
          container_label: containerLabel.trim() || cleanUnit || "Can",
          default_deposit: 0,
        },
      });

      if (isInventoryOn) {
        await invActions.saveProductSetup.mutateAsync({
          product_id: productId,
          product_name: cleanName,
          product_unit: cleanUnit,
          tracking_mode: costDraft.trackingMode,
          ...(costDraft.trackingMode === "recipe"
            ? {
                batch_yield: Math.max(1, Number(costDraft.batchYield) || 1),
                ingredients: validIngredients,
                extra_charges: costDraft.extraCharges
                  .map((c) => ({ label: c.label.trim(), amount: Math.max(0, Number(c.amount) || 0) }))
                  .filter((c) => c.label.length > 0 && c.amount > 0),
              }
            : {
                ready_stock: Math.max(0, Number(costDraft.readyStock) || 0),
                ready_cost: Math.max(0, Number(costDraft.readyCost) || 0),
                ready_low_level: Math.max(0, Number(costDraft.readyLowLevel) || 5),
              }),
        });
      }

      toast({ title: editingId ? "Item Updated" : "Item Added", variant: "success" });
      setIsOpen(false);
    } catch (err: unknown) {
      toast({ title: "Save failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h1 className="text-lg font-black text-[#0F172A]">
            {isInventoryOn ? "Products & Inventory" : "Products & Rates"}
          </h1>
          <p className="text-xs text-[#64748B]">
            {isInventoryOn
              ? "Manage items, recipes, stock counts & wastage in one place."
              : "Set simple prices and choose which items need empty container tracking."}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <InventoryToggleButton
            bizId={bizId}
            channel="b2c"
            isInventoryOn={isInventoryOn}
          />
          <SmartImportTriggerButton
            segment="products"
            channel="b2c"
            label="Import"
            className="h-10 sm:h-11"
          />
          <button
            type="button"
            onClick={openNew}
            className="h-10 sm:h-11 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
          >
            <Plus size={16} />
            <span>Add Item</span>
          </button>
        </div>
      </div>

      {isInventoryOn && (
        <InventorySubTabsBar
          activeTab={activeInvTab}
          onSelectTab={setActiveInvTab}
          materials={invMaterials}
          wasteLogs={invWasteLogs}
          currencySymbol={sym}
          onJumpToLowStock={() => {
            setActiveInvTab("materials");
            setRawFilterMode("low");
          }}
        />
      )}

      {isInventoryOn && activeInvTab === "materials" && (
        <RawMaterialsPanel
          bizId={bizId}
          channel="b2c"
          materials={invMaterials}
          currencySymbol={sym}
          filterMode={rawFilterMode}
          onChangeFilterMode={setRawFilterMode}
          onOpenRestock={setRestockTarget}
        />
      )}

      {isInventoryOn && activeInvTab === "waste" && (
        <WastagePanel
          bizId={bizId}
          channel="b2c"
          materials={invMaterials}
          recipes={invRecipes}
          products={products}
          wasteLogs={invWasteLogs}
          currencySymbol={sym}
        />
      )}

      {(!isInventoryOn || activeInvTab === "products") && (
        <>
          {/* Empty State */}
          {products.length === 0 && (
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] mx-auto flex items-center justify-center">
                <Package size={22} />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-black text-[#0F172A]">No items added yet</h2>
                <p className="text-xs text-[#64748B] max-w-xs mx-auto">
                  Tap Add Item to add your products, prices, and empty container tracking.
                </p>
              </div>
              <button
                type="button"
                onClick={openNew}
                className="h-11 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus size={16} />
                <span>Add Item</span>
              </button>
            </div>
          )}

          {/* Item Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {products.map((p) => {
              const metrics = isInventoryOn
                ? resolveProductInventoryMetrics({
                    inventoryEnabled: true,
                    product: p,
                    materials: invMaterials,
                    recipes: invRecipes,
                  })
                : null;
              const liveCost =
                metrics && metrics.source !== "manual"
                  ? metrics.effectiveCost
                  : p.making_cost || 0;
              const unitProfit = roundCurrency(p.selling_price - liveCost);
              const linkedReady = metrics?.linkedMaterialId
                ? invMaterials.find((m) => m.id === metrics.linkedMaterialId)
                : undefined;

              return (
                <div
                  key={p.id}
                  className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 flex items-center justify-between gap-3 shadow-2xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-sm font-black text-[#0F172A] truncate">{p.name}</h3>
                      {p.b2c_meta?.is_returnable_container && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#2563EB] border border-blue-200 text-[10px] font-extrabold inline-flex items-center gap-1">
                          <RotateCcw size={10} />
                          Tracks Empty {p.b2c_meta.container_label}
                        </span>
                      )}
                      {metrics && metrics.trackingMode !== "none" && (
                        <button
                          type="button"
                          onClick={() => setPreviewProduct(p)}
                          title={
                            metrics.trackingMode === "recipe"
                              ? "Tap to inspect ingredients, max exclusive output & shared materials"
                              : "Tap to inspect ready stock"
                          }
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[10px] font-extrabold border cursor-pointer transition-opacity hover:opacity-85",
                            metrics.stockStatus === "out"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : metrics.stockStatus === "low"
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          )}
                        >
                          {formatProductStockBadge(metrics)}
                        </button>
                      )}
                    </div>

                    <div className="text-xs text-[#64748B] mt-1 flex items-center gap-1.5 flex-wrap">
                      <span className="font-black text-[#2563EB] text-sm">
                        {sym}
                        {p.selling_price}
                      </span>
                      <span>/{p.unit}</span>
                      {liveCost > 0 && (
                        <>
                          <span>· Cost {sym}{liveCost}</span>
                          <span className="text-emerald-700 font-bold">
                            · Profit {sym}{unitProfit}
                          </span>
                        </>
                      )}
                      {isInventoryOn && metrics?.trackingMode === "none" && (
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold hover:bg-amber-100 cursor-pointer"
                        >
                          Set Recipe / Stock
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isInventoryOn && (
                      <button
                        type="button"
                        onClick={() => setPreviewProduct(p)}
                        className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 flex items-center justify-center cursor-pointer"
                        aria-label={`Preview ${p.name}`}
                        title="Preview Ingredients & Cost"
                      >
                        <Eye size={15} />
                      </button>
                    )}
                    {linkedReady && (
                      <button
                        type="button"
                        onClick={() => setRestockTarget(linkedReady)}
                        className="px-2.5 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-extrabold cursor-pointer"
                      >
                        + Restock
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
                      aria-label={`Edit ${p.name}`}
                    >
                      <Edit3 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Delete ${p.name}?`)) return;
                        try {
                          await deleteProduct.mutateAsync(p.id);
                          toast({ title: "Item Deleted", variant: "info" });
                        } catch (err: unknown) {
                          toast({
                            title: "Delete failed",
                            description: getErrorMessage(err),
                            variant: "error",
                          });
                        }
                      }}
                      className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center cursor-pointer"
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Add / Edit Item Sheet */}
      {isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-[#0F172A]">
                {editingId ? "Edit Item" : "Add New Item"}
              </h2>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close item modal"
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <label htmlFor="b2c-prod-name" className="text-xs font-bold text-slate-700 block mb-1">
                Item Name *
              </label>
              <input
                id="b2c-prod-name"
                name="productName"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., 20L Water Can or Veg Lunch Tiffin"
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="b2c-prod-price" className="text-xs font-bold text-slate-700 block mb-1">
                  Price ({sym}) *
                </label>
                <input
                  id="b2c-prod-price"
                  name="sellingPrice"
                  type="number"
                  required
                  min={0}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="40"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-black focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="b2c-prod-unit" className="text-xs font-bold text-slate-700 block mb-1">
                  Unit
                </label>
                <input
                  id="b2c-prod-unit"
                  name="unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="Can / Box"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <ProductCostAndStockFields
              bizId={bizId}
              channel="b2c"
              inventoryEnabled={isInventoryOn}
              sellingPrice={Number(price) || 0}
              unit={unit.trim() || "Unit"}
              currencySymbol={sym}
              materials={invMaterials}
              draft={costDraft}
              onChange={setCostDraft}
            />

            <label
              htmlFor="b2c-prod-returnable"
              className="flex items-start gap-3 p-3 rounded-2xl border border-blue-200 bg-blue-50/50 cursor-pointer"
            >
              <input
                id="b2c-prod-returnable"
                name="isReturnable"
                type="checkbox"
                checked={isReturnable}
                onChange={(e) => setIsReturnable(e.target.checked)}
                className="w-5 h-5 mt-0.5 rounded text-[#2563EB]"
              />
              <div>
                <div className="text-xs font-black text-[#1E3A8A]">
                  Track Empty Container Return?
                </div>
                <p className="text-[11px] text-[#2563EB]">
                  Turn ON for 20L Water Cans, Steel Tiffin Boxes, or Milk Bottles.
                </p>
              </div>
            </label>

            {isReturnable && (
              <div>
                <label
                  htmlFor="b2c-prod-container-label"
                  className="text-xs font-bold text-slate-700 block mb-1"
                >
                  Container Name (Can / Tiffin / Bottle)
                </label>
                <input
                  id="b2c-prod-container-label"
                  name="containerLabel"
                  value={containerLabel}
                  onChange={(e) => setContainerLabel(e.target.value)}
                  placeholder="Can"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={saveProduct.isPending || invActions.saveProductSetup.isPending}
              className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {saveProduct.isPending || invActions.saveProductSetup.isPending ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <span>Save Item</span>
              )}
            </button>
          </form>
        </div>
      )}

      <QuickRestockModal
        bizId={bizId}
        channel="b2c"
        target={restockTarget}
        currencySymbol={sym}
        onClose={() => setRestockTarget(null)}
      />

      <ProductInventoryPreviewModal
        product={
          previewProduct
            ? {
                id: previewProduct.id,
                name: previewProduct.name,
                selling_price: previewProduct.selling_price,
                making_cost: previewProduct.making_cost,
                unit: previewProduct.unit || "Unit",
              }
            : null
        }
        materials={invMaterials}
        recipes={invRecipes}
        allProducts={products.map((item) => ({ id: item.id, name: item.name }))}
        currencySymbol={sym}
        onClose={() => setPreviewProduct(null)}
        onEdit={() => previewProduct && openEdit(previewProduct)}
        onRestock={(mat) => setRestockTarget(mat)}
      />
    </div>
  );
}
