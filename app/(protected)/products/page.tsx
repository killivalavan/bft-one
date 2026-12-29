"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import { cn } from "@/lib/utils/cn";
import {
  Plus,
  Trash2,
  Edit3,
  TrendingUp,
  Search,
  Package,
  Eye,
  Tags,
  Coffee,
  X,
  Loader2,
  ArrowRight,
  Check,
  Sparkles,
} from "lucide-react";
const MenuScanImportModal = dynamic(
  () => import("@/components/pos/MenuScanImportModal").then((m) => m.MenuScanImportModal),
  { ssr: false }
);
import { CategorySelectDropdown } from "@/components/pos/CategorySelectDropdown";
import { suggestCategoryEmoji } from "@/lib/services/menuImageParser";
import { SmartImportTriggerButton } from "@/components/smart-import/SmartImportTriggerButton";
import {
  usePosCatalog,
  useSavePosProductMutation,
  useDeletePosProductMutation,
  useSavePosCategoryMutation,
  useDeletePosCategoryMutation,
  type PosCategory,
  type PosProduct,
} from "@/lib/hooks/usePosCatalog";
import {
  useChannelInventory,
  useChannelInventoryActions,
} from "@/lib/hooks/useChannelInventory";
import {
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

const CATEGORY_EMOJIS = ["☕", "🧋", "🥐", "🥟", "🍹", "🍰", "🥪", "🍱", "🍔", "🍕", "🍨", "🥤"];
const PORTION_PRESETS = ["Pcs", "Cup", "200 ml", "350 ml", "Plate", "Slice", "Combo", "Box"];

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export default function PosMenuAndInventoryPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";

  const { data: catalogData, isLoading: catalogLoading } = usePosCatalog(bizId, {
    includeInactive: true,
  });
  const saveProduct = useSavePosProductMutation(bizId);
  const deleteProduct = useDeletePosProductMutation(bizId);
  const saveCategory = useSavePosCategoryMutation(bizId);
  const deleteCategory = useDeletePosCategoryMutation(bizId);

  const { data: invData } = useChannelInventory(bizId, "pos");
  const invActions = useChannelInventoryActions(bizId, "pos");
  const isInventoryOn = Boolean(
    invData?.enabled ?? (isModuleEnabled ? isModuleEnabled("pos_inventory_enabled") : false)
  );
  const invMaterials = useMemo(() => invData?.materials || [], [invData?.materials]);
  const invRecipes = useMemo(() => invData?.recipes || [], [invData?.recipes]);
  const invWasteLogs = useMemo(() => invData?.wasteLogs || [], [invData?.wasteLogs]);

  const products = useMemo(() => catalogData?.products || [], [catalogData?.products]);
  const categories = useMemo(() => catalogData?.categories || [], [catalogData?.categories]);
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  // Auto-hide Scan Menu if AI vision key is missing or quota/API is unavailable
  const [menuScanAvailable, setMenuScanAvailable] = useState(false);
  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [showInlineNewCat, setShowInlineNewCat] = useState(false);
  const [inlineCatName, setInlineCatName] = useState("");
  const [updatingCatProdId, setUpdatingCatProdId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCatId, setBulkCatId] = useState<string>("");
  const [isBulkMoving, setIsBulkMoving] = useState(false);

  const handleQuickCategoryChange = async (p: PosProduct, nextCatVal: string) => {
    if (nextCatVal === "__new__") {
      setIsCatModalOpen(true);
      return;
    }
    const nextCategoryId = nextCatVal || null;
    if ((p.category_id || null) === nextCategoryId) return;
    setUpdatingCatProdId(p.id);
    try {
      await saveProduct.mutateAsync({
        id: p.id,
        name: p.name,
        selling_price: p.selling_price,
        making_cost: p.making_cost ?? 0,
        category_id: nextCategoryId,
        unit_label: p.unit_label || "Pcs",
        subtitle: p.subtitle || "",
        active: p.active,
      });
      const targetName = nextCategoryId
        ? categoryById.get(nextCategoryId)?.name || "Category"
        : "General";
      toast({
        title: `Moved "${p.name}"`,
        description: `Category set to ${targetName}`,
        variant: "success",
      });
    } catch (err: unknown) {
      toast({
        title: "Category Update Failed",
        description: getErrorMessage(err),
        variant: "error",
      });
    } finally {
      setUpdatingCatProdId(null);
    }
  };

  const handleBulkMoveCategory = async () => {
    if (selectedIds.size === 0) return;
    if (bulkCatId === "__new__") {
      setIsCatModalOpen(true);
      return;
    }
    const nextCategoryId = bulkCatId || null;
    const targets = products.filter((p) => selectedIds.has(p.id));
    if (targets.length === 0) return;
    setIsBulkMoving(true);
    try {
      await Promise.all(
        targets.map((p) =>
          saveProduct.mutateAsync({
            id: p.id,
            name: p.name,
            selling_price: p.selling_price,
            making_cost: p.making_cost ?? 0,
            category_id: nextCategoryId,
            unit_label: p.unit_label || "Pcs",
            subtitle: p.subtitle || "",
            active: p.active,
          })
        )
      );
      const targetName = nextCategoryId
        ? categoryById.get(nextCategoryId)?.name || "Category"
        : "General";
      toast({
        title: `Moved ${targets.length} item${targets.length === 1 ? "" : "s"}`,
        description: `All updated to ${targetName}`,
        variant: "success",
      });
      setSelectedIds(new Set());
    } catch (err: unknown) {
      toast({
        title: "Bulk Move Failed",
        description: getErrorMessage(err),
        variant: "error",
      });
    } finally {
      setIsBulkMoving(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch("/api/pos/menu-scan", { headers });
        if (!res.ok) return;
        const json = (await res.json().catch(() => ({}))) as { available?: boolean };
        if (active && json.available) {
          setMenuScanAvailable(true);
        }
      } catch {
        // Keep hidden when unavailable
      }
    })();
    return () => {
      active = false;
    };
  }, [bizId]);

  // URL query-param sync (?tab=materials&filter=low)
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab");
  const filterParam = searchParams?.get("filter");
  const querySyncKey = `${tabParam || ""}|${filterParam || ""}`;
  const [lastQuerySyncKey, setLastQuerySyncKey] = useState(querySyncKey);

  const [activeInvTab, setActiveInvTab] = useState<InventorySubTab>(() =>
    tabParam === "materials" || tabParam === "waste" ? tabParam : "products"
  );
  const [rawFilterMode, setRawFilterMode] = useState<"all" | "low">(() =>
    filterParam === "low" ? "low" : "all"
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

  // Filters & Modals
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedCatFilter, setSelectedCatFilter] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState(30);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const [restockTarget, setRestockTarget] = useState<ChannelMaterial | null>(null);
  const [previewProduct, setPreviewProduct] = useState<PosProduct | null>(null);

  // Add/Edit Menu Item Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<PosProduct | null>(null);
  const [name, setName] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [unitLabel, setUnitLabel] = useState("Pcs");
  const [subtitle, setSubtitle] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [costDraft, setCostDraft] = useState<ProductCostAndStockDraft>(() =>
    buildInitialProductCostDraft({ rawMaterials: [] })
  );

  // Categories Manager Modal State
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [catName, setCatName] = useState("");
  const [catEmoji, setCatEmoji] = useState("☕");
  const [editingCat, setEditingCat] = useState<PosCategory | null>(null);

  const getLiveProductMetrics = (p: PosProduct) => {
    const sPrice = Number(p.selling_price ?? 0) || 0;
    const metrics = isInventoryOn
      ? resolveProductInventoryMetrics({
          inventoryEnabled: true,
          product: {
            id: p.id,
            name: p.name,
            making_cost: p.making_cost ?? 0,
            unit: p.unit_label || "Pcs",
          },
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

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCatFilter !== "all") {
        if (selectedCatFilter === "uncategorized" && p.category_id) return false;
        if (selectedCatFilter !== "uncategorized" && p.category_id !== selectedCatFilter) {
          return false;
        }
      }
      if (deferredSearchQuery.trim()) {
        const q = deferredSearchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.subtitle || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, selectedCatFilter, deferredSearchQuery]);

  const listFilterKey = `${selectedCatFilter}|${deferredSearchQuery}`;
  const [lastListFilterKey, setLastListFilterKey] = useState(listFilterKey);
  if (listFilterKey !== lastListFilterKey) {
    setLastListFilterKey(listFilterKey);
    setVisibleCount(30);
  }

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount]
  );

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filteredProducts.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((c) => Math.min(filteredProducts.length, c + 30));
        }
      },
      { rootMargin: "240px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filteredProducts.length]);

  const activeCount = useMemo(
    () => products.filter((p) => p.active !== false).length,
    [products]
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

  const openAddModal = () => {
    setEditingProduct(null);
    setName("");
    setSellingPrice("");
    setUnitLabel("Pcs");
    setSubtitle("");
    setCategoryId(selectedCatFilter !== "all" && selectedCatFilter !== "uncategorized" ? selectedCatFilter : (categories[0]?.id || ""));
    setCostDraft(
      buildInitialProductCostDraft({
        rawMaterials: invMaterials.filter((m) => m.kind !== "ready_item"),
        defaultTrackingMode: "recipe",
      })
    );
    setIsModalOpen(true);
  };

  const openEditModal = (p: PosProduct) => {
    setEditingProduct(p);
    setName(p.name);
    setSellingPrice(String(p.selling_price));
    setUnitLabel(p.unit_label || "Pcs");
    setSubtitle(p.subtitle || "");
    setCategoryId(p.category_id || "");
    const existingRecipe = invRecipes.find((r) => r.product_id === p.id);
    const linkedReady = invMaterials.find(
      (m) => m.kind === "ready_item" && m.linked_product_id === p.id
    );
    setCostDraft(
      buildInitialProductCostDraft({
        manualCost: p.making_cost ?? 0,
        existingRecipe,
        linkedReadyMaterial: linkedReady,
        rawMaterials: invMaterials.filter((m) => m.kind !== "ready_item"),
        defaultTrackingMode: "recipe",
      })
    );
    setIsModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const sPrice = parseFloat(sellingPrice);
    if (!name.trim() || !Number.isFinite(sPrice) || sPrice < 0) {
      toast({
        title: "Invalid Input",
        description: "Please enter a valid item name and selling price.",
        variant: "error",
      });
      return;
    }

    const validIngredients = costDraft.ingredients.filter(
      (ing) => ing.material_id && ing.qty > 0
    );
    if (isInventoryOn && costDraft.trackingMode === "recipe" && validIngredients.length === 0) {
      toast({
        title: "Add Recipe Ingredients",
        description: "Add at least 1 raw material to the recipe, or switch to Ready Item Stock.",
        variant: "error",
      });
      return;
    }

    const computedCost = computeDraftUnitCost({
      inventoryEnabled: isInventoryOn,
      draft: costDraft,
      materials: invMaterials,
    });
    const fallbackManualCost = isInventoryOn
      ? editingProduct
        ? (editingProduct.making_cost ?? computedCost)
        : computedCost
      : computedCost;

    try {
      const saved = await saveProduct.mutateAsync({
        id: editingProduct?.id,
        name: name.trim(),
        selling_price: sPrice,
        making_cost: fallbackManualCost,
        category_id: categoryId || null,
        unit_label: unitLabel.trim() || "Pcs",
        subtitle: subtitle.trim(),
        active: editingProduct ? editingProduct.active : true,
      });

      if (isInventoryOn && saved?.id) {
        await invActions.saveProductSetup.mutateAsync({
          product_id: saved.id,
          product_name: saved.name,
          product_unit: saved.unit_label || "Pcs",
          tracking_mode: costDraft.trackingMode,
          ...(costDraft.trackingMode === "recipe"
            ? {
                batch_yield: Math.max(0.001, Number(costDraft.batchYield) || 1),
                ingredients: validIngredients,
                extra_charges: costDraft.extraCharges
                  .map((c) => ({ label: c.label.trim(), amount: Math.max(0, Number(c.amount) || 0) }))
                  .filter((c) => c.label.length > 0 && c.amount > 0),
              }
            : {
                ready_stock: Math.max(0, Number(costDraft.readyStock) || 0),
                ready_cost: Math.max(0, Number(costDraft.readyCost) || 0),
                ready_low_level: Math.max(0, Number(costDraft.readyLowLevel) || 0),
              }),
        });
      }

      toast({
        title: editingProduct ? "Menu Item Updated" : "Menu Item Added",
        description: `${saved.name} (${sym}${sPrice}) is live on POS Billing.`,
        variant: "success",
      });
      setIsModalOpen(false);
    } catch (err: unknown) {
      toast({
        title: "Save Failed",
        description: getErrorMessage(err),
        variant: "error",
      });
    }
  };

  const handleToggleActive = async (p: PosProduct) => {
    try {
      await saveProduct.mutateAsync({
        id: p.id,
        name: p.name,
        selling_price: p.selling_price,
        making_cost: p.making_cost ?? 0,
        category_id: p.category_id,
        unit_label: p.unit_label || "Pcs",
        subtitle: p.subtitle || "",
        active: !p.active,
      });
    } catch (err: unknown) {
      toast({
        title: "Cannot Update Status",
        description: getErrorMessage(err),
        variant: "error",
      });
    }
  };

  const handleDeleteProduct = async (p: PosProduct) => {
    const ok = await confirm({
      title: `Remove "${p.name}"?`,
      description:
        "If this item has past POS orders, it will be safely archived so old receipts remain intact.",
      confirmLabel: "Remove Item",
      variant: "danger",
    });
    if (!ok) return;

    try {
      const res = await deleteProduct.mutateAsync(p.id);
      toast({
        title: res.archived ? "Item Archived" : "Item Deleted",
        description: res.archived
          ? `${p.name} was hidden from POS while preserving past order receipts.`
          : `${p.name} was removed from your menu.`,
        variant: "info",
      });
    } catch (err: unknown) {
      toast({
        title: "Delete Failed",
        description: getErrorMessage(err),
        variant: "error",
      });
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await saveCategory.mutateAsync({
        id: editingCat?.id,
        name: catName.trim(),
        icon_emoji: catEmoji,
      });
      setCatName("");
      setCatEmoji("☕");
      setEditingCat(null);
      toast({
        title: editingCat ? "Category Updated" : "Category Created",
        variant: "success",
      });
    } catch (err: unknown) {
      toast({
        title: "Category Error",
        description: getErrorMessage(err),
        variant: "error",
      });
    }
  };

  const handleDeleteCategory = async (cat: PosCategory) => {
    const ok = await confirm({
      title: `Delete "${cat.name}"?`,
      description: "Items in this category will remain on your menu as Uncategorized.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    try {
      await deleteCategory.mutateAsync(cat.id);
      if (selectedCatFilter === cat.id) setSelectedCatFilter("all");
      toast({ title: "Category Deleted", variant: "info" });
    } catch (err: unknown) {
      toast({
        title: "Delete Failed",
        description: getErrorMessage(err),
        variant: "error",
      });
    }
  };

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-5 pb-10">
      {/* Top Sticky Header */}
      <div className="sticky top-14 md:top-0 z-20 w-full bg-[#F8FAFC] pt-1.5 sm:pt-2 md:pt-3 pb-2.5">
        <div className="w-full px-3.5 sm:px-5 py-3 sm:py-3.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 bg-white rounded-3xl border border-[#E2E8F0] shadow-xs">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-200 flex items-center justify-center shrink-0 shadow-2xs">
              <Coffee size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-xl font-extrabold text-[#0F172A] tracking-tight">
                  {isInventoryOn ? "Menu & Inventory" : "Menu & Pricing"}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                  {products.length} Items
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#64748B] hidden sm:block mt-0.5">
                {isInventoryOn
                  ? "Manage POS menu, categories, recipes, raw stock & wastage in one place"
                  : "Manage counter menu prices, categories, making costs & unit profit"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => setIsCatModalOpen(true)}
              className="h-9 sm:h-10 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Tags size={13} className="text-[#2563EB]" />
              <span>Categories ({categories.length})</span>
            </button>

            <InventoryToggleButton
              bizId={bizId}
              channel="pos"
              isInventoryOn={isInventoryOn}
            />

            {menuScanAvailable && (
              <button
                type="button"
                onClick={() => setIsScanModalOpen(true)}
                className="h-9 sm:h-10 px-3 rounded-xl bg-[#EFF6FF] hover:bg-blue-100 text-[#2563EB] border border-[#BFDBFE] text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Sparkles size={13} />
                <span>Scan Menu</span>
              </button>
            )}

            <SmartImportTriggerButton
              segment="products"
              channel="pos"
              label="Import CSV/Excel"
              className="h-9 sm:h-10"
            />

            <button
              type="button"
              onClick={openAddModal}
              className="h-9 sm:h-10 px-3.5 sm:px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <Plus size={15} />
              <span>Add Item</span>
            </button>
          </div>
        </div>
      </div>

      {/* Optional Inventory Sub-Tabs */}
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
          channel="pos"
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
          channel="pos"
          materials={invMaterials}
          recipes={invRecipes}
          products={products.map((p) => ({
            id: p.id,
            name: p.name,
            unit: p.unit_label || "Pcs",
            making_cost: p.making_cost ?? 0,
          }))}
          wasteLogs={invWasteLogs}
          currencySymbol={sym}
        />
      )}

      {(!isInventoryOn || activeInvTab === "products") && (
        <>
          {/* 3 Compact KPI Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                  Active POS Menu
                </p>
                <h3 className="text-2xl font-black text-[#0F172A] mt-0.5">
                  {activeCount} Items
                </h3>
                <Link
                  href="/billing"
                  className="text-xs text-[#2563EB] font-bold mt-1 inline-flex items-center gap-1 hover:underline"
                >
                  Open POS Terminal <ArrowRight size={12} />
                </Link>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center">
                <Package size={20} />
              </div>
            </div>

            <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                  Average Profit Margin
                </p>
                <h3 className="text-2xl font-black text-emerald-600 mt-0.5">{avgMargin}%</h3>
                <p className="text-xs text-[#64748B] font-semibold mt-1">
                  Across menu items
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <TrendingUp size={20} />
              </div>
            </div>

            <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                  Top Earner Per Unit
                </p>
                <h3
                  className="text-base font-black text-[#0F172A] mt-0.5 truncate max-w-[180px]"
                  title={highestProfitEntry?.product.name}
                >
                  {highestProfitEntry?.product.name || "None"}
                </h3>
                <p className="text-xs text-emerald-600 font-bold mt-1">
                  +{sym}
                  {highestProfitEntry?.liveProfit ?? 0} /{" "}
                  {highestProfitEntry?.product.unit_label || "unit"}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Coffee size={20} />
              </div>
            </div>
          </div>

          {/* Search & Category Filter Strip */}
          <div className="bg-white rounded-3xl border border-[#E2E8F0] p-3.5 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search menu items..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
                />
              </div>
              <span className="text-xs text-[#64748B] font-semibold">
                Showing <strong className="text-[#0F172A]">{filteredProducts.length}</strong> items
              </span>
            </div>

            {categories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedCatFilter("all")}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors",
                    selectedCatFilter === "all"
                      ? "bg-[#2563EB] text-white border-[#2563EB]"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  )}
                >
                  All ({products.length})
                </button>
                {categories.map((cat) => {
                  const count = products.filter((p) => p.category_id === cat.id).length;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCatFilter(cat.id)}
                      className={cn(
                        "px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors inline-flex items-center gap-1.5",
                        selectedCatFilter === cat.id
                          ? "bg-[#2563EB] text-white border-[#2563EB]"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      )}
                    >
                      <span>{cat.icon_emoji || "☕"}</span>
                      <span>{cat.name}</span>
                      <span className="opacity-75 text-[10px]">({count})</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Mobile Vertical Cards (< md) */}
          <div className="lg:hidden space-y-3">
            {catalogLoading && (
              <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center text-slate-500 text-xs font-semibold">
                Loading menu items...
              </div>
            )}
            {!catalogLoading &&
              visibleProducts.map((p) => {
                const { sPrice, metrics, liveCost, liveProfit, liveMargin, linkedReady } =
                  getLiveProductMetrics(p);
                const cat = p.category_id ? categoryById.get(p.category_id) : undefined;
                return (
                  <div
                    key={p.id}
                    className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200/80 flex items-center justify-center text-base shrink-0">
                          {cat?.icon_emoji || "☕"}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-extrabold text-sm text-[#0F172A] leading-snug break-words">
                            {p.name}
                          </h4>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <CategorySelectDropdown
                              compact
                              ariaLabel={`Category for ${p.name}`}
                              value={p.category_id || ""}
                              categories={categories}
                              loading={updatingCatProdId === p.id}
                              onChange={(val) => void handleQuickCategoryChange(p, val)}
                              onCreateNew={() => setIsCatModalOpen(true)}
                            />
                            <span className="text-[11px] font-bold text-[#64748B]">
                              · {p.unit_label || "Pcs"}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(p)}
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer",
                                p.active
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-slate-100 text-slate-500 border-slate-200"
                              )}
                            >
                              {p.active ? "Active" : "Hidden"}
                            </button>
                            {metrics && metrics.trackingMode !== "none" && (
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded-full border text-[10px] font-extrabold",
                                  metrics.stockStatus === "out"
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : metrics.stockStatus === "low"
                                      ? "bg-amber-50 text-amber-700 border-amber-200"
                                      : "bg-blue-50 text-blue-700 border-blue-200"
                                )}
                              >
                                {metrics.trackingMode === "recipe"
                                  ? `Can make ${metrics.availableUnits ?? 0}`
                                  : `Stock: ${metrics.availableUnits ?? 0}`}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isInventoryOn && (
                          <button
                            type="button"
                            onClick={() => setPreviewProduct(p)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 border border-slate-200/60 cursor-pointer"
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
                          onClick={() => openEditModal(p)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 border border-slate-200/60 cursor-pointer"
                          title="Edit Item"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProduct(p)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200/60 cursor-pointer"
                          title="Delete Item"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/60 text-center">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">
                          Price
                        </span>
                        <span className="text-xs font-black text-[#0F172A] mt-0.5 block">
                          {sym}
                          {sPrice}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-slate-200">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">
                          Cost
                        </span>
                        <span className="text-xs font-semibold text-slate-600 mt-0.5 block">
                          {sym}
                          {liveCost}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-slate-200">
                        <span className="text-[10px] font-bold text-emerald-700 uppercase block">
                          Profit
                        </span>
                        <span
                          className={cn(
                            "text-xs font-black mt-0.5 block",
                            liveProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                          )}
                        >
                          {liveProfit >= 0 ? `+${sym}${liveProfit}` : `-${sym}${Math.abs(liveProfit)}`}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-slate-200">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">
                          Margin
                        </span>
                        <span className="text-xs font-black text-emerald-700 mt-0.5 block">
                          {liveMargin}%
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}

            {!catalogLoading && filteredProducts.length === 0 && (
              <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center space-y-2">
                <p className="font-extrabold text-sm text-[#0F172A]">No menu items yet</p>
                <p className="text-xs text-slate-500">
                  Add your cafe items here — they appear instantly on POS Billing.
                </p>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="mt-2 px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-extrabold cursor-pointer"
                >
                  + Add First Menu Item
                </button>
              </div>
            )}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden lg:block bg-white rounded-3xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            {selectedIds.size > 0 && (
              <div className="px-4 py-2.5 bg-[#EFF6FF] border-b border-[#BFDBFE] flex items-center justify-between gap-3 flex-wrap">
                <span className="text-xs font-extrabold text-[#1D4ED8]">
                  {selectedIds.size} item{selectedIds.size === 1 ? "" : "s"} selected
                </span>
                <div className="flex items-center gap-2">
                  <CategorySelectDropdown
                    ariaLabel="Target category for bulk move"
                    value={bulkCatId}
                    categories={categories}
                    onChange={(val) => setBulkCatId(val)}
                    onCreateNew={() => setIsCatModalOpen(true)}
                  />
                  <button
                    type="button"
                    disabled={isBulkMoving}
                    onClick={() => void handleBulkMoveCategory()}
                    className="px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                  >
                    {isBulkMoving ? "Moving..." : "Move Category"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
            <div className="w-full">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                    <th className="py-3 pl-3 xl:pl-4 pr-1 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all visible items"
                        checked={
                          filteredProducts.length > 0 &&
                          filteredProducts.every((p) => selectedIds.has(p.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(new Set(filteredProducts.map((p) => p.id)));
                          } else {
                            setSelectedIds(new Set());
                          }
                        }}
                        className="w-4 h-4 accent-[#2563EB] cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-2 xl:px-3">Item Name</th>
                    <th className="py-3 px-2 xl:px-3">Category</th>
                    <th className="hidden xl:table-cell py-3 px-2 xl:px-3 text-center">Portion</th>
                    <th className="py-3 px-2 xl:px-3">Selling ({sym})</th>
                    <th className="py-3 px-2 xl:px-3">Cost ({sym})</th>
                    {isInventoryOn && (
                      <th className="py-3 px-2 xl:px-3">Stock / Recipe</th>
                    )}
                    <th className="py-3 px-2 xl:px-3">Profit</th>
                    <th className="py-3 px-2 xl:px-3">Margin</th>
                    <th className="py-3 px-2 xl:px-3 text-center">Status</th>
                    <th className="py-3 px-2.5 xl:px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-[11.5px] xl:text-xs font-semibold text-[#0F172A]">
                  {visibleProducts.map((p) => {
                    const { sPrice, metrics, liveCost, liveProfit, liveMargin, linkedReady } =
                      getLiveProductMetrics(p);
                    const cat = p.category_id ? categoryById.get(p.category_id) : undefined;
                    return (
                      <tr
                        key={p.id}
                        className={cn(
                          "hover:bg-slate-50/80 transition-colors",
                          selectedIds.has(p.id) && "bg-blue-50/40"
                        )}
                      >
                        <td className="py-3 pl-3 xl:pl-4 pr-1 w-8">
                          <input
                            type="checkbox"
                            aria-label={`Select ${p.name}`}
                            checked={selectedIds.has(p.id)}
                            onChange={(e) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(p.id);
                                else next.delete(p.id);
                                return next;
                              });
                            }}
                            className="w-4 h-4 accent-[#2563EB] cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-2 xl:px-3 max-w-[140px] xl:max-w-[200px]">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200/80 flex items-center justify-center text-sm shrink-0">
                              {cat?.icon_emoji || "☕"}
                            </div>
                            <div className="min-w-0">
                              <p className="font-extrabold text-xs sm:text-sm text-[#0F172A] leading-snug break-words whitespace-normal">
                                {p.name}
                              </p>
                              {p.subtitle && (
                                <p className="text-[11px] text-slate-400 truncate max-w-[170px]">
                                  {p.subtitle}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <CategorySelectDropdown
                            ariaLabel={`Category for ${p.name}`}
                            value={p.category_id || ""}
                            categories={categories}
                            loading={updatingCatProdId === p.id}
                            onChange={(val) => void handleQuickCategoryChange(p, val)}
                            onCreateNew={() => setIsCatModalOpen(true)}
                          />
                        </td>
                        <td className="hidden xl:table-cell py-3 px-2 xl:px-3 text-[#64748B] font-bold text-center whitespace-nowrap">
                          {p.unit_label || "Pcs"}
                        </td>
                        <td className="py-3.5 px-3 font-black text-[#0F172A] whitespace-nowrap">
                          {sym}
                          {sPrice}
                        </td>
                        <td className="py-3.5 px-3 font-semibold text-[#64748B] whitespace-nowrap">
                          {sym}
                          {liveCost}
                        </td>
                        {isInventoryOn && (
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            {metrics && metrics.trackingMode === "none" ? (
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold hover:bg-amber-100 cursor-pointer"
                              >
                                Set Recipe / Stock
                              </button>
                            ) : (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {metrics && (
                                  <span
                                    className={cn(
                                      "px-2 py-0.5 rounded border text-[10px] font-bold",
                                      metrics.stockStatus === "out"
                                        ? "bg-rose-50 text-rose-700 border-rose-200"
                                        : metrics.stockStatus === "low"
                                          ? "bg-amber-50 text-amber-700 border-amber-200"
                                          : "bg-blue-50 text-blue-700 border-blue-200"
                                    )}
                                  >
                                    {metrics.trackingMode === "recipe"
                                      ? `Recipe · Can make ${metrics.availableUnits ?? 0}`
                                      : `Stock: ${metrics.availableUnits ?? 0}`}
                                  </span>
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
                        <td
                          className={cn(
                            "py-3.5 px-3 font-black whitespace-nowrap",
                            liveProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                          )}
                        >
                          {liveProfit >= 0
                            ? `+${sym}${liveProfit}`
                            : `-${sym}${Math.abs(liveProfit)}`}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-black border",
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
                            onClick={() => void handleToggleActive(p)}
                            className={cn(
                              "px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer",
                              p.active
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                            )}
                          >
                            {p.active ? "Active" : "Hidden"}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {isInventoryOn && (
                              <button
                                type="button"
                                onClick={() => setPreviewProduct(p)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 cursor-pointer"
                                title="Preview Ingredients & Cost"
                              >
                                <Eye size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 cursor-pointer"
                              title="Edit Item"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteProduct(p)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete Item"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!catalogLoading && filteredProducts.length === 0 && (
                    <tr>
                      <td
                        colSpan={isInventoryOn ? 10 : 9}
                        className="py-12 text-center text-[#64748B]"
                      >
                        <p className="font-bold text-sm text-[#0F172A]">
                          No menu items found.
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          Click &ldquo;Add Item&rdquo; to build your POS menu.
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {visibleProducts.length < filteredProducts.length && (
            <div ref={loadMoreRef} className="py-2 text-center">
              <button
                type="button"
                onClick={() =>
                  setVisibleCount((c) => Math.min(filteredProducts.length, c + 30))
                }
                className="px-4 py-2 rounded-xl bg-white border border-[#E2E8F0] hover:bg-slate-50 text-xs font-extrabold text-slate-600 shadow-2xs cursor-pointer"
              >
                Showing {visibleProducts.length} of {filteredProducts.length} items — Load More
              </button>
            </div>
          )}
        </>
      )}

      {/* Add / Edit Menu Item Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] shadow-2xl w-full sm:max-w-lg max-h-[92vh] overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-[#0F172A]">
                  {editingProduct ? "Edit Menu Item" : "Add Menu Item"}
                </h2>
                <p className="text-xs text-slate-500">
                  No photo needed — appears instantly on POS Billing
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Item Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Masala Ginger Chai, Filter Coffee, Paneer Puff"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2563EB] font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">
                      Category
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowInlineNewCat((v) => !v)}
                      className="text-[11px] font-extrabold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      {showInlineNewCat ? "Cancel" : "+ New"}
                    </button>
                  </div>
                  {showInlineNewCat ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={inlineCatName}
                        onChange={(e) => setInlineCatName(e.target.value)}
                        placeholder="Category name"
                        className="flex-1 min-w-0 px-2.5 py-2 rounded-xl text-xs font-bold border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                      />
                      <button
                        type="button"
                        disabled={saveCategory.isPending || !inlineCatName.trim()}
                        onClick={async () => {
                          const cName = inlineCatName.trim();
                          if (!cName) return;
                          try {
                            const created = await saveCategory.mutateAsync({
                              name: cName,
                              icon_emoji: suggestCategoryEmoji(cName),
                            });
                            if (created?.id) setCategoryId(created.id);
                            setInlineCatName("");
                            setShowInlineNewCat(false);
                            toast({ title: `Added "${cName}"`, variant: "success" });
                          } catch (err: unknown) {
                            toast({
                              title: "Failed",
                              description: getErrorMessage(err),
                              variant: "error",
                            });
                          }
                        }}
                        className="px-2.5 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  ) : (
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl text-xs font-bold border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    >
                      <option value="">General / Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon_emoji} {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Selling Price ({sym}) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    placeholder="e.g. 40"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2563EB] font-black"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Portion / Unit
                  </label>
                  <input
                    type="text"
                    value={unitLabel}
                    onChange={(e) => setUnitLabel(e.target.value)}
                    list="pos-portion-presets"
                    placeholder="e.g. 200 ml, Pcs, Plate"
                    className="w-full px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                  <datalist id="pos-portion-presets">
                    {PORTION_PRESETS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Short Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="e.g. Fresh brewed spiced tea"
                    className="w-full px-3.5 py-2 rounded-xl text-xs font-medium border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
              </div>

              <ProductCostAndStockFields
                bizId={bizId}
                channel="pos"
                inventoryEnabled={isInventoryOn}
                sellingPrice={Number(sellingPrice) || 0}
                unit={unitLabel.trim() || "Pcs"}
                currencySymbol={sym}
                materials={invMaterials}
                draft={costDraft}
                onChange={setCostDraft}
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saveProduct.isPending || invActions.saveProductSetup.isPending}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-[#2563EB] hover:bg-[#1D4ED8] text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {(saveProduct.isPending || invActions.saveProductSetup.isPending) && (
                  <Loader2 size={14} className="animate-spin" />
                )}
                <Check size={14} />
                <span>{editingProduct ? "Save Changes" : "Save Menu Item"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Categories Manager Modal */}
      {isCatModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsCatModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] shadow-2xl w-full sm:max-w-md max-h-[85vh] overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#0F172A]">Menu Categories</h3>
              <button
                type="button"
                onClick={() => setIsCatModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="flex gap-1.5 flex-wrap">
                {CATEGORY_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setCatEmoji(em)}
                    className={cn(
                      "w-8 h-8 rounded-lg text-base flex items-center justify-center cursor-pointer border transition-all",
                      catEmoji === em
                        ? "bg-blue-50 border-[#2563EB] scale-105"
                        : "bg-white border-slate-200 hover:bg-slate-100"
                    )}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Category name (e.g. Hot Chai, Snacks)"
                  className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
                <button
                  type="submit"
                  disabled={saveCategory.isPending}
                  className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold cursor-pointer shrink-0"
                >
                  {editingCat ? "Update" : "Add"}
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 overflow-hidden">
              {categories.length === 0 ? (
                <p className="p-4 text-center text-xs text-slate-500">
                  No categories yet — add one above (e.g., Chai, Coffee, Snacks).
                </p>
              ) : (
                categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="p-3 bg-white flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                      <span className="text-base">{cat.icon_emoji || "☕"}</span>
                      <span>{cat.name}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCat(cat);
                          setCatName(cat.name);
                          setCatEmoji(cat.icon_emoji || "☕");
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 cursor-pointer"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCategory(cat)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {previewProduct && (
        <ProductInventoryPreviewModal
          product={{
            id: previewProduct.id,
            name: previewProduct.name,
            selling_price: previewProduct.selling_price,
            making_cost: previewProduct.making_cost ?? 0,
            unit: previewProduct.unit_label || "Pcs",
          }}
          materials={invMaterials}
          recipes={invRecipes}
          currencySymbol={sym}
          onClose={() => setPreviewProduct(null)}
          onEdit={() => openEditModal(previewProduct)}
          onRestock={(mat) => setRestockTarget(mat)}
        />
      )}

      {restockTarget && (
        <QuickRestockModal
          bizId={bizId}
          channel="pos"
          target={restockTarget}
          currencySymbol={sym}
          onClose={() => setRestockTarget(null)}
        />
      )}

      {isScanModalOpen && (
        <MenuScanImportModal
          bizId={bizId}
          currencySymbol={sym}
          existingProducts={products}
          onClose={() => setIsScanModalOpen(false)}
          onUnavailable={() => setMenuScanAvailable(false)}
        />
      )}
    </div>
  );
}
