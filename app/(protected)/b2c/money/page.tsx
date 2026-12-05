"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import {
  useB2CWorkspace,
  useDeleteB2CExpenseMutation,
  useRecordB2CExpenseMutation,
} from "@/lib/hooks/useB2CData";
import { useChannelInventory } from "@/lib/hooks/useChannelInventory";
import { resolveProductInventoryMetrics } from "@/lib/services/channelInventoryEngine";
import {
  buildB2CReportCsv,
  buildB2CWhatsappSummaryText,
  computeB2CPeriodAnalytics,
  formatDisplayDate,
  formatMonthLabel,
  resolveB2CDateRange,
  shiftIsoDate,
  toLocalDateIso,
  type B2CPeriodMode,
} from "@/lib/services/b2cAnalytics";
import { generateB2CDeliveryWhatsApp } from "@/lib/utils/b2cWhatsapp";
import { computeCustomerKhataMap } from "@/lib/services/b2cEngine";
import { cn } from "@/lib/utils/cn";
import {
  TrendingUp,
  Receipt,
  Plus,
  X,
  Loader2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  MessageCircle,
  Package,
  MapPin,
  Search,
  Trash2,
  RotateCcw,
  Wallet,
  ArrowUpRight,
} from "lucide-react";

const QUICK_EXPENSE_CHIPS = [
  { label: "Petrol / Fuel", category: "Fuel & Delivery" },
  { label: "Water Refill", category: "Stock & Refill" },
  { label: "Vegetables / Groceries", category: "Raw Food" },
  { label: "Packaging / Covers", category: "Packaging" },
  { label: "Delivery Helper Wage", category: "Helper" },
];

type DetailTab = "log" | "profit" | "customers" | "expenses";
type DeliveryFilter = "all" | "paid" | "khata" | "walk-in";

