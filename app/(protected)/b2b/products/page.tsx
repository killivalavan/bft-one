"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import { SmartImportTriggerButton } from "@/components/smart-import/SmartImportTriggerButton";
import { UpgradePlanModal } from "@/components/subscription/UpgradePlanModal";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/utils/cn";
import {
  Plus, Trash2, Edit3, TrendingUp, Sparkles,
  ArrowRight, Search, Check, RefreshCw, DollarSign, Package, Eye, X
} from "lucide-react";
import { useB2BProducts, useSaveProductMutation, useDeleteProductMutation } from "@/lib/hooks/useB2BData";
import { useChannelInventory, useChannelInventoryActions } from "@/lib/hooks/useChannelInventory";
import {
  formatProductStockBadge,
  resolveProductInventoryMetrics,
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
  type BakerProduct,
  capitalizeWords,
  normalizeBakerProduct,
  INITIAL_BAKER_PRODUCTS,
} from "@/lib/utils/bakerUtils";

const B2B_UNIT_OPTIONS = [
  { value: "Pcs", label: "Pcs (Pieces)" },
  { value: "L", label: "L (Liters)" },
  { value: "ml", label: "ml (Milliliters)" },
  { value: "Kg", label: "Kg (Kilograms)" },
  { value: "g", label: "g (Grams)" },
  { value: "Box", label: "Box" },
  { value: "Pack", label: "Pack" },
  { value: "Cup", label: "Cup" },
  { value: "Slice", label: "Slice" },
  { value: "Tray", label: "Tray" },
  { value: "Bottle", label: "Bottle" },
  { value: "Can", label: "Can" },
  { value: "Dozen", label: "Dozen" },
] as const;

const B2B_PRESET_UNIT_VALUES = new Set<string>(B2B_UNIT_OPTIONS.map((o) => o.value));
const B2B_PRESET_UNIT_BY_LOWER = new Map<string, string>(
  B2B_UNIT_OPTIONS.map((o) => [o.value.toLowerCase(), o.value])
);

