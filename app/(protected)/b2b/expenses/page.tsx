"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import { SmartImportTriggerButton } from "@/components/smart-import/SmartImportTriggerButton";
import { cn } from "@/lib/utils/cn";
import { supabaseClient } from "@/lib/supabaseClient";
import { format } from "date-fns";
import {
  Receipt, Plus, Trash2, TrendingDown, DollarSign, Calendar,
  PieChart, Search, ArrowRight, ShoppingBag, Boxes, AlertTriangle
} from "lucide-react";
import { useB2BExpenses, useRecordExpenseMutation, useDeleteExpenseMutation } from "@/lib/hooks/useB2BData";
import { useChannelInventory, useChannelInventoryActions } from "@/lib/hooks/useChannelInventory";
import { type BakerExpense, EXPENSE_CATEGORIES, toLocalIsoDate } from "@/lib/utils/bakerUtils";

const INVENTORY_LINKED_CATEGORIES = new Set(["Raw Materials & Supplies", "Packaging & Boxes"]);

function isInventorySyncedExpense(exp: BakerExpense): boolean {
  return (
    String(exp.id || "").startsWith("exp-inv-") ||
    String(exp.notes || "").toLowerCase().includes("b2b inventory")
  );
}

export default function BakerExpensesPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const bizId = business?.id || "default";

  // Authoritative cloud expenses & B2B inventory via TanStack Query
  const { data: cloudExpenses } = useB2BExpenses(bizId);
  const { data: b2bInv } = useChannelInventory(bizId, "b2b");
  const invActions = useChannelInventoryActions(bizId, "b2b");
  const recordExpenseMutation = useRecordExpenseMutation(bizId);
  const deleteExpenseMutation = useDeleteExpenseMutation(bizId);

  const isInventoryOn = Boolean(
    b2bInv?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2b_inventory_enabled") : false)
  );
  const activeMaterials = useMemo(
    () => (b2bInv?.materials || []).filter((m) => m.is_active !== false),
    [b2bInv?.materials]
  );
  const inventoryStockValue = useMemo(
    () =>
      Math.round(
        activeMaterials.reduce(
          (sum, m) => sum + Math.max(0, Number(m.current_stock) || 0) * Math.max(0, Number(m.cost_per_unit) || 0),
          0
        )
      ),
    [activeMaterials]
  );
  const totalWastageLoss = useMemo(
    () =>
      Math.round(
        (b2bInv?.wasteLogs || []).reduce((sum, w) => sum + Math.max(0, Number(w?.cost_loss) || 0), 0)
      ),
    [b2bInv?.wasteLogs]
  );

  const [expenses, setExpenses] = useState<BakerExpense[]>(() => {
    if (Array.isArray(cloudExpenses) && cloudExpenses.length > 0) return cloudExpenses;
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const stored = localStorage.getItem(`bftone_baker_expenses_${bizId}`);
        if (stored) return JSON.parse(stored);
      } catch {}
    }
    return [];
  });

  // Materials already in stock that do not yet have an inventory expense entry
  const unsyncedMaterials = useMemo(() => {
    if (!isInventoryOn) return [];
    const loggedNames = new Set(
      expenses
        .filter(isInventorySyncedExpense)
        .map((e) => e.name.toLowerCase())
    );
    return activeMaterials.filter((m) => {
      const val = Math.round((Number(m.current_stock) || 0) * (Number(m.cost_per_unit) || 0));
      if (val <= 0) return false;
      const matKey = m.name.trim().toLowerCase();
      for (const logged of loggedNames) {
        if (logged.includes(matKey)) return false;
      }
      return true;
    });
  }, [isInventoryOn, activeMaterials, expenses]);

  const unsyncedMaterialsValue = useMemo(
    () =>
      Math.round(
        unsyncedMaterials.reduce(
          (sum, m) => sum + (Number(m.current_stock) || 0) * (Number(m.cost_per_unit) || 0),
          0
        )
      ),
    [unsyncedMaterials]
  );

  const [isSyncingStock, setIsSyncingStock] = useState(false);

  const handleSyncExistingInventory = async () => {
    if (unsyncedMaterials.length === 0 || isSyncingStock) return;
    setIsSyncingStock(true);
    try {
      const todayDisplay = format(new Date(), "MMM dd, yyyy");
      const todayIso = toLocalIsoDate(new Date());
      const created: BakerExpense[] = unsyncedMaterials.map((m, idx) => ({
        id: `exp-inv-${Date.now()}-${idx}`,
        name: `Opening Stock: ${m.name} (${m.current_stock} ${m.unit})`,
        amount: Math.round((Number(m.current_stock) || 0) * (Number(m.cost_per_unit) || 0) * 100) / 100,
        category: m.kind === "packaging" ? "Packaging & Boxes" : "Raw Materials & Supplies",
        date: todayDisplay,
        notes: "Synced from existing B2B Inventory stock",
      }));

      const updated = [...created, ...expenses];
      saveExpenses(updated);

      await Promise.all(
        created.map((exp) =>
          recordExpenseMutation.mutateAsync({ ...exp, dateIso: todayIso }).catch((err) => {
            console.warn("Sync stock expense note:", err);
          })
        )
      );

      toast({
        title: "Inventory Synced to Expenses! 🧾",
        description: `Logged ${created.length} material${created.length === 1 ? "" : "s"} (₹${unsyncedMaterialsValue.toLocaleString("en-IN")}) in Operating Expenses.`,
      });
    } finally {
      setIsSyncingStock(false);
    }
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form State
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string>("Raw Materials & Supplies");
  const [notes, setNotes] = useState("");
  const [linkedMaterialId, setLinkedMaterialId] = useState<string>("");
  const [linkedQty, setLinkedQty] = useState<string>("");

  const linkedMaterial = useMemo(
    () => activeMaterials.find((m) => m.id === linkedMaterialId) || null,
    [activeMaterials, linkedMaterialId]
  );

  // Synchronize cloud expenses from TanStack Query
  useEffect(() => {
    if (cloudExpenses && Array.isArray(cloudExpenses)) {
      setExpenses(cloudExpenses);
      try {
        localStorage.setItem(`bftone_baker_expenses_${bizId}`, JSON.stringify(cloudExpenses));
      } catch {}
    }
  }, [cloudExpenses, bizId]);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(`bftone_baker_expenses_${bizId}`);
      if (stored) {
        setExpenses(JSON.parse(stored));
      }
    } catch {}
  }, [bizId, business?.id]);

  const saveExpenses = (updated: BakerExpense[]) => {
    setExpenses(updated);
    try {
      localStorage.setItem(`bftone_baker_expenses_${bizId}`, JSON.stringify(updated));
    } catch {}
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amount);
    if (!name.trim() || isNaN(amt) || amt <= 0) {
      toast({ title: "Validation Error", description: "Please enter item name and valid amount.", variant: "error" });
      return;
    }

    const addedQty = Number(linkedQty);
    const shouldRestockMaterial = Boolean(
      isInventoryOn &&
        INVENTORY_LINKED_CATEGORIES.has(category) &&
        linkedMaterial &&
        Number.isFinite(addedQty) &&
        addedQty > 0
    );

    const newExp: BakerExpense = {
      id: shouldRestockMaterial ? `exp-inv-${Date.now()}` : `exp-${Date.now()}`,
      name: name.trim(),
      amount: amt,
      category,
      date: format(new Date(), "MMM dd, yyyy"),
      notes: shouldRestockMaterial && linkedMaterial
        ? [notes.trim(), `Restocked +${addedQty} ${linkedMaterial.unit} in B2B Inventory`].filter(Boolean).join(" · ")
        : notes.trim(),
    };

    const updated = [newExp, ...expenses];
    saveExpenses(updated);

    // Asynchronously persist to Supabase via TanStack mutation (with exact local ISO date)
    recordExpenseMutation.mutateAsync({ ...newExp, dateIso: toLocalIsoDate(new Date()) }).catch((err) => {
      console.warn("Cloud expense note:", err);
    });

    // Optional 1-click inventory restock (record_expense: false prevents duplicate expense row!)
    if (shouldRestockMaterial && linkedMaterial) {
      invActions.restockMaterial
        .mutateAsync({
          material_id: linkedMaterial.id,
          added_qty: addedQty,
          total_bill: amt,
          record_expense: false,
        })
        .catch((err) => {
          console.warn("Linked restock note:", err);
          toast({
            title: "Stock sync warning",
            description: "Expense saved, but inventory stock could not be updated.",
            variant: "error",
          });
        });
    }

    setIsModalOpen(false);
    setName("");
    setAmount("");
    setNotes("");
    setLinkedMaterialId("");
    setLinkedQty("");
    toast({
      title: shouldRestockMaterial ? "Expense & Stock Updated! 🧾" : "Expense Logged! 🧾",
      description: shouldRestockMaterial && linkedMaterial
        ? `₹${amt} logged & +${addedQty} ${linkedMaterial.unit} added to ${linkedMaterial.name}`
        : `₹${amt} logged for ${newExp.name}`,
    });
  };

  const handleDeleteExpense = (id: string, expName: string) => {
    const prev = expenses;
    const updated = expenses.filter((e) => e.id !== id);
    saveExpenses(updated);
    deleteExpenseMutation.mutateAsync(id).catch((err) => {
      saveExpenses(prev);
      toast({
        title: "Failed to delete expense",
        description: err?.message || "Could not reach server.",
        variant: "error",
      });
    });
    toast({ title: "Expense Deleted", description: `Removed ${expName}` });
  };

  // When Track Stock & Recipes is OFF, hide inventory-synced raw material expenses
  const visibleExpenses = useMemo(
    () => (isInventoryOn ? expenses : expenses.filter((e) => !isInventorySyncedExpense(e))),
    [expenses, isInventoryOn]
  );
  const hiddenInventoryExpensesCount = expenses.length - visibleExpenses.length;

  // Metrics (scoped to visibleExpenses so OFF inventory costs are cleanly hidden)
  const totalExpenses = visibleExpenses.reduce((acc, e) => acc + e.amount, 0);
  const topCategory = useMemo(() => {
    if (visibleExpenses.length === 0) return "None";
    const counts: Record<string, number> = {};
    visibleExpenses.forEach((e) => {
      counts[e.category] = (counts[e.category] || 0) + e.amount;
    });
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return sorted[0] ? sorted[0][0] : "None";
  }, [visibleExpenses]);

  const filteredExpenses = visibleExpenses.filter(
    (e) =>
      e.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.category.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleTurnOnInventory = async () => {
    try {
      await invActions.toggleMode.mutateAsync(true);
      toast({
        title: "Products & Inventory Turned ON",
        description: "Raw material purchases, stock sync & recipe tracking are now active.",
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Could not enable inventory",
        description: err?.message || "Please try enabling it from Products & Inventory.",
        variant: "error",
      });
    }
  };

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-6">
      {/* Top Header Card - docks cleanly below AppShell mobile header on mobile */}
      <div className="sticky top-14 md:top-0 z-20 w-full px-1 sm:px-2 md:px-0 bg-[#F8FAFC] pt-1.5 sm:pt-2 md:pt-3 pb-2.5 sm:pb-3 transition-all">
        <div className="w-full px-3.5 sm:px-5 py-3 sm:py-3.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 bg-white rounded-3xl border border-[#E2E8F0] shadow-xs">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center font-bold text-lg sm:text-xl shadow-2xs shrink-0">
              💸
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-xl font-extrabold text-[#0F172A] tracking-tight">Operating Expenses</h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 shrink-0 whitespace-nowrap">
                  {visibleExpenses.length} Entries
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#64748B] hidden sm:block mt-0.5">Log raw materials, supplies, packaging, utilities &amp; operational costs</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/b2b/reports"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition-all flex items-center gap-1.5 shadow-2xs shrink-0 whitespace-nowrap"
            >
              <span>View Net Profit</span>
              <ArrowRight size={13} className="shrink-0" />
            </Link>
            <SmartImportTriggerButton
              segment="expenses"
              channel="b2b"
              label="Import"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[10px] sm:text-xs"
            />
            <button
              onClick={() => setIsModalOpen(true)}
              className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-extrabold bg-[#2563EB] hover:bg-blue-700 text-white transition-all shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus size={14} className="shrink-0" />
              <span>Log Expense</span>
            </button>
          </div>
        </div>
      </div>

      <div className="w-full px-1 sm:px-2 md:px-0 pt-1 pb-6 space-y-5 sm:space-y-6">
        {/* Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Total Operating Costs</p>
              <h3 className="text-2xl font-black text-[#0F172A] mt-0.5">₹{totalExpenses.toLocaleString("en-IN")}</h3>
              <p className="text-xs text-rose-600 font-semibold mt-1">Deducted from gross sales</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
              <Receipt size={20} />
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Top Category</p>
              <h3 className="text-base font-black text-[#0F172A] mt-0.5 truncate max-w-[170px]" title={topCategory}>{topCategory}</h3>
              <p className="text-xs text-[#64748B] font-semibold mt-1">Primary expense driver</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <ShoppingBag size={20} />
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Recent Expense</p>
              <h3 className="text-base font-black text-[#0F172A] mt-0.5 truncate max-w-[170px]" title={visibleExpenses[0]?.name}>
                {visibleExpenses[0]?.name || "None"}
              </h3>
              <p className="text-xs text-rose-600 font-bold mt-1">₹{visibleExpenses[0]?.amount || 0}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
              <TrendingDown size={20} />
            </div>
          </div>
        </div>

        {/* Inventory Connection Strip: Live Sync when ON, Crisp Callout when OFF */}
        {isInventoryOn ? (
          <div className="bg-gradient-to-r from-blue-50/90 via-indigo-50/60 to-white border border-blue-200/80 rounded-2xl p-3.5 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Boxes size={16} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-slate-900">
                    Connected to Products &amp; Inventory
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                    Live Sync
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span>
                    <strong className="text-slate-900">{activeMaterials.length}</strong> material{activeMaterials.length === 1 ? "" : "s"}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    Stock Value: <strong className="text-slate-900 tabular-nums">₹{inventoryStockValue.toLocaleString("en-IN")}</strong>
                  </span>
                  {totalWastageLoss > 0 && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="inline-flex items-center gap-1 text-amber-800 font-bold tabular-nums">
                        <AlertTriangle size={10.5} className="text-amber-600" aria-hidden="true" />
                        Wastage: ₹{totalWastageLoss.toLocaleString("en-IN")}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0 self-start sm:self-center">
              {unsyncedMaterials.length > 0 && unsyncedMaterialsValue > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSyncExistingInventory()}
                  disabled={isSyncingStock}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-blue-600 hover:bg-blue-700 text-white transition-all inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-2xs disabled:opacity-60"
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>
                    {isSyncingStock
                      ? "Syncing..."
                      : `Sync Stock to Table (₹${unsyncedMaterialsValue.toLocaleString("en-IN")})`}
                  </span>
                </button>
              )}
              <Link
                href="/b2b/products?tab=materials"
                className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 transition-all inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Open Raw Materials</span>
                <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="bg-amber-50/75 border border-amber-200/90 rounded-2xl p-3.5 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
                <Boxes size={16} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-slate-900">
                    Inventory &amp; Recipe Tracking is Off
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-black bg-amber-100 text-amber-800 border border-amber-300/80">
                    Off
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  Raw material purchases, stock sync &amp; wastage are hidden until enabled
                  {hiddenInventoryExpensesCount > 0 && (
                    <span className="font-bold text-amber-900">
                      {" "}· {hiddenInventoryExpensesCount} saved item{hiddenInventoryExpensesCount === 1 ? "" : "s"} hidden
                    </span>
                  )}
                  .
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
              <button
                type="button"
                onClick={() => void handleTurnOnInventory()}
                disabled={invActions.toggleMode.isPending}
                className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-slate-900 hover:bg-slate-800 text-white transition-all inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-2xs disabled:opacity-60"
              >
                <span>{invActions.toggleMode.isPending ? "Turning On..." : "Turn On Inventory"}</span>
                <ArrowRight size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-3xl border border-[#E2E8F0] shadow-xs">
          <div className="relative flex-1 max-w-md">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search expenses, supplies or categories..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 rounded-xl text-xs bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
            />
          </div>
          <span className="text-xs text-[#64748B] font-semibold">
            Showing <strong className="text-[#0F172A]">{filteredExpenses.length}</strong> items
          </span>
        </div>

        {/* MOBILE VIEW: Vertical Card Feed (Zero horizontal scrolling; matching other B2B tables) */}
        <div className="lg:hidden space-y-3">
          {filteredExpenses.map((exp) => (
            <div
              key={exp.id}
              className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs space-y-3 transition-all"
            >
              {/* Top Row: Icon, Name, Notes, and Delete Action */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200/80 flex items-center justify-center text-rose-700 font-bold shrink-0 shadow-2xs">
                    <Receipt size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-extrabold text-sm text-[#0F172A] leading-snug break-words">
                        {exp.name}
                      </h4>
                      {isInventorySyncedExpense(exp) && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                          <Boxes size={9.5} aria-hidden="true" />
                          Inventory
                        </span>
                      )}
                    </div>
                    {exp.notes && (
                      <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                        {exp.notes}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteExpense(exp.id, exp.name)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200/60 transition-all cursor-pointer shrink-0"
                  title="Delete Expense"
                >
                  <Trash2 size={14} />
                </button>
              </div>

              {/* 3-Stat Financial Grid (Category, Date, Amount) */}
              <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/60 text-center">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Category</span>
                  <span className="text-xs font-extrabold text-slate-700 mt-0.5 block truncate" title={exp.category}>
                    {exp.category}
                  </span>
                </div>
                <div className="min-w-0 border-l border-slate-200">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Date</span>
                  <span className="text-xs font-semibold text-slate-600 mt-0.5 block truncate">{exp.date}</span>
                </div>
                <div className="min-w-0 border-l border-slate-200">
                  <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider block truncate">Amount</span>
                  <span className="text-xs font-black text-rose-600 mt-0.5 block truncate">
                    -₹{exp.amount.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            </div>
          ))}

          {filteredExpenses.length === 0 && (
            <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center text-[#64748B]">
              <p className="font-bold text-sm">No expenses found.</p>
              <p className="text-xs text-slate-400 mt-1">Click &ldquo;+ Log Expense&rdquo; to record business &amp; supply expenses.</p>
            </div>
          )}
        </div>

        {/* DESKTOP VIEW: Responsive Table (Visible on lg and larger) */}
        <div className="hidden lg:block bg-white rounded-3xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="w-full">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                  <th className="py-3 px-3 xl:px-4">Item / Description</th>
                  <th className="py-3 px-3 xl:px-4">Category</th>
                  <th className="py-3 px-3 xl:px-4">Date</th>
                  <th className="py-3 px-3 xl:px-4">Amount (₹)</th>
                  <th className="py-3 px-3 xl:px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-xs font-semibold text-[#0F172A]">
                {filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700 font-bold shrink-0">
                          <Receipt size={15} />
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-extrabold text-[#0F172A]">{exp.name}</p>
                            {isInventorySyncedExpense(exp) && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                <Boxes size={9.5} aria-hidden="true" />
                                Inventory
                              </span>
                            )}
                          </div>
                          {exp.notes && <p className="text-[10px] text-slate-400">{exp.notes}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200">
                        {exp.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-[#64748B] font-medium">{exp.date}</td>
                    <td className="py-3.5 px-4 font-black text-rose-600 text-base">
                      -₹{exp.amount.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(exp.id, exp.name)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredExpenses.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-[#64748B]">
                      <p className="font-bold text-sm">No expenses found.</p>
                      <p className="text-xs text-slate-400 mt-1">Click &ldquo;+ Log Expense&rdquo; to record business &amp; supply expenses.</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Add Expense Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="font-extrabold text-base text-[#0F172A]">Log Operating Expense</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddExpense} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">Item Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Raw Material Batch / Packaging Supplies"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">Total Bill Amount (₹) *</label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  required
                  placeholder="e.g. 2400"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-base font-black text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value as any);
                    if (!INVENTORY_LINKED_CATEGORIES.has(e.target.value)) {
                      setLinkedMaterialId("");
                      setLinkedQty("");
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Optional 1-Click Restock Link (when B2B Inventory is ON) */}
              {isInventoryOn && INVENTORY_LINKED_CATEGORIES.has(category) && activeMaterials.length > 0 && (
                <div className="rounded-2xl bg-blue-50/70 border border-blue-200/80 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-blue-900">
                    <Boxes size={12.5} className="text-blue-600 shrink-0" aria-hidden="true" />
                    <span>Also Restock Inventory (Optional)</span>
                  </div>
                  <select
                    value={linkedMaterialId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setLinkedMaterialId(nextId);
                      const picked = activeMaterials.find((m) => m.id === nextId);
                      if (picked && !name.trim()) {
                        setName(`Restock: ${picked.name}`);
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-blue-200 bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Don&apos;t link to stock</option>
                    {activeMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.current_stock} {m.unit} in stock)
                      </option>
                    ))}
                  </select>
                  {linkedMaterial && (
                    <div>
                      <label className="text-[10.5px] font-bold text-blue-900 block mb-0.5">
                        Quantity Bought ({linkedMaterial.unit})
                      </label>
                      <input
                        type="number"
                        min="0.001"
                        step="any"
                        placeholder={`e.g. 10 (${linkedMaterial.unit})`}
                        value={linkedQty}
                        onChange={(e) => setLinkedQty(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-blue-200 bg-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">Notes</label>
                <input
                  type="text"
                  placeholder="Vendor name or bill receipt"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl text-xs font-extrabold text-white bg-blue-600"
                >
                  Save Expense
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