export default function B2CMoneyPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";
  const businessName = business?.name || "CounterCub B2C";

  const { data: workspace } = useB2CWorkspace(bizId);
  const { data: b2cInv } = useChannelInventory(bizId, "b2c");
  const isInventoryOn = Boolean(
    b2cInv?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2c_inventory_enabled") : false)
  );
  const recordExpense = useRecordB2CExpenseMutation(bizId);
  const deleteExpense = useDeleteB2CExpenseMutation(bizId);

  const todayIso = useMemo(() => toLocalDateIso(), []);
  const yesterdayIso = useMemo(() => shiftIsoDate(todayIso, -1), [todayIso]);

  const [period, setPeriod] = useState<B2CPeriodMode>("month");
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedMonth, setSelectedMonth] = useState<string>(todayIso.slice(0, 7));
  const [selectedYear, setSelectedYear] = useState<string>(todayIso.slice(0, 4));
  const [customStart, setCustomStart] = useState<string>(shiftIsoDate(todayIso, -6));
  const [customEnd, setCustomEnd] = useState<string>(todayIso);

  const [activeTab, setActiveTab] = useState<DetailTab>("profit");
  const [logSearch, setLogSearch] = useState("");
  const [logFilter, setLogFilter] = useState<DeliveryFilter>("all");
  const [custSearch, setCustSearch] = useState("");

  // Expense Modal
  const [isExpenseOpen, setIsExpenseOpen] = useState(false);
  const [expName, setExpName] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expCategory, setExpCategory] = useState("Fuel & Delivery");
  const [expDate, setExpDate] = useState(todayIso);

  const customers = workspace?.customers || [];
  const products = workspace?.products || [];
  const deliveries = workspace?.deliveries || [];
  const payments = workspace?.payments || [];
  const expenses = workspace?.expenses || [];

  const range = useMemo(
    () =>
      resolveB2CDateRange({
        mode: period,
        selectedDate,
        selectedMonth,
        selectedYear,
        customStart,
        customEnd,
      }),
    [period, selectedDate, selectedMonth, selectedYear, customStart, customEnd]
  );

  const costOverridesByProductId = useMemo(() => {
    if (!isInventoryOn) return undefined;
    const materials = b2cInv?.materials || [];
    const recipes = b2cInv?.recipes || [];
    const map: Record<string, number> = {};
    for (const p of products) {
      const metrics = resolveProductInventoryMetrics({
        inventoryEnabled: true,
        product: p,
        materials,
        recipes,
      });
      if (metrics.source !== "manual") {
        map[p.id] = metrics.effectiveCost;
      }
    }
    return map;
  }, [isInventoryOn, b2cInv?.materials, b2cInv?.recipes, products]);

  const analytics = useMemo(
    () =>
      computeB2CPeriodAnalytics({
        deliveries,
        payments,
        expenses,
        products,
        customers,
        range,
        mode: period,
        costOverridesByProductId,
        wasteLogs: isInventoryOn ? b2cInv?.wasteLogs || [] : [],
      }),
    [
      deliveries,
      payments,
      expenses,
      products,
      customers,
      range,
      period,
      costOverridesByProductId,
      isInventoryOn,
      b2cInv?.wasteLogs,
    ]
  );

  const customerMap = useMemo(() => {
    const map = new Map(customers.map((c) => [c.id, c]));
    return map;
  }, [customers]);

  const khataMap = useMemo(() => computeCustomerKhataMap(deliveries), [deliveries]);

  const filteredLogDeliveries = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return analytics.filteredDeliveries.filter((d) => {
      if (logFilter === "paid" && d.status !== "paid") return false;
      if (logFilter === "khata" && d.balance_due <= 0) return false;
      if (logFilter === "walk-in" && d.client_id !== "walk-in") return false;
      if (!q) return true;
      const itemsText = (d.items || []).map((it) => it.name).join(" ").toLowerCase();
      return (
        (d.client_name || "").toLowerCase().includes(q) ||
        (d.slip_number || "").toLowerCase().includes(q) ||
        (d.b2c_meta?.flat_no || "").toLowerCase().includes(q) ||
        (d.b2c_meta?.area_zone || "").toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [analytics.filteredDeliveries, logSearch, logFilter]);

  const filteredCustomerRanking = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return analytics.customerBreakdown;
    return analytics.customerBreakdown.filter(
      (c) =>
        c.clientName.toLowerCase().includes(q) ||
        c.flatNo.toLowerCase().includes(q) ||
        c.areaZone.toLowerCase().includes(q)
    );
  }, [analytics.customerBreakdown, custSearch]);

  const handleSelectPeriod = (next: B2CPeriodMode) => {
    setPeriod(next);
    if (next === "today" || next === "date") {
      setActiveTab("log");
    } else if (next === "month" || next === "year") {
      setActiveTab("profit");
    }
  };

  const stepMonth = (delta: number) => {
    const [y, m] = selectedMonth.split("-").map(Number);
    const dt = new Date(y || Number(todayIso.slice(0, 4)), (m || 1) - 1 + delta, 1);
    setSelectedMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`);
  };

  const openExpenseModal = () => {
    setExpDate(period === "date" ? selectedDate : todayIso);
    setIsExpenseOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!expName.trim() || !Number.isFinite(amt) || amt <= 0) {
      toast({ title: "Enter expense name and amount", variant: "error" });
      return;
    }
    try {
      const res = await recordExpense.mutateAsync({
        name: expName.trim(),
        amount: amt,
        category: expCategory,
        date: expDate || todayIso,
      });
      toast({
        title: res?.offline ? "Expense Saved Offline" : "Expense Saved",
        description: `${sym}${amt} logged for ${formatDisplayDate(expDate || todayIso)}.`,
        variant: "success",
      });
      setExpName("");
      setExpAmount("");
      setIsExpenseOpen(false);
    } catch (err: any) {
      toast({ title: "Failed to save expense", description: err?.message, variant: "error" });
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      await deleteExpense.mutateAsync(id);
      toast({ title: "Expense Deleted", variant: "info" });
    } catch (err: any) {
      toast({ title: "Delete failed", description: err?.message, variant: "error" });
    }
  };

  const handleDownloadCsv = () => {
    const csv = buildB2CReportCsv({
      businessName,
      currencySymbol: sym,
      analytics,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `b2c-sales-profit-${analytics.range.startDate}-to-${analytics.range.endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast({ title: "CSV Downloaded", variant: "success" });
  };

  const handleShareWhatsappSummary = () => {
    const text = buildB2CWhatsappSummaryText({
      businessName,
      currencySymbol: sym,
      analytics,
    });
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, "_blank");
  };

  const fmt = (n: number) => Math.round(n).toLocaleString("en-IN");

  return (
    <div className="space-y-4 pb-6">
      {/* 1. Header + Export Actions */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="text-lg font-black text-[#0F172A] tracking-tight leading-tight">
            Sales &amp; Profit
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5 truncate">{analytics.range.label}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleShareWhatsappSummary}
            className="h-9 px-3 rounded-xl bg-[#EFF6FF] hover:bg-blue-100/80 active:scale-[0.98] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <MessageCircle size={13} aria-hidden="true" />
            <span>Share</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 active:scale-[0.98] border border-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Download size={13} aria-hidden="true" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* 2. 6-Mode Period Selector */}
      <div className="space-y-2">
        <div className="-mx-3 px-3 sm:mx-0 sm:px-0 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: "today", label: "Today" },
              { id: "date", label: "Pick Date" },
              { id: "7d", label: "7 Days" },
              { id: "month", label: "Month" },
              { id: "year", label: "Year" },
              { id: "custom", label: "Custom" },
            ] as Array<{ id: B2CPeriodMode; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectPeriod(item.id)}
              className={cn(
                "h-9 px-3 rounded-xl text-xs font-bold border whitespace-nowrap shrink-0 cursor-pointer transition",
                period === item.id
                  ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                  : "bg-white text-[#64748B] border-[#E2E8F0] hover:border-slate-300 hover:text-[#0F172A]"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Contextual Date / Month / Year / Custom Controls */}
        {period === "date" && (
          <div className="h-11 px-1.5 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftIsoDate(d, -1))}
              aria-label="Previous day"
              className="w-8 h-8 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-slate-600 flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 min-w-0 flex-1 justify-center">
              <input
                type="date"
                aria-label="Select sales date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-bold text-[#0F172A] bg-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
              />
              {selectedDate !== yesterdayIso && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(yesterdayIso)}
                  className="h-8 px-2.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-[#BFDBFE] text-[#1D4ED8] text-[11px] font-bold shrink-0 cursor-pointer transition"
                >
                  Yesterday
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftIsoDate(d, 1))}
              aria-label="Next day"
              className="w-8 h-8 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-slate-600 flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {period === "month" && (
          <div className="h-11 px-1.5 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Previous month"
              className="w-8 h-8 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-slate-600 flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F172A]">
              <Calendar size={14} className="text-[#2563EB]" aria-hidden="true" />
              <span>{formatMonthLabel(selectedMonth)}</span>
            </div>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="Next month"
              className="w-8 h-8 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-slate-600 flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {period === "year" && (
          <div className="h-11 px-1.5 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSelectedYear((y) => String((Number(y) || 2026) - 1))}
              aria-label="Previous year"
              className="w-8 h-8 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-slate-600 flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F172A]">
              <Calendar size={14} className="text-[#2563EB]" aria-hidden="true" />
              <span>Full Year {selectedYear}</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedYear((y) => String((Number(y) || 2026) + 1))}
              aria-label="Next year"
              className="w-8 h-8 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-slate-600 flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {period === "custom" && (
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-2.5 grid grid-cols-2 gap-2 shadow-2xs">
            <div>
              <label className="text-[10px] font-bold text-[#64748B] block mb-1 uppercase">
                From
              </label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => e.target.value && setCustomStart(e.target.value)}
                className="w-full h-9 px-2.5 rounded-xl border border-[#E2E8F0] text-xs font-bold bg-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-[#64748B] block mb-1 uppercase">
                To
              </label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => e.target.value && setCustomEnd(e.target.value)}
                className="w-full h-9 px-2.5 rounded-xl border border-[#E2E8F0] text-xs font-bold bg-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>
        )}
      </div>

      {/* 3. Hero Profit & Sales Card */}
      <div className="rounded-2xl bg-white border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="p-4 bg-linear-to-br from-[#EFF6FF]/75 via-white to-white border-b border-[#E2E8F0] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block">
              Net Take-Home Profit
            </span>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span
                className={cn(
                  "text-2xl sm:text-3xl font-black tracking-tight tabular-nums",
                  analytics.netProfit >= 0 ? "text-[#0F172A]" : "text-rose-600"
                )}
              >
                {analytics.netProfit < 0 ? "-" : ""}
                {sym}
                {fmt(Math.abs(analytics.netProfit))}
              </span>
              <span
                className={cn(
                  "text-[11px] font-extrabold px-2 py-0.5 rounded-md",
                  analytics.netMarginPct >= 0
                    ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]"
                    : "bg-rose-50 text-rose-700 border border-rose-200"
                )}
              >
                {analytics.netMarginPct}% margin
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
            <TrendingUp size={18} aria-hidden="true" />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 bg-white">
          <div className="p-3 min-w-0 border-r border-b sm:border-b-0 border-[#E2E8F0]">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] block truncate">
              Total Sales
            </span>
            <strong className="text-sm font-black text-[#0F172A] tabular-nums mt-0.5 block">
              {sym}
              {fmt(analytics.totalSales)}
            </strong>
            <span className="text-[11px] text-[#64748B] block">
              {analytics.deliveriesCount} drops
            </span>
          </div>
          <div className="p-3 min-w-0 border-b sm:border-b-0 sm:border-r border-[#E2E8F0]">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] block truncate">
              Units / Cans
            </span>
            <strong className="text-sm font-black text-[#2563EB] tabular-nums mt-0.5 block">
              {analytics.totalUnitsSold}
            </strong>
            <span className="text-[11px] text-[#64748B] block">
              {analytics.totalContainersReturned} empty ret.
            </span>
          </div>
          <div className="p-3 min-w-0 border-r border-[#E2E8F0]">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] block truncate">
              Cash + UPI In
            </span>
            <strong
              className={cn(
                "text-sm font-black tabular-nums mt-0.5 block",
                analytics.totalMoneyReceived > 0 ? "text-emerald-600" : "text-[#0F172A]"
              )}
            >
              {sym}
              {fmt(analytics.totalMoneyReceived)}
            </strong>
            <span className="text-[11px] text-[#64748B] block">
              {analytics.uniqueCustomersServed} customers
            </span>
          </div>
          <div className="p-3 min-w-0">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] block truncate">
              Pending Due
            </span>
            <Link
              href="/b2c/customers"
              className={cn(
                "font-black text-sm tabular-nums mt-0.5 inline-flex items-center gap-0.5 hover:underline",
                analytics.totalPendingInMarket > 0 ? "text-rose-600" : "text-[#0F172A]"
              )}
            >
              <span>
                {sym}
                {fmt(analytics.totalPendingInMarket)}
              </span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
            <span className="text-[11px] text-[#64748B] block">All-time pending</span>
          </div>
        </div>
      </div>

      {/* 4. Unified Cash / UPI / Making Cost / Expenses Card + Log Expense Footer */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="grid grid-cols-4 divide-x divide-[#E2E8F0] py-2.5">
          <div className="px-2.5 sm:px-3 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] truncate">
              Cash In
            </div>
            <div className="text-xs sm:text-sm font-black text-[#0F172A] mt-0.5 tabular-nums truncate">
              {sym}
              {fmt(analytics.totalCashIn)}
            </div>
          </div>
          <div className="px-2.5 sm:px-3 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] truncate">
              UPI In
            </div>
            <div
              className={cn(
                "text-xs sm:text-sm font-black mt-0.5 tabular-nums truncate",
                analytics.totalUpiIn > 0 ? "text-[#2563EB]" : "text-[#0F172A]"
              )}
            >
              {sym}
              {fmt(analytics.totalUpiIn)}
            </div>
          </div>
          <div className="px-2.5 sm:px-3 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] truncate">
              <span className="sm:hidden">Cost</span>
              <span className="hidden sm:inline">Making Cost</span>
            </div>
            <div className="text-xs sm:text-sm font-black text-[#0F172A] mt-0.5 tabular-nums truncate">
              {sym}
              {fmt(analytics.totalMakingCost)}
            </div>
          </div>
          <div className="px-2.5 sm:px-3 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] truncate">
              Expenses
            </div>
            <div
              className={cn(
                "text-xs sm:text-sm font-black mt-0.5 tabular-nums truncate",
                analytics.totalExpenses > 0 ? "text-rose-600" : "text-[#0F172A]"
              )}
            >
              {sym}
              {fmt(analytics.totalExpenses)}
            </div>
          </div>
        </div>

        <div className="border-t border-slate-100 bg-[#F8FAFC] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#64748B] truncate">
            Petrol, refill, helper, packaging...
          </span>
          <button
            type="button"
            onClick={openExpenseModal}
            className="h-8 px-3 rounded-lg bg-[#EFF6FF] hover:bg-blue-100/80 active:scale-[0.98] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <Plus size={13} aria-hidden="true" />
            <span>Log Expense</span>
          </button>
        </div>
      </div>

      {/* 5. 4 Interactive Analytics & Sales Register Tabs */}
      <div className="grid grid-cols-4 gap-1 bg-slate-100 border border-[#E2E8F0] p-1 rounded-xl text-xs font-bold">
        {[
          { id: "log", label: "Sales Log" },
          { id: "profit", label: "Profit" },
          { id: "customers", label: "Customers" },
          { id: "expenses", label: "Expenses" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as DetailTab)}
            className={cn(
              "h-9 px-1 rounded-lg cursor-pointer transition whitespace-nowrap truncate",
              activeTab === tab.id
                ? "bg-white text-[#2563EB] font-extrabold shadow-2xs"
                : "text-[#64748B] hover:text-[#0F172A]"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: SALES & PARTICULAR DATE LOG ("HOW MANY CANS & TO WHOM SOLD") */}
      {activeTab === "log" && (
        <div className="space-y-3">
          {/* Cans / Units Sold Summary Card */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-black text-[#0F172A] flex items-center gap-1.5">
                <Package size={15} className="text-[#2563EB]" />
                <span>Units / Cans Sold — {analytics.range.label}</span>
              </div>
              <span className="text-xs font-black text-[#2563EB] tabular-nums">
                {analytics.totalUnitsSold} total
              </span>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] grid grid-cols-3 divide-x divide-[#E2E8F0] py-2.5 text-center">
              <div className="px-2 min-w-0">
                <div className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wide">
                  Delivered
                </div>
                <div className="text-base font-black text-[#0F172A] tabular-nums mt-0.5">
                  {analytics.totalContainersDelivered || analytics.totalUnitsSold}
                </div>
              </div>
              <div className="px-2 min-w-0">
                <div className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wide">
                  Empty Ret.
                </div>
                <div className="text-base font-black text-[#2563EB] tabular-nums mt-0.5">
                  {analytics.totalContainersReturned}
                </div>
              </div>
              <div className="px-2 min-w-0">
                <div className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wide">
                  Drops
                </div>
                <div className="text-base font-black text-[#0F172A] tabular-nums mt-0.5">
                  {analytics.deliveriesCount}
                </div>
              </div>
            </div>

            {analytics.itemBreakdown.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {analytics.itemBreakdown.map((it) => (
                  <span
                    key={it.productId}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[11px] font-bold text-[#1E40AF]"
                  >
                    <span>{it.name}</span>
                    <span className="font-black text-[#2563EB]">
                      × {it.qtySold}
                    </span>
                    <span className="text-slate-500">
                      ({sym}
                      {fmt(it.revenue)})
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Search & Filter */}
          <div className="space-y-2">
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Search sales log"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search who bought (name, flat, item, area)..."
                className="w-full h-11 pl-10 pr-9 rounded-xl border border-[#E2E8F0] bg-white text-base sm:text-sm font-medium text-[#0F172A] placeholder:text-[13px] placeholder:font-normal placeholder:text-slate-400 shadow-2xs focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition"
              />
              {logSearch && (
                <button
                  type="button"
                  onClick={() => setLogSearch("")}
                  aria-label="Clear sales search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-600 flex items-center justify-center cursor-pointer"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="-mx-3 px-3 sm:mx-0 sm:px-0 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {(
                [
                  { id: "all", label: `All (${analytics.filteredDeliveries.length})` },
                  { id: "paid", label: "Paid" },
                  { id: "khata", label: "Pending Due" },
                  { id: "walk-in", label: "Walk-in" },
                ] as Array<{ id: DeliveryFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLogFilter(f.id)}
                  className={cn(
                    "h-8 px-3 rounded-xl text-[11px] font-bold border whitespace-nowrap shrink-0 cursor-pointer transition",
                    logFilter === f.id
                      ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                      : "bg-white text-[#64748B] border-[#E2E8F0] hover:border-slate-300 hover:text-[#0F172A]"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sold To Whom Cards */}
          {filteredLogDeliveries.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">No sales found for this selection</p>
              <p className="text-xs text-[#64748B]">
                Try picking another date or record a sale from Quick Sale.
              </p>
              <Link
                href="/b2c/sell"
                className="inline-flex h-10 px-4 items-center rounded-xl bg-[#2563EB] text-white text-xs font-extrabold"
              >
                + Record Quick Sale
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredLogDeliveries.map((d) => {
                const modeLabel = (d.b2c_meta?.payment_mode || d.status || "cash").toUpperCase();
                const cust = customerMap.get(d.client_id);
                const wa = generateB2CDeliveryWhatsApp({
                  delivery: d,
                  customer: cust,
                  totalPendingKhata:
                    d.client_id && d.client_id !== "walk-in"
                      ? (khataMap[d.client_id] ?? d.balance_due)
                      : d.balance_due,
                  business,
                });

                return (
                  <div
                    key={d.id}
                    className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-black text-[#0F172A] truncate">
                          {d.client_name}
                        </div>
                        <div className="text-[11px] text-[#64748B] truncate">
                          {formatDisplayDate(d.date)} · {d.slip_number}
                          {d.b2c_meta?.flat_no ? ` · ${d.b2c_meta.flat_no}` : ""}
                          {d.b2c_meta?.area_zone ? ` · ${d.b2c_meta.area_zone}` : ""}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "text-[10px] font-extrabold px-2 py-0.5 rounded-md shrink-0",
                          d.balance_due > 0
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]"
                        )}
                      >
                        {modeLabel}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-slate-700 bg-[#F8FAFC] border border-[#E2E8F0]/70 rounded-xl px-2.5 py-2 space-y-0.5">
                      {(d.items || []).map((it, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {it.name} × <strong>{it.qty}</strong>
                          </span>
                          <span className="tabular-nums font-bold">
                            {sym}
                            {fmt(it.amount)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                      <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                        {(d.b2c_meta?.containers_delivered > 0 ||
                          d.b2c_meta?.containers_returned > 0) && (
                          <span className="inline-flex items-center gap-1 font-bold text-[#2563EB]">
                            <RotateCcw size={11} aria-hidden="true" />+{d.b2c_meta.containers_delivered} / -
                            {d.b2c_meta.containers_returned}
                          </span>
                        )}
                        {d.balance_due > 0 ? (
                          <span className="font-extrabold text-rose-600">
                            Due {sym}
                            {fmt(d.balance_due)}
                          </span>
                        ) : (
                          <span className="font-bold text-emerald-600">
                            Paid {sym}
                            {fmt(d.paid_amount)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-[#0F172A] tabular-nums">
                          {sym}
                          {fmt(d.total_amount)}
                        </span>
                        <a
                          href={wa.waUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Send WhatsApp bill to ${d.client_name}`}
                          className="w-8 h-8 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-[#BFDBFE] text-[#1D4ED8] flex items-center justify-center transition"
                        >
                          <MessageCircle size={14} aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DETAILED PROFIT WATERFALL, YEAR/DAILY TREND, ITEM & AREA BREAKDOWN */}
      {activeTab === "profit" && (
        <div className="space-y-3.5">
          {/* Profit Waterfall */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-black text-[#0F172A] uppercase tracking-wider">
                Profit Breakdown
              </h2>
              <span className="text-[11px] font-bold text-[#64748B]">{analytics.range.label}</span>
            </div>

            {analytics.unconfiguredCostItemsCount > 0 && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#1E3A8A] font-semibold">
                  {analytics.unconfiguredCostItemsCount} sold item(s) have ₹0 making/refill cost.
                </span>
                <Link href="/b2c/products" className="font-black text-[#2563EB] shrink-0 underline">
                  Set Cost
                </Link>
              </div>
            )}

            <div className="space-y-2 text-xs pt-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-600">Gross Billed Sales</span>
                <span className="font-black text-[#0F172A] tabular-nums">
                  {sym}
                  {fmt(analytics.totalSales)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-600">(−) Item Making / Refill Cost</span>
                <span className="font-bold text-slate-700 tabular-nums">
                  − {sym}
                  {fmt(analytics.totalMakingCost)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                <span className="font-extrabold text-[#0F172A]">
                  (=) Gross Product Profit ({analytics.grossMarginPct}%)
                </span>
                <span className="font-black text-[#2563EB] tabular-nums">
                  {sym}
                  {fmt(analytics.grossProfit)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-600">(−) Operating Expenses</span>
                <span
                  className={cn(
                    "font-bold tabular-nums",
                    analytics.totalExpenses > 0 ? "text-rose-600" : "text-slate-500"
                  )}
                >
                  − {sym}
                  {fmt(analytics.totalExpenses)}
                </span>
              </div>
              {isInventoryOn && (
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-600">(−) Inventory Wastage / Spoilage</span>
                  <span
                    className={cn(
                      "font-bold tabular-nums",
                      analytics.totalWastageLoss > 0 ? "text-rose-600" : "text-slate-500"
                    )}
                  >
                    − {sym}
                    {fmt(analytics.totalWastageLoss)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between border-t-2 border-slate-200 pt-2.5 text-sm">
                <span className="font-black text-[#0F172A]">(=) Net Take-Home Profit</span>
                <span
                  className={cn(
                    "font-black tabular-nums",
                    analytics.netProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                  )}
                >
                  {analytics.netProfit < 0 ? "-" : ""}
                  {sym}
                  {fmt(Math.abs(analytics.netProfit))}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] grid grid-cols-2 divide-x divide-[#E2E8F0] py-2.5 text-xs">
              <div className="px-3 min-w-0">
                <span className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wide block truncate">
                  Pocket Cash Flow (Rec − Exp)
                </span>
                <strong className="text-sm font-black text-[#0F172A] tabular-nums mt-0.5 block">
                  {analytics.netCashFlowInHand < 0 ? "-" : ""}
                  {sym}
                  {fmt(Math.abs(analytics.netCashFlowInHand))}
                </strong>
              </div>
              <div className="px-3 min-w-0">
                <span className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wide block truncate">
                  Period Pending
                </span>
                <strong
                  className={cn(
                    "text-sm font-black tabular-nums mt-0.5 block",
                    analytics.khataBilledDue > 0 ? "text-rose-600" : "text-[#0F172A]"
                  )}
                >
                  {sym}
                  {fmt(analytics.khataBilledDue)}
                </strong>
              </div>
            </div>
          </div>

          {/* Yearly 12-Month or Daily Drill-Down Trend */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-black text-[#0F172A] uppercase tracking-wider">
                {period === "year" ? `Monthly Breakdown (${selectedYear})` : "Day-by-Day Sales & Profit"}
              </h2>
              <span className="text-[10px] font-bold text-[#2563EB]">
                {period === "year" ? "Tap month to open" : "Tap date to view buyers"}
              </span>
            </div>

            {analytics.trendBuckets.length === 0 ? (
              <p className="text-xs text-[#64748B] py-3 text-center">No activity in this period.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {analytics.trendBuckets.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => {
                      if (period === "year") {
                        setSelectedMonth(b.key);
                        setPeriod("month");
                      } else {
                        setSelectedDate(b.key);
                        setPeriod("date");
                        setActiveTab("log");
                      }
                    }}
                    className="w-full py-2.5 px-1.5 flex items-center justify-between gap-2 hover:bg-slate-50 rounded-xl text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#0F172A]">{b.label}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {b.unitsSold} units · {b.deliveriesCount} drops
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-[#0F172A] tabular-nums">
                        {sym}
                        {fmt(b.revenue)}
                      </div>
                      <div
                        className={cn(
                          "text-[11px] font-extrabold tabular-nums",
                          b.netProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                        )}
                      >
                        Profit {b.netProfit < 0 ? "-" : ""}
                        {sym}
                        {fmt(Math.abs(b.netProfit))}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Item-Wise Profit */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
            <h2 className="text-xs font-black text-[#0F172A] uppercase tracking-wider">
              Item-Wise Sales &amp; Profit
            </h2>
            {analytics.itemBreakdown.length === 0 ? (
              <p className="text-xs text-[#64748B] py-3 text-center">No items sold in this period.</p>
            ) : (
              <div className="space-y-2">
                {analytics.itemBreakdown.map((it) => (
                  <div
                    key={it.productId}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#0F172A] truncate">{it.name}</div>
                      <div className="text-[11px] text-[#64748B]">
                        Sold {it.qtySold} {it.unit} · Rate {sym}
                        {Math.round(it.avgRate)} / Cost {sym}
                        {Math.round(it.unitCost)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-[#0F172A] tabular-nums">
                        {sym}
                        {fmt(it.revenue)}
                      </div>
                      <div className="text-[11px] font-extrabold text-emerald-600 tabular-nums">
                        +{sym}
                        {fmt(it.grossProfit)} ({it.marginPct}%)
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Area / Route Breakdown */}
          {analytics.areaBreakdown.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
              <h2 className="text-xs font-black text-[#0F172A] uppercase tracking-wider flex items-center gap-1.5">
                <MapPin size={13} className="text-[#2563EB]" />
                <span>Area / Route Performance</span>
              </h2>
              <div className="divide-y divide-slate-100">
                {analytics.areaBreakdown.map((a) => (
                  <div key={a.areaZone} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#0F172A] truncate">{a.areaZone}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {a.customersCount} buyers · {a.unitsSold} units
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-[#0F172A] tabular-nums">
                        {sym}
                        {fmt(a.revenue)}
                      </div>
                      {a.unpaidInPeriod > 0 && (
                        <div className="text-[10px] font-bold text-rose-600">
                          Due {sym}
                          {fmt(a.unpaidInPeriod)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CUSTOMER-WISE BUYING & PROFIT RANKING */}
      {activeTab === "customers" && (
        <div className="space-y-3">
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search customer ranking"
              value={custSearch}
              onChange={(e) => setCustSearch(e.target.value)}
              placeholder="Search customer, flat or area..."
              className="w-full h-11 pl-10 pr-9 rounded-xl border border-[#E2E8F0] bg-white text-base sm:text-sm font-medium text-[#0F172A] placeholder:text-[13px] placeholder:font-normal placeholder:text-slate-400 shadow-2xs focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition"
            />
            {custSearch && (
              <button
                type="button"
                onClick={() => setCustSearch("")}
                aria-label="Clear customer search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          {filteredCustomerRanking.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 text-center text-xs text-[#64748B]">
              No customer purchases recorded in {analytics.range.label}.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredCustomerRanking.map((c, idx) => (
                <div
                  key={`${c.clientId}-${c.clientName}`}
                  className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-black flex items-center justify-center shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#0F172A] truncate">
                        {c.clientName}
                      </div>
                      <div className="text-[11px] text-[#64748B] truncate">
                        {c.flatNo ? `${c.flatNo} · ` : ""}
                        {c.areaZone} · {c.unitsBought} units ({c.deliveriesCount} drops)
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-black text-[#0F172A] tabular-nums">
                      {sym}
                      {fmt(c.revenue)}
                    </div>
                    <div className="text-[10px] font-bold text-emerald-600 tabular-nums">
                      Profit {sym}
                      {fmt(c.grossProfit)}
                    </div>
                    {c.unpaidInPeriod > 0 && (
                      <div className="text-[10px] font-bold text-rose-600 tabular-nums">
                        Due {sym}
                        {fmt(c.unpaidInPeriod)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: EXPENSES & COLLECTIONS */}
      {activeTab === "expenses" && (
        <div className="space-y-3.5">
          {/* Expense Category Split */}
          {analytics.expenseByCategory.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
              <h2 className="text-xs font-black text-[#0F172A] uppercase tracking-wider">
                Expense by Category
              </h2>
              <div className="space-y-2">
                {analytics.expenseByCategory.map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#0F172A]">
                        {cat.category} ({cat.count})
                      </span>
                      <span className="font-black text-[#0F172A] tabular-nums">
                        {sym}
                        {fmt(cat.amount)} ({cat.sharePct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-[#2563EB] rounded-full"
                        style={{ width: `${Math.min(100, Math.max(4, cat.sharePct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Expense History List */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-black text-[#0F172A] uppercase tracking-wider">
                Expense Ledger ({analytics.filteredExpenses.length})
              </h2>
              <button
                type="button"
                onClick={openExpenseModal}
                className="text-xs font-extrabold text-[#2563EB] cursor-pointer"
              >
                + Add Expense
              </button>
            </div>

            {analytics.filteredExpenses.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                No expenses logged in {analytics.range.label}.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {analytics.filteredExpenses.map((e: any) => (
                  <div key={e.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#0F172A] truncate">{e.name}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {formatDisplayDate(String(e.date || "").slice(0, 10))} ·{" "}
                        {e.category || "Other"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-black text-rose-600 tabular-nums">
                        −{sym}
                        {fmt(Number(e.amount) || 0)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(e.id)}
                        disabled={deleteExpense.isPending}
                        aria-label={`Delete expense ${e.name}`}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center transition cursor-pointer"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pending / Advance Payments Collected */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
            <h2 className="text-xs font-black text-[#0F172A] uppercase tracking-wider flex items-center gap-1.5">
              <Wallet size={13} className="text-[#2563EB]" aria-hidden="true" />
              <span>Pending &amp; Wallet Collections ({analytics.filteredPayments.length})</span>
            </h2>

            {analytics.filteredPayments.length === 0 ? (
              <p className="text-xs text-[#64748B] py-3 text-center">
                No pending collections or advance top-ups in {analytics.range.label}.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {analytics.filteredPayments.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#0F172A] truncate">
                        {p.client_name}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {formatDisplayDate(p.date)} ·{" "}
                        {p.type === "wallet_topup" ? "Advance Top-up" : "Pending Collection"} ·{" "}
                        {p.payment_method}
                      </div>
                    </div>
                    <span className="text-xs font-black text-emerald-600 tabular-nums shrink-0">
                      +{sym}
                      {fmt(p.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Expense Bottom Sheet */}
      {isExpenseOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveExpense}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-[#0F172A] flex items-center gap-2">
                <Receipt size={17} className="text-[#2563EB]" aria-hidden="true" />
                <span>Log Expense</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsExpenseOpen(false)}
                aria-label="Close expense modal"
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_EXPENSE_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    setExpName(chip.label);
                    setExpCategory(chip.category);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-[#2563EB] text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="b2c-exp-name" className="text-xs font-bold text-slate-700 block mb-1">
                Expense Name *
              </label>
              <input
                id="b2c-exp-name"
                name="expenseName"
                required
                value={expName}
                onChange={(e) => setExpName(e.target.value)}
                placeholder="e.g., Bike Petrol"
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="b2c-exp-amount"
                  className="text-xs font-bold text-slate-700 block mb-1"
                >
                  Amount ({sym}) *
                </label>
                <input
                  id="b2c-exp-amount"
                  name="expenseAmount"
                  type="text"
                  inputMode="numeric"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value.replace(/[^\d.]/g, ""))}
                  placeholder="200"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base font-black focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <label
                  htmlFor="b2c-exp-date"
                  className="text-xs font-bold text-slate-700 block mb-1"
                >
                  Expense Date
                </label>
                <input
                  id="b2c-exp-date"
                  name="expenseDate"
                  type="date"
                  value={expDate}
                  onChange={(e) => e.target.value && setExpDate(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={recordExpense.isPending}
              className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {recordExpense.isPending ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <span>Save Expense</span>
              )}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
