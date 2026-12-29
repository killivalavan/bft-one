"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useTenant } from "@/lib/context/TenantContext";
import { useProfile } from "@/lib/hooks/useProfile";
import { useToast } from "@/components/ui/Toast";
import { useChannelInventoryActions } from "@/lib/hooks/useChannelInventory";
import {
  convertInventoryQty,
  formatProductStockBadge,
  resolveProductInventoryMetrics,
  roundCurrency,
  type ChannelMaterial,
  type ChannelProductRecipe,
  type ChannelWasteLog,
  type InventoryChannel,
  type MaterialKind,
  type ProductLookupInput,
} from "@/lib/services/channelInventoryEngine";
import { cn } from "@/lib/utils/cn";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChefHat,
  Edit3,
  Eye,
  Loader2,
  Package,
  Plus,
  Power,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

export type InventorySubTab = "products" | "materials" | "waste";

const MATERIAL_UNITS = ["kg", "g", "L", "ml", "pcs", "box", "pack", "roll", "bag"];
const WASTE_REASONS = ["Expired", "Damaged / Spilled", "Burnt / Prep Loss", "Sample / Tasting"];

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export function InventoryToggleButton({
  bizId,
  channel,
  isInventoryOn,
}: {
  bizId: string;
  channel: InventoryChannel;
  isInventoryOn: boolean;
}) {
  const { refreshBusiness } = useTenant();
  const { flags } = useProfile();
  const { toast } = useToast();
  const actions = useChannelInventoryActions(bizId, channel);
  const isAdmin = Boolean(flags?.isAdmin);
  const [confirmOnOpen, setConfirmOnOpen] = useState(false);
  const dismissKey = `bftone_inv_popover_dismissed_${bizId}_${channel}`;
  const [popoverDismissed, setPopoverDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      const raw = localStorage.getItem(dismissKey);
      const ts = Number(raw);
      return Number.isFinite(ts) && ts > 1 && Date.now() - ts < 7 * 24 * 60 * 60 * 1000;
    } catch {
      return false;
    }
  });

  const dismissPopover = () => {
    setPopoverDismissed(true);
    try {
      localStorage.setItem(dismissKey, String(Date.now()));
    } catch {}
  };

  const commitToggle = async (next: boolean) => {
    try {
      await actions.toggleMode.mutateAsync(next);
      await refreshBusiness();
      setConfirmOnOpen(false);
      if (next) dismissPopover();
      toast({
        title: next ? "Stock & Recipes Turned ON" : "Stock & Recipes Turned OFF",
        description: next
          ? "Recipes, stock counts & spoilage now update your profit automatically."
          : "Reverted to simple manual costs and profit.",
        variant: "success",
      });
    } catch (err: unknown) {
      toast({ title: "Toggle failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  const handleToggleClick = () => {
    if (!isAdmin) {
      toast({
        title: "Admin Only",
        description: "Only the business owner or admin can turn Inventory ON or OFF.",
        variant: "error",
      });
      return;
    }
    if (!isInventoryOn) {
      setConfirmOnOpen(true);
      return;
    }
    void commitToggle(false);
  };

  return (
    <>
      <div className="relative inline-flex">
        <button
          type="button"
          role="switch"
          aria-checked={isInventoryOn}
          disabled={actions.toggleMode.isPending}
          onClick={handleToggleClick}
          title={
            isInventoryOn
              ? "Inventory & Recipes ON — click to turn OFF"
              : "Click to enable raw materials, recipes & automatic stock tracking"
          }
          className={cn(
            "group/inv relative px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-bold inline-flex items-center gap-2 transition-colors duration-100 cursor-pointer shrink-0 border shadow-2xs active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 disabled:opacity-60 disabled:pointer-events-none",
            isInventoryOn
              ? "bg-emerald-50/80 text-emerald-800 border-emerald-200 hover:bg-emerald-50 hover:border-emerald-300"
              : "bg-white text-slate-700 border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800"
          )}
        >
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {actions.toggleMode.isPending ? (
              <Loader2 size={13} className="animate-spin text-emerald-600 shrink-0" aria-hidden="true" />
            ) : isInventoryOn ? (
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
            ) : (
              <Boxes
                size={14}
                className="text-slate-400 group-hover/inv:text-emerald-600 shrink-0 transition-colors"
                aria-hidden="true"
              />
            )}
            <span>Inventory</span>
          </span>

          {/* Compact Sliding Switch matching header button proportions */}
          <span
            aria-hidden="true"
            className={cn(
              "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors duration-150",
              isInventoryOn ? "bg-emerald-500" : "bg-slate-300 group-hover/inv:bg-emerald-400"
            )}
          >
            <span
              className={cn(
                "inline-block h-3 w-3 rounded-full bg-white shadow-2xs transition-transform duration-200 ease-out",
                isInventoryOn ? "translate-x-[14px]" : "translate-x-[2px]"
              )}
            />
          </span>
        </button>

        {!isInventoryOn && isAdmin && !popoverDismissed && !confirmOnOpen && (
          <div
            role="status"
            className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2.5 z-30 w-64 rounded-2xl bg-[#0F172A] text-white p-3 shadow-xl border border-slate-700/80"
          >
            <div className="absolute -top-1.5 left-5 sm:left-auto sm:right-6 w-3 h-3 rotate-45 bg-[#0F172A] border-l border-t border-slate-700/80" />
            <div className="relative flex items-start gap-2">
              <Sparkles size={14} className="text-blue-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-[11.5px] font-bold leading-snug">
                  Turn ON to track live stock, recipes &amp; real-time profit!
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmOnOpen(true)}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-[10.5px] font-black cursor-pointer transition-colors"
                  >
                    See How It Works
                  </button>
                  <button
                    type="button"
                    onClick={dismissPopover}
                    className="text-[10.5px] font-semibold text-slate-400 hover:text-white cursor-pointer"
                  >
                    Maybe later
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissPopover}
                aria-label="Dismiss tip"
                className="text-slate-400 hover:text-white p-0.5 cursor-pointer shrink-0"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}
      </div>

      {confirmOnOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !actions.toggleMode.isPending && setConfirmOnOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl border border-slate-200"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-200 flex items-center justify-center shrink-0">
                  <Power size={16} />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#0F172A]">
                    Turn ON Stock & Recipes?
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-500">
                    Optional — switch back to simple manual costs anytime
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={actions.toggleMode.isPending}
                onClick={() => setConfirmOnOpen(false)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </div>

            <ul className="space-y-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-700">
              <li className="flex items-start gap-2">
                <CheckCircle2 size={15} className="text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#0F172A]">Recipes & Ready Stock:</strong> Attach raw ingredients or ready item counts to products.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 size={15} className="text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#0F172A]">Auto Stock Deduction:</strong> Sales & dispatches deduct stock automatically without blocking orders.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 size={15} className="text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#0F172A]">Live Profit & Spoilage:</strong> Item costs, margins, and wastage losses update automatically.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 size={15} className="text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#0F172A]">Low-Stock Alerts:</strong> Get instant bell & Hub alerts before ingredients run out.
                </span>
              </li>
            </ul>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={actions.toggleMode.isPending}
                onClick={() => setConfirmOnOpen(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actions.toggleMode.isPending}
                onClick={() => void commitToggle(true)}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-[#2563EB] hover:bg-blue-700 text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {actions.toggleMode.isPending && <Loader2 size={13} className="animate-spin" />}
                <span>Turn Inventory ON</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function InventorySubTabsBar({
  activeTab,
  onSelectTab,
  materials,
  wasteLogs,
  currencySymbol = "₹",
  onJumpToLowStock,
}: {
  activeTab: InventorySubTab;
  onSelectTab: (tab: InventorySubTab) => void;
  materials: ChannelMaterial[];
  wasteLogs: ChannelWasteLog[];
  currencySymbol?: string;
  onJumpToLowStock: () => void;
}) {
  const kpis = useMemo(() => {
    const stockValue = materials.reduce(
      (sum, m) => sum + Math.max(0, m.current_stock) * Math.max(0, m.cost_per_unit),
      0
    );
    const lowCount = materials.filter(
      (m) => m.current_stock <= 0 || m.current_stock <= m.low_stock_level
    ).length;
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const monthWaste = wasteLogs
      .filter((w) => String(w.date || "").startsWith(monthPrefix))
      .reduce((sum, w) => sum + (Number(w.cost_loss) || 0), 0);
    return {
      stockValue: roundCurrency(stockValue),
      lowCount,
      monthWaste: roundCurrency(monthWaste),
    };
  }, [materials, wasteLogs]);

  return (
    <div className="space-y-3">
      {/* Compact KPI Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="p-3 rounded-2xl bg-white border border-[#E2E8F0] shadow-2xs">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block truncate">
            Stock Value
          </span>
          <span className="text-sm sm:text-base font-black text-[#0F172A] tabular-nums">
            {currencySymbol}
            {kpis.stockValue.toLocaleString("en-IN")}
          </span>
        </div>

        <button
          type="button"
          onClick={onJumpToLowStock}
          className={cn(
            "p-3 rounded-2xl border text-left transition-colors cursor-pointer shadow-2xs",
            kpis.lowCount > 0
              ? "bg-amber-50/80 border-amber-200 hover:bg-amber-100/70"
              : "bg-white border-[#E2E8F0] hover:bg-slate-50"
          )}
        >
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block truncate">
            Low / Out Alerts
          </span>
          <span
            className={cn(
              "text-sm sm:text-base font-black tabular-nums",
              kpis.lowCount > 0 ? "text-amber-700" : "text-emerald-700"
            )}
          >
            {kpis.lowCount} {kpis.lowCount === 1 ? "item" : "items"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab("waste")}
          className="p-3 rounded-2xl bg-rose-50/60 border border-rose-200/80 text-left hover:bg-rose-100/50 transition-colors cursor-pointer shadow-2xs"
        >
          <span className="text-[10px] font-bold text-rose-700/80 uppercase tracking-wider block truncate">
            Month Spoilage
          </span>
          <span className="text-sm sm:text-base font-black text-rose-700 tabular-nums">
            {currencySymbol}
            {kpis.monthWaste.toLocaleString("en-IN")}
          </span>
        </button>
      </div>

      {/* 3-Tab Switcher */}
      <div className="grid grid-cols-3 sm:inline-flex gap-1 p-1 bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs">
        {[
          { id: "products" as const, label: "Products", icon: Package },
          { id: "materials" as const, label: "Raw Materials", icon: Sparkles },
          { id: "waste" as const, label: "Wastage", icon: AlertTriangle },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={cn(
                "px-3 sm:px-4 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap",
                active
                  ? "bg-[#2563EB] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Icon size={14} className="shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function QuickRestockModal({
  bizId,
  channel,
  target,
  currencySymbol = "₹",
  onClose,
}: {
  bizId: string;
  channel: InventoryChannel;
  target: ChannelMaterial | null;
  currencySymbol?: string;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const actions = useChannelInventoryActions(bizId, channel);
  const [qty, setQty] = useState("");
  const [bill, setBill] = useState("");
  const [recordExpense, setRecordExpense] = useState(true);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const added = Number(qty);
    if (!Number.isFinite(added) || added <= 0) {
      toast({ title: "Enter valid added quantity", variant: "error" });
      return;
    }
    try {
      const res = await actions.restockMaterial.mutateAsync({
        material_id: target.id,
        added_qty: added,
        total_bill: bill.trim() ? Number(bill) : undefined,
        record_expense: channel === "b2b" ? recordExpense : false,
      });
      toast({
        title: `Restocked ${target.name}`,
        description: res?.loggedExpense
          ? `Logged ${currencySymbol}${Number(res.loggedExpense.amount || 0).toLocaleString("en-IN")} in Operating Expenses`
          : undefined,
        variant: "success",
      });
      setQty("");
      setBill("");
      setRecordExpense(true);
      onClose();
    } catch (err: unknown) {
      toast({ title: "Restock failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-white p-5 border border-slate-200 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h3 className="font-extrabold text-sm text-[#0F172A]">
            Restock {target.name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="text-xs font-bold text-[#0F172A] block mb-1">
              Quantity Added ({target.unit}) *
            </label>
            <input
              type="number"
              min="0.001"
              step="any"
              required
              autoFocus
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#0F172A] block mb-1">
              Total Bill Paid ({currencySymbol}, optional)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              placeholder={`Keeps ${currencySymbol}${target.cost_per_unit}/${target.unit} if blank`}
              value={bill}
              onChange={(e) => setBill(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
            />
          </div>
          {channel === "b2b" && (
            <label className="flex items-start gap-2 rounded-xl bg-blue-50/70 border border-blue-200/80 px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={recordExpense}
                onChange={(e) => setRecordExpense(e.target.checked)}
                className="mt-0.5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-[11px] font-semibold text-blue-900 leading-snug">
                Log purchase in Operating Expenses
                <span className="block text-[10px] font-normal text-blue-700">
                  Uncheck if you&apos;re only adjusting stock count
                </span>
              </span>
            </label>
          )}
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
  );
}

export function RawMaterialsPanel({
  bizId,
  channel,
  materials,
  currencySymbol = "₹",
  filterMode,
  onChangeFilterMode,
  onOpenRestock,
}: {
  bizId: string;
  channel: InventoryChannel;
  materials: ChannelMaterial[];
  currencySymbol?: string;
  filterMode: "all" | "low";
  onChangeFilterMode: (next: "all" | "low") => void;
  onOpenRestock: (mat: ChannelMaterial) => void;
}) {
  const { toast } = useToast();
  const actions = useChannelInventoryActions(bizId, channel);

  const [searchQuery, setSearchQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMat, setEditingMat] = useState<ChannelMaterial | null>(null);
  const [matName, setMatName] = useState("");
  const [matKind, setMatKind] = useState<MaterialKind>("ingredient");
  const [matUnit, setMatUnit] = useState("kg");
  const [matStock, setMatStock] = useState("");
  const [matTotalBill, setMatTotalBill] = useState("");
  const [matUnitCost, setMatUnitCost] = useState("");
  const [matLowLevel, setMatLowLevel] = useState("5");
  const [recordOpeningExpense, setRecordOpeningExpense] = useState(true);

  // Keep finished Ready Item Stock products strictly on the Products tab
  const rawMaterials = useMemo(
    () => materials.filter((m) => m.kind !== "ready_item" && m.is_active !== false),
    [materials]
  );

  const lowCount = useMemo(
    () =>
      rawMaterials.filter(
        (m) => m.current_stock <= 0 || m.current_stock <= m.low_stock_level
      ).length,
    [rawMaterials]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawMaterials.filter((m) => {
      if (filterMode === "low" && m.current_stock > m.low_stock_level) return false;
      if (q && !m.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rawMaterials, filterMode, searchQuery]);

  const openModal = (mat?: ChannelMaterial) => {
    if (mat) {
      setEditingMat(mat);
      setMatName(mat.name);
      setMatKind(mat.kind);
      setMatUnit(mat.unit);
      setMatStock(mat.current_stock > 0 ? String(mat.current_stock) : "");
      setMatTotalBill(
        mat.current_stock > 0 && mat.cost_per_unit > 0
          ? String(roundCurrency(mat.current_stock * mat.cost_per_unit))
          : ""
      );
      setMatUnitCost(mat.cost_per_unit > 0 ? String(mat.cost_per_unit) : "");
      setMatLowLevel(String(mat.low_stock_level));
    } else {
      setEditingMat(null);
      setMatName("");
      setMatKind("ingredient");
      setMatUnit("kg");
      setMatStock("");
      setMatTotalBill("");
      setMatUnitCost("");
      setMatLowLevel("5");
      setRecordOpeningExpense(true);
    }
    setModalOpen(true);
  };

  const handleBillCalc = (billStr: string, stockStr = matStock) => {
    setMatTotalBill(billStr);
    const bill = Number(billStr);
    const qty = Number(stockStr);
    if (Number.isFinite(bill) && bill > 0 && Number.isFinite(qty) && qty > 0) {
      setMatUnitCost(String(roundCurrency(bill / qty)));
    } else if (billStr.trim() !== "" || !editingMat) {
      setMatUnitCost("");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = matName.trim().replace(/\s+/g, " ");
    if (!cleanName) return;
    const duplicate = rawMaterials.find(
      (m) =>
        m.id !== editingMat?.id &&
        m.name.trim().replace(/\s+/g, " ").toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      toast({
        title: "Material already exists",
        description: `"${duplicate.name}" is already in Raw Materials.`,
        variant: "error",
      });
      return;
    }
    const formattedName = cleanName.replace(/\b\w/g, (c) => c.toUpperCase());
    try {
      const res = await actions.saveMaterial.mutateAsync({
        id: editingMat?.id,
        name: formattedName,
        kind: matKind,
        unit: matUnit,
        current_stock: Math.max(0, Number(matStock) || 0),
        cost_per_unit: Math.max(0, Number(matUnitCost) || 0),
        low_stock_level: Math.max(0, Number(matLowLevel) || 0),
        record_expense: channel === "b2b" && !editingMat ? recordOpeningExpense : false,
      });
      toast({
        title: editingMat ? "Material updated" : "Material added",
        description: res?.loggedExpense
          ? `Logged ${currencySymbol}${Number(res.loggedExpense.amount || 0).toLocaleString("en-IN")} in Operating Expenses`
          : undefined,
        variant: "success",
      });
      setModalOpen(false);
    } catch (err: unknown) {
      toast({ title: "Save failed", description: getErrorMessage(err), variant: "error" });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => onChangeFilterMode("all")}
              className={cn(
                "px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer",
                filterMode === "all"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              All ({rawMaterials.length})
            </button>
            <button
              type="button"
              onClick={() => onChangeFilterMode("low")}
              className={cn(
                "px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer",
                filterMode === "low"
                  ? "bg-amber-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Low / Out ({lowCount})
            </button>
          </div>

          <div className="relative">
            <Search
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search raw materials..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-7 py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => openModal()}
          className="h-10 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
        >
          <Plus size={15} />
          <span>Add Material</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#E2E8F0] p-8 text-center space-y-2">
          <p className="text-sm font-extrabold text-[#0F172A]">No raw materials yet</p>
          <p className="text-xs text-[#64748B]">
            Add ingredients or packaging here to build recipes. (Finished items are managed in the Products tab.)
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filtered.map((mat) => {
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
                    {currencySymbol}{mat.cost_per_unit}/{mat.unit} · Alert below {mat.low_stock_level} {mat.unit}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenRestock(mat)}
                    className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-extrabold cursor-pointer"
                  >
                    + Restock
                  </button>
                  <button
                    type="button"
                    onClick={() => openModal(mat)}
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

      {modalOpen && (
        <div
          onClick={() => setModalOpen(false)}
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
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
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
                    placeholder="e.g. 25"
                    value={matStock}
                    onChange={(e) => {
                      setMatStock(e.target.value);
                      if (matTotalBill) handleBillCalc(matTotalBill, e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold placeholder:text-slate-400 placeholder:font-semibold"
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

              <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200/80 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-blue-800">
                  <Sparkles size={12} />
                  <span>Quick Bill Calculator (optional)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                      Total Bill Paid ({currencySymbol})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="e.g. 1125"
                      value={matTotalBill}
                      onChange={(e) => handleBillCalc(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                      Cost per {matUnit} ({currencySymbol})
                    </label>
                    <input
                      type="text"
                      disabled
                      readOnly
                      placeholder="Auto from bill ÷ stock"
                      value={matUnitCost ? `${currencySymbol}${matUnitCost}/${matUnit}` : ""}
                      title="Auto-calculated from Total Bill Paid ÷ Current Stock"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-100 text-xs font-bold text-slate-600 cursor-not-allowed placeholder:text-slate-400 placeholder:font-semibold"
                    />
                  </div>
                </div>
              </div>

              {channel === "b2b" && !editingMat && Number(matStock) > 0 && Number(matUnitCost) > 0 && (
                <label className="flex items-start gap-2 rounded-xl bg-blue-50/70 border border-blue-200/80 px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recordOpeningExpense}
                    onChange={(e) => setRecordOpeningExpense(e.target.checked)}
                    className="mt-0.5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-[11px] font-semibold text-blue-900 leading-snug">
                    Also log opening stock in Operating Expenses ({currencySymbol}
                    {Math.round(Number(matStock) * Number(matUnitCost)).toLocaleString("en-IN")})
                  </span>
                </label>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
    </div>
  );
}

export function WastagePanel({
  bizId,
  channel,
  materials,
  recipes,
  products,
  wasteLogs,
  currencySymbol = "₹",
}: {
  bizId: string;
  channel: InventoryChannel;
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
  products: ProductLookupInput[];
  wasteLogs: ChannelWasteLog[];
  currencySymbol?: string;
}) {
  const { toast } = useToast();
  const actions = useChannelInventoryActions(bizId, channel);

  const [wasteTargetType, setWasteTargetType] = useState<"material" | "product">("material");
  const [wasteTargetId, setWasteTargetId] = useState("");
  const [wasteQty, setWasteQty] = useState("1");
  const [wasteReason, setWasteReason] = useState(WASTE_REASONS[0]);
  const [wasteNotes, setWasteNotes] = useState("");

  const materialsById = useMemo(
    () => new Map(materials.map((m) => [m.id, m])),
    [materials]
  );

  const previewLoss = useMemo(() => {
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

  const handleSubmit = async (e: React.FormEvent) => {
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

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-3xl border border-[#E2E8F0] p-4 space-y-3 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-[#0F172A]">Log Wastage / Spoilage</h2>
          {previewLoss > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-black">
              Loss: {currencySymbol}{previewLoss}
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
            <option value="material">Raw Material</option>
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
            {(wasteTargetType === "material"
              ? materials.filter((m) => m.kind !== "ready_item")
              : products
            ).map((item) => (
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
            <div key={w.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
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
                  -{currencySymbol}
                  {Number(w.cost_loss || 0).toLocaleString("en-IN")}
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
  );
}

export function ProductInventoryPreviewModal({
  product,
  materials,
  recipes,
  allProducts = [],
  currencySymbol = "₹",
  onClose,
  onEdit,
  onRestock,
}: {
  product: {
    id: string;
    name: string;
    selling_price: number;
    making_cost?: number;
    unit: string;
  } | null;
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
  allProducts?: Array<{ id: string; name: string }>;
  currencySymbol?: string;
  onClose: () => void;
  onEdit: () => void;
  onRestock?: (mat: ChannelMaterial) => void;
}) {
  if (!product) return null;

  const metrics = resolveProductInventoryMetrics({
    inventoryEnabled: true,
    product,
    materials,
    recipes,
  });
  const recipe = recipes.find((r) => r.product_id === product.id);
  const materialsById = new Map(materials.map((m) => [m.id, m]));
  const productsById = new Map(allProducts.map((p) => [p.id, p.name]));
  const linkedReady = metrics.linkedMaterialId
    ? materials.find((m) => m.id === metrics.linkedMaterialId)
    : undefined;

  const unitProfit = roundCurrency(product.selling_price - metrics.effectiveCost);
  const marginPct =
    product.selling_price > 0 ? Math.round((unitProfit / product.selling_price) * 100) : 0;
  const batchYield = recipe && recipe.batch_yield > 0 ? recipe.batch_yield : 1;

  // Map material_id -> names of other recipe products that share this material
  const sharedByMaterialId = new Map<string, string[]>();
  for (const other of recipes) {
    if (other.product_id === product.id || other.tracking_mode !== "recipe") continue;
    const otherName = productsById.get(other.product_id);
    if (!otherName) continue;
    for (const ing of other.ingredients || []) {
      if (!ing.material_id) continue;
      const list = sharedByMaterialId.get(ing.material_id) || [];
      if (!list.includes(otherName)) {
        list.push(otherName);
        sharedByMaterialId.set(ing.material_id, list);
      }
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[88vh] overflow-y-auto border border-slate-200 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200 inline-flex items-center gap-1">
                {metrics.trackingMode === "recipe" ? (
                  <>
                    <ChefHat size={11} />
                    <span>Recipe</span>
                  </>
                ) : metrics.trackingMode === "ready_stock" ? (
                  <>
                    <Package size={11} />
                    <span>Ready Stock</span>
                  </>
                ) : (
                  <>
                    <Eye size={11} />
                    <span>Cost Preview</span>
                  </>
                )}
              </span>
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
                  {metrics.trackingMode === "recipe"
                    ? formatProductStockBadge(metrics, { compact: true })
                    : `Stock: ${metrics.availableUnits ?? 0} ${product.unit}`}
                </span>
              )}
            </div>
            <h3 className="text-base font-black text-[#0F172A] mt-1.5 truncate">
              {product.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        {/* Price / Cost / Profit Grid */}
        <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase block">Selling</span>
            <span className="text-sm font-black text-[#0F172A]">
              {currencySymbol}{product.selling_price}
            </span>
          </div>
          <div className="border-l border-slate-200">
            <span className="text-[10px] font-bold text-slate-400 uppercase block">Cost</span>
            <span className="text-sm font-black text-blue-700">
              {currencySymbol}{metrics.effectiveCost}
            </span>
          </div>
          <div className="border-l border-slate-200">
            <span className="text-[10px] font-bold text-emerald-700 uppercase block">
              Profit ({marginPct}%)
            </span>
            <span className="text-sm font-black text-emerald-600">
              +{currencySymbol}{unitProfit}
            </span>
          </div>
        </div>

        {/* Mode-specific details */}
        {metrics.trackingMode === "recipe" && recipe ? (
          <div className="space-y-2.5">
            <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200/80 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-[#0F172A]">
                  Max ~{metrics.availableUnits ?? 0} {product.unit} (if exclusive)
                </span>
                {metrics.limitingMaterialName && (
                  <span className="text-[10.5px] font-bold text-blue-700">
                    Limited by {metrics.limitingMaterialName}
                  </span>
                )}
              </div>
              {(metrics.sharedIngredientCount ?? 0) > 0 && (
                <p className="text-[11px] font-medium text-slate-600 leading-snug">
                  Ingredients are shared with other recipes — actual output depends on what else you make.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between text-xs font-extrabold text-[#0F172A]">
              <span>Ingredients (1 Batch = {batchYield} {product.unit})</span>
              <span className="text-slate-500 font-bold">
                {recipe.ingredients.length} {recipe.ingredients.length === 1 ? "item" : "items"}
              </span>
            </div>
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 overflow-hidden">
              {recipe.ingredients.map((ing, idx) => {
                const mat = materialsById.get(ing.material_id);
                const batchCost = mat
                  ? roundCurrency(convertInventoryQty(ing.qty, ing.unit, mat.unit) * mat.cost_per_unit)
                  : 0;
                const perUnitCost = roundCurrency(batchCost / batchYield);
                const perUnitBase = mat ? convertInventoryQty(ing.qty, ing.unit, mat.unit) / batchYield : 0;
                const canMakeHere = mat && perUnitBase > 0
                  ? Math.floor((Math.max(0, mat.current_stock) + 1e-9) / perUnitBase)
                  : 0;
                const isOut = !mat || mat.current_stock <= 0 || (perUnitBase > 0 && canMakeHere <= 0);
                const isLow = Boolean(mat && !isOut && mat.current_stock <= mat.low_stock_level);
                const isLimiting = Boolean(mat && metrics.limitingMaterialName === mat.name);
                const sharedWith = mat ? sharedByMaterialId.get(mat.id) || [] : [];
                const sharedSummary =
                  sharedWith.length === 1
                    ? sharedWith[0]
                    : sharedWith.length > 1
                      ? `${sharedWith[0]} +${sharedWith.length - 1}`
                      : "";

                return (
                  <div
                    key={`${ing.material_id}-${idx}`}
                    className="p-2.5 bg-white flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-bold text-[#0F172A] truncate">
                          {mat ? mat.name : "Removed material"}
                        </p>
                        {isOut && (
                          <span className="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9.5px] font-black">
                            Out
                          </span>
                        )}
                        {isLow && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[9.5px] font-black">
                            Low
                          </span>
                        )}
                        {isLimiting && !isOut && (
                          <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[9.5px] font-bold">
                            Limiting
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-500">
                        {ing.qty} {ing.unit}
                        {mat ? ` · In stock: ${mat.current_stock} ${mat.unit}` : ""}
                      </p>
                      {sharedSummary && (
                        <p className="text-[10px] font-semibold text-amber-700 mt-0.5">
                          Shared with: {sharedSummary}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      <span className="font-black text-[#0F172A] tabular-nums block">
                        {currencySymbol}{perUnitCost}/{product.unit}
                      </span>
                      {batchYield > 1 && (
                        <span className="text-[10px] text-slate-400">
                          {currencySymbol}{batchCost}/batch
                        </span>
                      )}
                      {mat && (isOut || isLow) && onRestock && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onRestock(mat);
                          }}
                          className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[9.5px] font-extrabold cursor-pointer"
                        >
                          + Restock
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {(recipe.extra_charges || []).map((charge, idx) => {
                const perUnitCharge = roundCurrency(
                  Math.max(0, Number(charge.amount) || 0) / batchYield
                );
                return (
                  <div
                    key={`charge-${charge.label}-${idx}`}
                    className="p-2.5 bg-amber-50/40 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#0F172A] truncate">
                        {charge.label}
                      </p>
                      <p className="text-[10.5px] text-slate-500">
                        Additional charge (approx.)
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-black text-[#0F172A] tabular-nums block">
                        {currencySymbol}{perUnitCharge}/{product.unit}
                      </span>
                      {batchYield > 1 && (
                        <span className="text-[10px] text-slate-400">
                          {currencySymbol}{charge.amount}/batch
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : metrics.trackingMode === "ready_stock" && linkedReady ? (
          <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200/80 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="font-semibold text-slate-600">Available Ready Stock</span>
              <span className="font-black text-[#0F172A]">
                {linkedReady.current_stock} {linkedReady.unit}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold text-slate-600">Buying / Refill Cost</span>
              <span className="font-black text-blue-700">
                {currencySymbol}{linkedReady.cost_per_unit}/{linkedReady.unit}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold text-slate-600">Low Stock Alert At</span>
              <span className="font-bold text-slate-700">
                {linkedReady.low_stock_level} {linkedReady.unit}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-2xl p-3">
            No recipe or stock count set yet. Tap <strong>Edit Setup</strong> below to attach ingredients or ready stock.
          </p>
        )}

        <div className="flex gap-2 pt-1">
          {linkedReady && onRestock && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onRestock(linkedReady);
              }}
              className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 cursor-pointer"
            >
              + Restock
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit();
            }}
            className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-[#2563EB] hover:bg-blue-700 text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Edit3 size={13} />
            <span>Edit Setup</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function ChannelStockAlertsCard({
  bizId,
  channel,
  isInventoryOn,
  materials,
  recipes,
  products,
  currencySymbol = "₹",
  manageHref = "/b2b/products?tab=materials&filter=low",
  catalogHref = "/b2b/products",
}: {
  bizId: string;
  channel: InventoryChannel;
  isInventoryOn: boolean;
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
  products: Array<{
    id: string;
    name: string;
    unit?: string;
    making_cost?: number;
    is_active?: boolean;
  }>;
  currencySymbol?: string;
  manageHref?: string;
  catalogHref?: string;
}) {
  const [filterTab, setFilterTab] = useState<"all" | "materials" | "recipes">("all");
  const [restockTarget, setRestockTarget] = useState<ChannelMaterial | null>(null);

  const activeMaterials = useMemo(
    () => materials.filter((m) => m.is_active !== false),
    [materials]
  );
  const activeProducts = useMemo(
    () => products.filter((p) => p && p.is_active !== false),
    [products]
  );

  const { materialAlerts, recipeAlerts, outCount, lowCount } = useMemo(() => {
    const productById = new Map(activeProducts.map((p) => [p.id, p]));
    const matUsedIn = new Map<string, string[]>();

    for (const rec of recipes) {
      if (rec.tracking_mode !== "recipe") continue;
      const prod = productById.get(rec.product_id);
      if (!prod) continue;
      for (const ing of rec.ingredients || []) {
        const list = matUsedIn.get(ing.material_id) || [];
        if (!list.includes(prod.name)) list.push(prod.name);
        matUsedIn.set(ing.material_id, list);
      }
    }

    const matAlerts = activeMaterials
      .filter((m) => m.current_stock <= 0 || m.current_stock <= m.low_stock_level)
      .map((m) => ({
        material: m,
        severity: (m.current_stock <= 0 ? "out" : "low") as "out" | "low",
        usedIn: matUsedIn.get(m.id) || [],
      }))
      .sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === "out" ? -1 : 1;
        return a.material.current_stock - b.material.current_stock;
      });

    const matById = new Map(activeMaterials.map((m) => [m.id, m]));
    const recAlerts = activeProducts
      .map((prod) => {
        const metrics = resolveProductInventoryMetrics({
          inventoryEnabled: true,
          product: prod,
          materials: activeMaterials,
          recipes,
        });
        if (
          metrics.trackingMode !== "recipe" ||
          (metrics.stockStatus !== "out" && metrics.stockStatus !== "low")
        ) {
          return null;
        }
        const rec = recipes.find((r) => r.product_id === prod.id);
        const shortIngredients = (rec?.ingredients || [])
          .map((ing) => matById.get(ing.material_id))
          .filter(
            (m): m is ChannelMaterial =>
              Boolean(m && (m.current_stock <= 0 || m.current_stock <= m.low_stock_level))
          )
          .map((m) => m.name);

        return {
          product: prod,
          availableUnits: metrics.availableUnits ?? 0,
          severity: (metrics.stockStatus === "out" ? "out" : "low") as "out" | "low",
          shortIngredients,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.availableUnits - b.availableUnits);

    const out =
      matAlerts.filter((a) => a.severity === "out").length +
      recAlerts.filter((a) => a.severity === "out").length;
    const low =
      matAlerts.filter((a) => a.severity === "low").length +
      recAlerts.filter((a) => a.severity === "low").length;

    return {
      materialAlerts: matAlerts,
      recipeAlerts: recAlerts,
      outCount: out,
      lowCount: low,
    };
  }, [activeMaterials, activeProducts, recipes]);

  if (!isInventoryOn) return null;

  const totalAlerts = materialAlerts.length + recipeAlerts.length;

  // Healthy or unconfigured compact bar so the client sees the dedicated alert space is active
  if (totalAlerts === 0) {
    return (
      <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-emerald-200/90 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center shrink-0">
            <CheckCircle2 size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-extrabold text-[#0F172A] truncate">
              {activeMaterials.length > 0
                ? "Inventory & Ingredient Stock Healthy"
                : "Inventory Alerts Active — Add Materials to Monitor Stock"}
            </p>
            <p className="text-[11px] text-[#64748B] truncate">
              {activeMaterials.length > 0
                ? `All ${activeMaterials.length} raw materials & ready items are above low-stock alert levels.`
                : "Set low-stock thresholds on ingredients or ready items to see shortage alerts right here."}
            </p>
          </div>
        </div>
        <Link
          href={catalogHref}
          className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
        >
          <span>{activeMaterials.length > 0 ? "View Stock" : "Setup Stock"}</span>
          <ArrowRight size={13} />
        </Link>
      </div>
    );
  }

  const showMaterials = filterTab === "all" || filterTab === "materials";
  const showRecipes = filterTab === "all" || filterTab === "recipes";

  return (
    <>
      <div
        className={cn(
          "rounded-3xl bg-white border shadow-xs overflow-hidden",
          outCount > 0 ? "border-rose-200" : "border-amber-200"
        )}
      >
        {/* Top Alert Banner Header */}
        <div
          className={cn(
            "px-4 sm:px-5 py-3.5 border-b flex flex-col md:flex-row md:items-center justify-between gap-3",
            outCount > 0
              ? "bg-gradient-to-r from-rose-50/80 via-amber-50/40 to-white border-rose-100"
              : "bg-gradient-to-r from-amber-50/80 to-white border-amber-100"
          )}
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={cn(
                "w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border shadow-2xs",
                outCount > 0
                  ? "bg-rose-100 text-rose-700 border-rose-200"
                  : "bg-amber-100 text-amber-700 border-amber-200"
              )}
            >
              <AlertTriangle size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] tracking-tight">
                  Inventory &amp; Ingredient Alerts
                </h2>
                {outCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
                    {outCount} Out of Stock
                  </span>
                )}
                {lowCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                    {lowCount} Running Low
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Restock low ingredients directly below so recipes and dispatches stay accurate
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-slate-200">
              <button
                type="button"
                onClick={() => setFilterTab("all")}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer",
                  filterTab === "all"
                    ? "bg-[#0F172A] text-white"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                All ({totalAlerts})
              </button>
              <button
                type="button"
                onClick={() => setFilterTab("materials")}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer",
                  filterTab === "materials"
                    ? "bg-[#2563EB] text-white"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                Stock ({materialAlerts.length})
              </button>
              {recipeAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterTab("recipes")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer",
                    filterTab === "recipes"
                      ? "bg-[#2563EB] text-white"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Recipes ({recipeAlerts.length})
                </button>
              )}
            </div>

            <Link
              href={manageHref}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-[#2563EB] border border-blue-200 text-xs font-extrabold inline-flex items-center gap-1 shadow-2xs"
            >
              <span>Manage All</span>
              <ArrowRight size={13} />
            </Link>
          </div>
        </div>

        {/* Alert Cards Grid */}
        <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {showMaterials &&
            materialAlerts.map(({ material: m, severity, usedIn }) => (
              <div
                key={`mat-alert-${m.id}`}
                className={cn(
                  "p-3 rounded-2xl border flex items-center justify-between gap-2.5",
                  severity === "out"
                    ? "bg-rose-50/50 border-rose-200"
                    : "bg-amber-50/50 border-amber-200"
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-sm font-extrabold text-[#0F172A] truncate">
                      {m.name}
                    </span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded-md text-[10px] font-black border",
                        severity === "out"
                          ? "bg-rose-100 text-rose-800 border-rose-200"
                          : "bg-amber-100 text-amber-800 border-amber-200"
                      )}
                    >
                      {severity === "out"
                        ? `OUT: 0 ${m.unit}`
                        : `LOW: ${m.current_stock} ${m.unit}`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-0.5 truncate">
                    {m.kind === "ready_item" ? "Ready Stock" : m.kind === "packaging" ? "Packaging" : "Ingredient"}{" "}
                    · Alert ≤ {m.low_stock_level} {m.unit}
                    {usedIn.length > 0 ? ` · Used in ${usedIn.join(", ")}` : ""}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setRestockTarget(m)}
                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-extrabold cursor-pointer shrink-0 shadow-2xs"
                >
                  + Restock
                </button>
              </div>
            ))}

          {showRecipes &&
            recipeAlerts.map(({ product: prod, availableUnits, severity, shortIngredients }) => (
              <div
                key={`rec-alert-${prod.id}`}
                className={cn(
                  "p-3 rounded-2xl border flex items-center justify-between gap-2.5",
                  severity === "out"
                    ? "bg-rose-50/40 border-rose-200/90"
                    : "bg-amber-50/40 border-amber-200/90"
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <ChefHat
                      size={13}
                      className={severity === "out" ? "text-rose-600 shrink-0" : "text-amber-600 shrink-0"}
                    />
                    <span className="text-xs sm:text-sm font-extrabold text-[#0F172A] truncate">
                      {prod.name}
                    </span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded-md text-[10px] font-black border",
                        severity === "out"
                          ? "bg-rose-100 text-rose-800 border-rose-200"
                          : "bg-amber-100 text-amber-800 border-amber-200"
                      )}
                    >
                      Can make {availableUnits} {prod.unit || "pcs"}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-0.5 truncate">
                    {shortIngredients.length > 0
                      ? `Short on: ${shortIngredients.join(", ")}`
                      : "Recipe ingredients running low"}
                  </p>
                </div>

                <Link
                  href={manageHref}
                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-[11px] font-bold shrink-0 shadow-2xs"
                >
                  Fix
                </Link>
              </div>
            ))}
        </div>
      </div>

      <QuickRestockModal
        bizId={bizId}
        channel={channel}
        target={restockTarget}
        currencySymbol={currencySymbol}
        onClose={() => setRestockTarget(null)}
      />
    </>
  );
}