export default function BakerProductsPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";
  const { data: invData } = useChannelInventory(bizId, "b2b");
  const invActions = useChannelInventoryActions(bizId, "b2b");
  const isInventoryOn = Boolean(
    invData?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2b_inventory_enabled") : false)
  );
  const invMaterials = invData?.materials || [];
  const invRecipes = invData?.recipes || [];
  const invWasteLogs = invData?.wasteLogs || [];

  const [products, setProducts] = useState<BakerProduct[]>([]);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const activeProductsCount = products.filter((p) => p.is_active !== false).length;
  const isFreeProductLimitReached =
    (business?.plan_type || "").toLowerCase() === "free" && activeProductsCount >= 5;
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab");
  const filterParam = searchParams?.get("filter");
  const querySyncKey = `${tabParam || ""}|${filterParam || ""}`;
  const [lastQuerySyncKey, setLastQuerySyncKey] = useState(querySyncKey);
  const [searchQuery, setSearchQuery] = useState("");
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
  const [previewProduct, setPreviewProduct] = useState<BakerProduct | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<BakerProduct | null>(null);

  // Lock background page scroll & close on Escape while product modal is open
  useEffect(() => {
    if (!isModalOpen) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isModalOpen]);

  // Form State
  const [name, setName] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [unit, setUnit] = useState("Pcs");
  const [isCustomUnit, setIsCustomUnit] = useState(false);
  const [costDraft, setCostDraft] = useState<ProductCostAndStockDraft>(() =>
    buildInitialProductCostDraft({ rawMaterials: [] })
  );

  // Authoritative cloud products via TanStack Query
  const { data: cloudProducts } = useB2BProducts(bizId);
  const saveProductMutation = useSaveProductMutation(bizId);
  const deleteProductMutation = useDeleteProductMutation(bizId);

  // Load from local storage cache initially
  useEffect(() => {
    try {
      const stored = localStorage.getItem(`bftone_baker_products_${bizId}`);
      if (stored !== null) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setProducts(parsed.map(normalizeBakerProduct));
          return;
        }
      }
      setProducts([]);
    } catch {
      setProducts([]);
    }
  }, [bizId]);

  // Synchronize cloud products from TanStack Query
  useEffect(() => {
    if (Array.isArray(cloudProducts)) {
      const normalized = cloudProducts.map(normalizeBakerProduct);
      setProducts(normalized);
      try {
        localStorage.setItem(`bftone_baker_products_${bizId}`, JSON.stringify(normalized));
      } catch {}
    }
  }, [cloudProducts, bizId]);

  const persistLocalProducts = (updated: BakerProduct[]) => {
    const normalizedList = updated.map(normalizeBakerProduct);
    setProducts(normalizedList);
    try {
      localStorage.setItem(`bftone_baker_products_${bizId}`, JSON.stringify(normalizedList));
    } catch {}
  };

  const syncProductToCloud = async (targetProduct: BakerProduct) => {
    const toSync = normalizeBakerProduct(targetProduct);
    return saveProductMutation.mutateAsync({
      id: toSync.id,
      name: toSync.name,
      selling_price: toSync.selling_price,
      rate: toSync.selling_price,
      making_cost: toSync.making_cost,
      unit_profit: toSync.unit_profit,
      profit_margin_pct: toSync.profit_margin_pct,
      unit: toSync.unit,
      is_active: toSync.is_active,
      category: toSync.category,
    });
  };

  const handleOpenAddModal = () => {
    if (isFreeProductLimitReached) {
      setUpgradeReason(null);
      setShowUpgradeModal(true);
      return;
    }
    setEditingProduct(null);
    setName("");
    setSellingPrice("");
    setUnit("Pcs");
    setIsCustomUnit(false);
    setCostDraft(
      buildInitialProductCostDraft({
        rawMaterials: invMaterials.filter((m) => m.kind !== "ready_item"),
        defaultTrackingMode: "recipe",
      })
    );
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (p: BakerProduct) => {
    setEditingProduct(p);
    setName(p.name);
    setSellingPrice(String(p.selling_price));
    const rawUnit = (p.unit || "").trim();
    const matchedPresetUnit = B2B_PRESET_UNIT_BY_LOWER.get(rawUnit.toLowerCase());
    setUnit(matchedPresetUnit || rawUnit || "Pcs");
    setIsCustomUnit(Boolean(rawUnit) && !matchedPresetUnit);
    setCostDraft(
      buildInitialProductCostDraft({
        manualCost: p.making_cost,
        existingRecipe: invRecipes.find((r) => r.product_id === p.id),
        linkedReadyMaterial: invMaterials.find(
          (m) => m.kind === "ready_item" && m.linked_product_id === p.id
        ),
        rawMaterials: invMaterials.filter((m) => m.kind !== "ready_item"),
        defaultTrackingMode: "recipe",
      })
    );
    setIsModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const sPrice = parseFloat(sellingPrice);
    const validIngredients = costDraft.ingredients.filter(
      (ing) => ing.material_id && ing.qty > 0
    );

    if (!name.trim() || isNaN(sPrice) || sPrice <= 0) {
      toast({
        title: "Validation Error",
        description: "Please enter product name and valid selling price.",
        variant: "error",
      });
      return null;
    }

    if (isInventoryOn && costDraft.trackingMode === "recipe" && validIngredients.length === 0) {
      toast({
        title: "Add Recipe Ingredients",
        description: "Add at least 1 raw material to the recipe, or choose Ready Item Stock.",
        variant: "error",
      });
      return null;
    }

    const computedCost = computeDraftUnitCost({
      inventoryEnabled: isInventoryOn,
      draft: costDraft,
      materials: invMaterials,
    });
    const mCost =
      isInventoryOn && computedCost <= 0 && editingProduct && editingProduct.making_cost > 0
        ? editingProduct.making_cost
        : computedCost;
    const uProfit = sPrice - mCost;
    const marginPct = sPrice > 0 ? parseFloat(((uProfit / sPrice) * 100).toFixed(1)) : 0;
    const cleanName = capitalizeWords(name);
    const cleanUnit = unit.trim() || "Pcs";
    const normalizedNameKey = cleanName.trim().replace(/\s+/g, " ").toLowerCase();
    const duplicateProduct = products.find(
      (p) =>
        p.id !== editingProduct?.id &&
        String(p.name || "").trim().replace(/\s+/g, " ").toLowerCase() === normalizedNameKey
    );
    if (duplicateProduct) {
      toast({
        title: "Duplicate Product",
        description: `"${duplicateProduct.name}" already exists in your catalog. Edit the existing product instead.`,
        variant: "error",
      });
      return;
    }

    const targetId = editingProduct?.id || `bp-${Date.now()}`;

    let canonicalProductId = targetId;

    try {
      if (editingProduct) {
        const editedProd: BakerProduct = {
          ...editingProduct,
          name: cleanName,
          selling_price: sPrice,
          making_cost: mCost,
          unit_profit: uProfit,
          profit_margin_pct: marginPct,
          unit: cleanUnit,
        };
        const savedRes = await syncProductToCloud(editedProd);
        canonicalProductId = String(savedRes?.product?.id || editedProd.id);
        const updated = products.map((p) =>
          p.id === editingProduct.id ? { ...editedProd, id: canonicalProductId } : p
        );
        persistLocalProducts(updated);
      } else {
        const newProd: BakerProduct = {
          id: targetId,
          name: cleanName,
          selling_price: sPrice,
          making_cost: mCost,
          unit_profit: uProfit,
          profit_margin_pct: marginPct,
          unit: cleanUnit,
          is_active: true,
        };
        const savedRes = await syncProductToCloud(newProd);
        canonicalProductId = String(savedRes?.product?.id || targetId);
        const updated = [{ ...newProd, id: canonicalProductId }, ...products];
        persistLocalProducts(updated);
      }

      if (isInventoryOn) {
        await invActions.saveProductSetup.mutateAsync({
          product_id: canonicalProductId,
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

      const displayProfit = sPrice - computedCost;
      toast({
        title: editingProduct ? "Product Updated! 📦" : "Product Created! 📦",
        description: `${cleanName} saved with ${sym}${Math.round(displayProfit)} unit profit.`,
      });
      setIsModalOpen(false);
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (msg.toLowerCase().includes("product limit")) {
        setIsModalOpen(false);
        setUpgradeReason(msg);
        setShowUpgradeModal(true);
        return;
      }
      toast({
        title: "Cannot Save Product",
        description: msg || "Product limit reached or server rejected the request.",
        variant: "error",
      });
    }
  };

  const handleDeleteProduct = async (id: string, prodName: string) => {
    const ok = await confirm({
      title: "Remove Product",
      description: `Are you sure you want to remove "${prodName}" from the catalog?`,
      confirmLabel: "Remove Product",
      variant: "danger",
    });
    if (!ok) return;
    const updated = products.filter((p) => p.id !== id);
    persistLocalProducts(updated);
    try {
      const wasInCloud = Array.isArray(cloudProducts) && cloudProducts.some((p: any) => p.id === id);
      if (!wasInCloud && Array.isArray(cloudProducts) && cloudProducts.length === 0 && updated.length > 0) {
        // Persist remaining initial demo products to cloud so they don't disappear on refetch
        for (const item of updated) {
          await syncProductToCloud(item);
        }
      } else {
        await deleteProductMutation.mutateAsync(id);
      }
      if (isInventoryOn) {
        const linkedReady = invMaterials.find(
          (m) => m.kind === "ready_item" && m.linked_product_id === id && m.is_active !== false
        );
        if (linkedReady) {
          invActions.deleteRecord
            .mutateAsync({ kind: "material", id: linkedReady.id })
            .catch(() => {});
        }
      }
      toast({ title: "Product Removed", description: `${prodName} deleted from catalog.` });
    } catch (e: any) {
      toast({
        title: "Cloud Delete Failed",
        description: e?.message || "Could not remove product from server.",
        variant: "error",
      });
    }
  };

  const handleToggleActive = async (id: string) => {
    const target = products.find((p) => p.id === id);
    if (!target) return;
    const toggledProd: BakerProduct = { ...target, is_active: !target.is_active };
    try {
      await syncProductToCloud(toggledProd);
      const updated = products.map((p) => (p.id === id ? toggledProd : p));
      persistLocalProducts(updated);
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (msg.toLowerCase().includes("product limit")) {
        setUpgradeReason(msg);
        setShowUpgradeModal(true);
        return;
      }
      toast({
        title: "Cannot Update Product Status",
        description: msg || "Active product limit reached for your plan.",
        variant: "error",
      });
    }
  };

  // Metrics
  const getLiveProductMetrics = (p: BakerProduct) => {
    const sPrice = Number(p.selling_price ?? p.rate ?? 0) || 0;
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
        : (p.making_cost ?? 0);
    const liveProfit = Math.round((sPrice - liveCost) * 100) / 100;
    const liveMargin =
      sPrice > 0 ? Math.round((liveProfit / sPrice) * 1000) / 10 : 0;
    const linkedReady = metrics?.linkedMaterialId
      ? invMaterials.find((m) => m.id === metrics.linkedMaterialId)
      : undefined;
    return { sPrice, metrics, liveCost, liveProfit, liveMargin, linkedReady };
  };

  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const avgMargin =
    products.length > 0
      ? (
          products.reduce((acc, p) => acc + getLiveProductMetrics(p).liveMargin, 0) /
          products.length
        ).toFixed(1)
      : "0";

  const highestProfitEntry =
    products.length > 0
      ? products
          .map((p) => ({ product: p, liveProfit: getLiveProductMetrics(p).liveProfit }))
          .sort((a, b) => b.liveProfit - a.liveProfit)[0]
      : null;

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-6">
      {/* Top Header Card - docks cleanly below AppShell mobile header on mobile */}
      <div className="sticky top-14 md:top-0 z-20 w-full px-1 sm:px-2 md:px-0 bg-[#F8FAFC] pt-1.5 sm:pt-2 md:pt-3 pb-2.5 sm:pb-3 transition-all">
        <div className="w-full px-3.5 sm:px-5 py-3 sm:py-3.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 bg-white rounded-3xl border border-[#E2E8F0] shadow-xs">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center font-bold text-lg sm:text-xl shadow-2xs shrink-0">
              <Package size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-xl font-extrabold text-[#0F172A] tracking-tight leading-snug">
                  {isInventoryOn ? "Products & Inventory" : "Product Catalog & Costing"}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 shrink-0 whitespace-nowrap">
                  {products.length} Items
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#64748B] hidden sm:block mt-0.5">
                {isInventoryOn
                  ? "Manage products, recipes, raw material stock & wastage in one place"
                  : "Manage unit selling prices, production costs, and per-item profit margins"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap xl:shrink-0">
            <InventoryToggleButton
              bizId={bizId}
              channel="b2b"
              isInventoryOn={isInventoryOn}
            />
            <Link
              href="/b2b/dispatch"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition-all flex items-center gap-1 sm:gap-1.5 shadow-2xs whitespace-nowrap shrink-0"
            >
              <span>Go to Sales Entry</span>
              <ArrowRight size={13} className="shrink-0" />
            </Link>
            <SmartImportTriggerButton
              segment="products"
              channel="b2b"
              label="Import"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[10px] sm:text-xs"
            />
            <button
              onClick={handleOpenAddModal}
              className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-extrabold bg-[#2563EB] hover:bg-blue-700 text-white transition-all shadow-xs flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus size={14} className="shrink-0" />
              <span>Add Product</span>
            </button>
          </div>
        </div>
      </div>

      <div className="w-full px-1 sm:px-2 md:px-0 pt-1 pb-6 space-y-5 sm:space-y-6">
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
            channel="b2b"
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
            channel="b2b"
            materials={invMaterials}
            recipes={invRecipes}
            products={products}
            wasteLogs={invWasteLogs}
            currencySymbol={sym}
          />
        )}

        {(!isInventoryOn || activeInvTab === "products") && (
          <>
        {/* Metric Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Active Catalog</p>
              <h3 className="text-2xl font-black text-[#0F172A] mt-0.5">{products.filter((p) => p.is_active).length} Products</h3>
              <p className="text-xs text-emerald-600 font-semibold mt-1">Available for café delivery</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <Package size={20} />
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Average Profit Margin</p>
              <h3 className="text-2xl font-black text-emerald-600 mt-0.5">{avgMargin}%</h3>
              <p className="text-xs text-[#64748B] font-semibold mt-1">Across all baked items</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <TrendingUp size={20} />
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Top Earner Per Unit</p>
              <h3 className="text-base font-black text-[#0F172A] mt-0.5 truncate max-w-[170px]" title={highestProfitEntry?.product.name}>
                {highestProfitEntry?.product.name || "None"}
              </h3>
              <p className="text-xs text-emerald-600 font-bold mt-1">
                +₹{highestProfitEntry?.liveProfit || 0} profit / {highestProfitEntry?.product.unit || "unit"}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
              <Sparkles size={20} />
            </div>
          </div>
        </div>

        {/* Search & Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-3xl border border-[#E2E8F0] shadow-xs">
          <div className="relative flex-1 max-w-md">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search products by name or code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 rounded-xl text-xs bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
            />
          </div>

          <span className="text-xs text-[#64748B] font-semibold">
            Showing <strong className="text-[#0F172A]">{filteredProducts.length}</strong> items
          </span>
        </div>

        {/* MOBILE VIEW: Vertical Card Feed (Zero horizontal scrolling; scroll vertically to view all details) */}
        <div className="lg:hidden space-y-3">
          {filteredProducts.map((p) => {
            const capName = capitalizeWords(p.name);
            const { sPrice, metrics, liveCost, liveProfit, liveMargin, linkedReady } =
              getLiveProductMetrics(p);

            return (
              <div
                key={p.id}
                className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs space-y-3 transition-all"
              >
                {/* Header: Icon, Name, Unit, and Actions */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200/80 flex items-center justify-center text-blue-700 shrink-0">
                      <Package size={16} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-extrabold text-sm text-[#0F172A] leading-snug truncate" title={capName}>
                        {capName}
                      </h4>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span className="text-[11px] font-bold text-[#64748B]">Per {p.unit}</span>
                        <span className="text-slate-300">•</span>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(p.id)}
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer",
                            p.is_active
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-100 text-slate-500 border-slate-200"
                          )}
                        >
                          {p.is_active ? "Active" : "Inactive"}
                        </button>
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
                              "px-2 py-0.5 rounded-full border text-[10px] font-extrabold cursor-pointer transition-opacity hover:opacity-85",
                              metrics.stockStatus === "out"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : metrics.stockStatus === "low"
                                  ? "bg-amber-50 text-amber-700 border-amber-200"
                                  : "bg-blue-50 text-blue-700 border-blue-200"
                            )}
                          >
                            {formatProductStockBadge(metrics)}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    {isInventoryOn && (
                      <button
                        type="button"
                        onClick={() => setPreviewProduct(p)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 border border-slate-200/60 transition-all cursor-pointer"
                        title="Preview Ingredients & Cost"
                      >
                        <Eye size={14} />
                      </button>
                    )}
                    {linkedReady && (
                      <button
                        type="button"
                        onClick={() => setRestockTarget(linkedReady)}
                        className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-extrabold cursor-pointer"
                      >
                        + Restock
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(p)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 border border-slate-200/60 transition-all cursor-pointer"
                      title="Edit Product"
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProduct(p.id, p.name)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200/60 transition-all cursor-pointer"
                      title="Delete Product"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* 4-Stat Financial Grid (All metrics visible vertically) */}
                <div className="grid grid-cols-4 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/60 text-center">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Selling</span>
                    <span className="text-xs font-black text-[#0F172A] mt-0.5 block truncate">₹{sPrice}</span>
                  </div>
                  <div className="min-w-0 border-l border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Cost</span>
                    <span className="text-xs font-semibold text-slate-600 mt-0.5 block truncate">₹{liveCost}</span>
                  </div>
                  <div className="min-w-0 border-l border-slate-200">
                    <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block truncate">Profit</span>
                    <span className="text-xs font-black text-emerald-600 mt-0.5 block truncate">+₹{liveProfit}</span>
                  </div>
                  <div className="min-w-0 border-l border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Margin</span>
                    <span className="text-xs font-black text-emerald-700 mt-0.5 block truncate">{liveMargin}%</span>
                  </div>
                </div>
              </div>
            );
          })}

          {filteredProducts.length === 0 && (
            <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center text-[#64748B]">
              <p className="font-bold text-sm">No catalog products found.</p>
              <p className="text-xs text-slate-400 mt-1">Tap &ldquo;Add Product&rdquo; to add your products.</p>
            </div>
          )}
        </div>

        {/* DESKTOP VIEW: Responsive Table (Visible on lg and larger) */}
        <div className="hidden lg:block bg-white rounded-3xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="w-full">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                  <th className="py-3 px-2.5 xl:px-4">Product Name</th>
                  <th className="py-3 px-2 xl:px-3 text-center">Unit</th>
                  <th className="py-3 px-2 xl:px-3">Selling (₹)</th>
                  <th className="py-3 px-2 xl:px-3">Cost (₹)</th>
                  {isInventoryOn && (
                    <th className="py-3 px-2 xl:px-3">Stock / Recipe</th>
                  )}
                  <th className="py-3 px-2 xl:px-3">Profit / Unit</th>
                  <th className="py-3 px-2 xl:px-3">Margin %</th>
                  <th className="py-3 px-2 xl:px-3 text-center">Status</th>
                  <th className="py-3 px-2.5 xl:px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-[11.5px] xl:text-xs font-semibold text-[#0F172A]">
                {filteredProducts.map((p) => {
                  const { sPrice, metrics, liveCost, liveProfit, liveMargin, linkedReady } =
                    getLiveProductMetrics(p);
                  return (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-2.5 xl:px-4 max-w-[150px] xl:max-w-[210px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-blue-50 border border-blue-200/80 flex items-center justify-center text-blue-700 font-bold shrink-0">
                          <Package size={14} />
                        </div>
                        <p className="font-extrabold text-xs xl:text-sm text-[#0F172A] leading-snug break-words whitespace-normal">
                          {capitalizeWords(p.name)}
                        </p>
                      </div>
                    </td>
                    <td className="py-3 px-2 xl:px-3 text-[#64748B] font-bold text-center whitespace-nowrap">{p.unit || "Unit"}</td>
                    <td className="py-3 px-2 xl:px-3 font-black text-[#0F172A] whitespace-nowrap tabular-nums">₹{sPrice}</td>
                    <td className="py-3 px-2 xl:px-3 font-semibold text-[#64748B] whitespace-nowrap tabular-nums">
                      ₹{liveCost}
                    </td>
                    {isInventoryOn && (
                      <td className="py-3 px-2 xl:px-3">
                        {metrics && metrics.trackingMode === "none" ? (
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(p)}
                            className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold hover:bg-amber-100 cursor-pointer"
                          >
                            Set Recipe / Stock
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {metrics && (
                              <button
                                type="button"
                                onClick={() => setPreviewProduct(p)}
                                title={
                                  metrics.trackingMode === "recipe"
                                    ? "Tap to inspect ingredients, max exclusive output & shared materials"
                                    : "Tap to inspect ready stock"
                                }
                                className={cn(
                                  "px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer transition-opacity hover:opacity-85",
                                  metrics.stockStatus === "out"
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : metrics.stockStatus === "low"
                                      ? "bg-amber-50 text-amber-700 border-amber-200"
                                      : "bg-blue-50 text-blue-700 border-blue-200"
                                )}
                              >
                                {formatProductStockBadge(metrics)}
                              </button>
                            )}
                            {linkedReady && (
                              <button
                                type="button"
                                onClick={() => setRestockTarget(linkedReady)}
                                className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-extrabold cursor-pointer"
                              >
                                + Restock
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    <td className={cn("py-3.5 px-3 font-black whitespace-nowrap", liveProfit >= 0 ? "text-emerald-600" : "text-rose-600")}>
                      {liveProfit >= 0 ? `+₹${liveProfit}` : `-₹${Math.abs(liveProfit)}`}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black border",
                          liveProfit >= 0
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        )}
                      >
                        {liveMargin}%
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(p.id)}
                        className={cn(
                          "px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all cursor-pointer",
                          p.is_active
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                            : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                        )}
                      >
                        {p.is_active ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {isInventoryOn && (
                          <button
                            type="button"
                            onClick={() => setPreviewProduct(p)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-all cursor-pointer"
                            title="Preview Ingredients & Cost"
                          >
                            <Eye size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(p)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-all cursor-pointer"
                          title="Edit Product"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(p.id, p.name)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
                          title="Delete Product"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={isInventoryOn ? 9 : 8} className="py-12 text-center text-[#64748B]">
                      <p className="font-bold text-sm">No catalog items found.</p>
                      <p className="text-xs text-slate-400 mt-1">Click &ldquo;Add Product&rdquo; to add new products.</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
          </>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overscroll-contain"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveProduct}
            className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200/90 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Sticky Header */}
            <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100 bg-white">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 text-[#2563EB] flex items-center justify-center shrink-0">
                  <Package size={18} />
                </div>
                <div>
                  <h3 className="font-bold text-[15px] text-[#0F172A] leading-tight">
                    {editingProduct ? "Edit Product" : "New Catalog Product"}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isInventoryOn
                      ? "Set price, recipe or ready stock & live margin"
                      : "Set item name, selling price & production cost"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Scrollable Body (scrollbar only appears when content overflows) */}
            <div className="flex-1 min-h-0 modal-scroll px-5 sm:px-6 py-4 space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Product Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Plain Tea, Standard Pack"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 capitalize focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-all"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-5">
                  <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Selling Price ({sym}) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      {sym}
                    </span>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      required
                      placeholder="40"
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(e.target.value)}
                      className="w-full h-10 pl-7 pr-3 rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-all"
                    />
                  </div>
                  <span className="text-[11px] text-slate-400 block mt-1">Charged to client / store</span>
                </div>

                <div className="sm:col-span-7">
                  <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Unit of Measurement
                  </label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Unit of Measurement"
                      value={isCustomUnit || (unit && !B2B_PRESET_UNIT_VALUES.has(unit)) ? "__custom__" : unit || "Pcs"}
                      onChange={(e) => {
                        if (e.target.value === "__custom__") {
                          setIsCustomUnit(true);
                          if (B2B_PRESET_UNIT_VALUES.has(unit)) {
                            setUnit("");
                          }
                        } else {
                          setIsCustomUnit(false);
                          setUnit(e.target.value);
                        }
                      }}
                      className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-all"
                    >
                      {B2B_UNIT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                      <option value="__custom__">Other (Custom)…</option>
                    </select>
                    {(isCustomUnit || (unit && !B2B_PRESET_UNIT_VALUES.has(unit))) && (
                      <input
                        type="text"
                        required
                        placeholder="e.g. Jar, Bag"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        className="w-32 h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 capitalize focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-all"
                      />
                    )}
                  </div>
                </div>
              </div>

              <ProductCostAndStockFields
                bizId={bizId}
                channel="b2b"
                inventoryEnabled={isInventoryOn}
                sellingPrice={parseFloat(sellingPrice) || 0}
                unit={unit}
                currencySymbol={sym}
                materials={invMaterials}
                draft={costDraft}
                onChange={setCostDraft}
              />
            </div>

            {/* Sticky Footer */}
            <div className="shrink-0 flex items-center justify-end gap-2.5 px-5 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 h-10 rounded-lg text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 h-10 rounded-lg text-xs font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors shadow-xs cursor-pointer"
              >
                {editingProduct ? "Save Changes" : "Create Product"}
              </button>
            </div>
          </form>
        </div>
      )}

      <QuickRestockModal
        bizId={bizId}
        channel="b2b"
        target={restockTarget}
        currencySymbol={sym}
        onClose={() => setRestockTarget(null)}
      />

      <ProductInventoryPreviewModal
        product={
          previewProduct
            ? {
                id: previewProduct.id,
                name: capitalizeWords(previewProduct.name),
                selling_price: Number(previewProduct.selling_price ?? previewProduct.rate ?? 0) || 0,
                making_cost: previewProduct.making_cost,
                unit: previewProduct.unit || "Pcs",
              }
            : null
        }
        materials={invMaterials}
        recipes={invRecipes}
        allProducts={products.map((item) => ({ id: item.id, name: capitalizeWords(item.name) }))}
        currencySymbol={sym}
        onClose={() => setPreviewProduct(null)}
        onEdit={() => previewProduct && handleOpenEditModal(previewProduct)}
        onRestock={(mat) => setRestockTarget(mat)}
      />

      <UpgradePlanModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        title="Upgrade to Add More Products"
        description={
          upgradeReason || (
            <>
              Your <strong className="text-slate-700">Free</strong> plan includes up to 5 active products.
            </>
          )
        }
        highlight="products"
      />
    </div>
  );
}
