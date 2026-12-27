"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  analyzeStoreReorderActivity,
  StoreActivityAnalysis,
} from "@/lib/utils/b2bStoreActivity";
import {
  Store,
  Clock,
  TrendingDown,
  CheckCircle2,
  Phone,
  Search,
  ArrowRight,
  Calendar,
  Activity,
  CreditCard,
  Plus,
  BadgeAlert,
  BarChart2,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatCafeName, getB2BSlipRemainingDue } from "@/lib/utils/bakerUtils";

export interface MonitorInvoiceRecord {
  id: string;
  customerName?: string;
  totalAmount?: number;
  total_amount?: number;
  paidAmount?: number;
  status?: string;
  date?: string;
  createdAt?: string;
  items?: Array<{ qty?: number; name?: string; rate?: number }>;
  isReturn?: boolean;
  invoiceNumber?: string;
  title?: string;
}

export interface MonitorStoreRecord {
  id?: string;
  name?: string;
  phone?: string;
  address?: string;
}

export interface StoreActivityMonitorProps {
  invoices: MonitorInvoiceRecord[];
  stores: MonitorStoreRecord[];
  focusedStore?: string | null;
  onToggleStoreFocus?: (clientName: string) => void;
  onSelectClient?: (clientName: string) => void;
}

export type ActionFilterTab =
  | "actions_needed"
  | "unpaid_dues"
  | "not_ordering"
  | "reduced_orders"
  | "normal"
  | "all";

export default function StoreActivityMonitor({
  invoices,
  stores,
  focusedStore = null,
  onToggleStoreFocus,
  onSelectClient,
}: StoreActivityMonitorProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<ActionFilterTab>("actions_needed");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  // 1. Deterministic reorder & cadence analysis
  const cadenceSummary = useMemo(() => {
    return analyzeStoreReorderActivity(invoices, stores);
  }, [invoices, stores]);

  // 2. Authoritative client receivables map (respects partial payments & return credits)
  const clientDuesMap = useMemo(() => {
    const map = new Map<string, { unpaidTotal: number; unpaidCount: number; totalBilled: number }>();
    invoices.forEach((inv) => {
      const key = (inv.customerName || "").trim().toLowerCase();
      if (!key) return;
      const current = map.get(key) || { unpaidTotal: 0, unpaidCount: 0, totalBilled: 0 };
      const rawAmt = Number(inv.totalAmount ?? inv.total_amount ?? 0);
      if (Number.isFinite(rawAmt)) {
        current.totalBilled += rawAmt;
      }
      const remaining = getB2BSlipRemainingDue(inv);
      current.unpaidTotal += remaining;
      if (remaining > 0) {
        current.unpaidCount += 1;
      }
      map.set(key, current);
    });
    return map;
  }, [invoices]);

  // 3. Combined enriched partner store list
  const allEnrichedStores = useMemo(() => {
    const combined: (StoreActivityAnalysis & {
      unpaidDues: number;
      unpaidSlipsCount: number;
      totalBilled: number;
      hasDues: boolean;
      hasHighDues: boolean;
      actionPriority: "urgent" | "warning" | "attention" | "healthy";
    })[] = [];

    const baseList = [
      ...cadenceSummary.notOrdering,
      ...cadenceSummary.reducedOrders,
      ...cadenceSummary.normal,
      ...cadenceSummary.newOrIdle,
    ];

    baseList.forEach((store) => {
      const storeKey = store.storeName.trim().toLowerCase();
      const duesInfo = clientDuesMap.get(storeKey) || { unpaidTotal: 0, unpaidCount: 0, totalBilled: 0 };
      const unpaidDues = Math.max(0, Math.round(duesInfo.unpaidTotal));
      const unpaidSlipsCount = duesInfo.unpaidCount;
      const totalBilled = Math.max(0, Math.round(duesInfo.totalBilled));
      const hasDues = unpaidDues > 0;
      const hasHighDues = unpaidDues >= 1000;

      let actionPriority: "urgent" | "warning" | "attention" | "healthy" = "healthy";
      if (store.status === "not_ordering") {
        actionPriority = "urgent";
      } else if (hasDues) {
        actionPriority = "attention";
      } else if (store.status === "reduced_orders") {
        actionPriority = "warning";
      }

      combined.push({
        ...store,
        unpaidDues,
        unpaidSlipsCount,
        totalBilled,
        hasDues,
        hasHighDues,
        actionPriority,
      });
    });

    // Prioritize overdue stores first, then highest unsettled dues
    const priorityWeight: Record<string, number> = {
      urgent: 0,
      attention: 1,
      warning: 2,
      healthy: 3,
    };

    combined.sort((a, b) => {
      const pDiff = priorityWeight[a.actionPriority] - priorityWeight[b.actionPriority];
      if (pDiff !== 0) return pDiff;
      if (b.unpaidDues !== a.unpaidDues) return b.unpaidDues - a.unpaidDues;
      return (b.daysSinceLastOrder ?? 0) - (a.daysSinceLastOrder ?? 0);
    });

    return combined;
  }, [cadenceSummary, clientDuesMap]);

  const overdueStores = useMemo(
    () => allEnrichedStores.filter((s) => s.status === "not_ordering"),
    [allEnrichedStores]
  );
  const reducedStores = useMemo(
    () => allEnrichedStores.filter((s) => s.status === "reduced_orders"),
    [allEnrichedStores]
  );
  const unpaidDuesStores = useMemo(
    () => allEnrichedStores.filter((s) => s.hasDues),
    [allEnrichedStores]
  );
  const normalStores = useMemo(
    () => allEnrichedStores.filter((s) => s.status === "normal"),
    [allEnrichedStores]
  );
  const actionsNeededStores = useMemo(
    () =>
      allEnrichedStores.filter(
        (s) => s.status === "not_ordering" || s.status === "reduced_orders" || s.hasDues
      ),
    [allEnrichedStores]
  );

  const totalOutstanding = useMemo(
    () => unpaidDuesStores.reduce((sum, s) => sum + s.unpaidDues, 0),
    [unpaidDuesStores]
  );

  // Filter based on active tab and search query
  const filteredStores = useMemo(() => {
    let list = allEnrichedStores;

    if (activeTab === "actions_needed") {
      list = actionsNeededStores;
    } else if (activeTab === "unpaid_dues") {
      list = unpaidDuesStores;
    } else if (activeTab === "not_ordering") {
      list = overdueStores;
    } else if (activeTab === "reduced_orders") {
      list = reducedStores;
    } else if (activeTab === "normal") {
      list = normalStores;
    }

    if (!searchQuery.trim()) return list;

    const query = searchQuery.toLowerCase().trim();
    return list.filter(
      (s) =>
        s.storeName.toLowerCase().includes(query) ||
        (s.phone && s.phone.toLowerCase().includes(query)) ||
        (s.address && s.address.toLowerCase().includes(query))
    );
  }, [
    allEnrichedStores,
    activeTab,
    actionsNeededStores,
    unpaidDuesStores,
    overdueStores,
    reducedStores,
    normalStores,
    searchQuery,
  ]);

  const displayedStores = showAll ? filteredStores : filteredStores.slice(0, 6);

  return (
    <div className="bg-white p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-[#E2E8F0] shadow-xs flex flex-col h-full">
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5 border-b border-slate-100 pb-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
            <Activity size={17} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-sm sm:text-[15px] font-extrabold text-[#0F172A] tracking-tight leading-tight">
                Partner Stores &amp; Dues
              </h2>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 text-blue-700 text-[9.5px] sm:text-[10px] font-extrabold whitespace-nowrap shrink-0">
                <Sparkles size={9.5} className="text-blue-600 shrink-0" aria-hidden="true" />
                <span>CounterCub AI</span>
              </span>
            </div>
            <p className="text-[11px] text-[#64748B] mt-1 leading-snug">
              {cadenceSummary.totalStoresCount} store{cadenceSummary.totalStoresCount === 1 ? "" : "s"}
              {totalOutstanding > 0 && (
                <>
                  {" · "}
                  <span className="font-bold text-rose-600 tabular-nums">
                    ₹{totalOutstanding.toLocaleString("en-IN")} due
                  </span>
                </>
              )}
              {actionsNeededStores.length > 0 && (
                <>
                  {" · "}
                  <span className="font-semibold text-amber-700">
                    {actionsNeededStores.length} need action
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <Link
          href="/b2b/customers"
          className="text-[11px] sm:text-xs font-bold text-blue-600 hover:underline whitespace-nowrap shrink-0 pt-0.5 sm:pt-1"
        >
          Ledgers →
        </Link>
      </div>

      {/* Filter Tabs + Inline Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 pb-2.5">
        <div
          className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:overflow-x-auto scrollbar-none"
          role="tablist"
          aria-label="Partner store filters"
        >
          {(
            [
              {
                id: "actions_needed" as const,
                label: "Action",
                count: actionsNeededStores.length,
                show: true,
                activeBg: "bg-rose-50 border-rose-300",
                activeText: "text-rose-800 font-bold",
                badgeActive: actionsNeededStores.length > 0 ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-500",
                icon: (
                  <BadgeAlert
                    size={11}
                    className={cn("shrink-0", actionsNeededStores.length > 0 ? "text-rose-600" : "text-slate-400")}
                    aria-hidden="true"
                  />
                ),
              },
              {
                id: "unpaid_dues" as const,
                label: "Unpaid",
                count: unpaidDuesStores.length,
                show: true,
                activeBg: "bg-purple-50 border-purple-300",
                activeText: "text-purple-800 font-bold",
                badgeActive: unpaidDuesStores.length > 0 ? "bg-purple-600 text-white" : "bg-slate-100 text-slate-500",
                icon: <CreditCard size={11} className="text-purple-600 shrink-0" aria-hidden="true" />,
              },
              {
                id: "not_ordering" as const,
                label: "Overdue",
                count: overdueStores.length,
                show: overdueStores.length > 0 || activeTab === "not_ordering",
                activeBg: "bg-rose-50 border-rose-300",
                activeText: "text-rose-800 font-bold",
                badgeActive: "bg-rose-600 text-white",
                icon: <Clock size={11} className="text-rose-600 shrink-0" aria-hidden="true" />,
              },
              {
                id: "reduced_orders" as const,
                label: "Drops",
                count: reducedStores.length,
                show: reducedStores.length > 0 || activeTab === "reduced_orders",
                activeBg: "bg-amber-50 border-amber-300",
                activeText: "text-amber-800 font-bold",
                badgeActive: "bg-amber-500 text-white",
                icon: <TrendingDown size={11} className="text-amber-600 shrink-0" aria-hidden="true" />,
              },
              {
                id: "normal" as const,
                label: "Healthy",
                count: normalStores.length,
                show: true,
                activeBg: "bg-emerald-50 border-emerald-300",
                activeText: "text-emerald-800 font-bold",
                badgeActive: "bg-emerald-600 text-white",
                icon: <CheckCircle2 size={11} className="text-emerald-600 shrink-0" aria-hidden="true" />,
              },
              {
                id: "all" as const,
                label: "All",
                count: cadenceSummary.totalStoresCount,
                show: true,
                activeBg: "bg-blue-50 border-blue-300",
                activeText: "text-blue-800 font-bold",
                badgeActive: "bg-slate-200 text-slate-700",
                icon: <Store size={11} className="text-blue-600 shrink-0" aria-hidden="true" />,
              },
            ]
          )
            .filter((t) => t.show)
            .map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative px-2.5 h-7 rounded-lg border transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0 whitespace-nowrap text-[11px] font-semibold overflow-hidden",
                    isActive
                      ? cn("border-transparent", tab.activeText)
                      : "bg-white hover:bg-slate-50 border-slate-200 text-slate-600"
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="b2b-store-filter-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 420, damping: 32 }
                      }
                      className={cn("absolute inset-0 rounded-lg border", tab.activeBg)}
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1">
                    {tab.icon}
                    <span>{tab.label}</span>
                    <span className={cn("text-[9.5px] font-black px-1.5 py-0.5 leading-none rounded-full", tab.badgeActive)}>
                      {tab.count}
                    </span>
                  </span>
                </button>
              );
            })}
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-44 shrink-0">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search store..."
            aria-label="Filter stores by name, phone, or location"
            className="w-full pl-7 pr-2.5 py-1.5 sm:py-1 text-xs sm:text-[11px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:text-slate-400 font-medium"
          />
        </div>
      </div>

      {/* Store Rows */}
      <div className="space-y-2 flex-1">
        {displayedStores.length === 0 ? (
          <div className="p-6 text-center bg-slate-50/70 rounded-2xl border border-slate-200/80">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto mb-2">
              <CheckCircle2 size={20} aria-hidden="true" />
            </div>
            <h3 className="text-xs sm:text-sm font-extrabold text-[#0F172A]">
              {activeTab === "actions_needed"
                ? "All Partner Stores Looking Good"
                : activeTab === "unpaid_dues"
                ? "Zero Pending Client Dues"
                : "No matching partner stores found"}
            </h3>
            <p className="text-[11px] text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
              {activeTab === "actions_needed"
                ? "CounterCub AI verified every partner store is ordering on schedule with healthy balances."
                : "Try switching tabs or clearing your search query."}
            </p>
          </div>
        ) : (
          displayedStores.map((store, idx) => {
            const isNotOrdering = store.status === "not_ordering";
            const isReduced = store.status === "reduced_orders";
            const isNormal = store.status === "normal";
            const formattedName = formatCafeName(store.storeName);
            const isFocused =
              Boolean(focusedStore) &&
              focusedStore!.trim().toLowerCase() === formattedName.trim().toLowerCase();

            return (
              <motion.div
                key={store.storeId}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: prefersReducedMotion ? 0 : 0.18,
                  delay: prefersReducedMotion ? 0 : Math.min(idx * 0.03, 0.15),
                }}
                className={cn(
                  "p-3 rounded-xl border transition-all space-y-1.5",
                  isFocused
                    ? "bg-blue-50/35 border-blue-400 ring-2 ring-blue-500/20 shadow-2xs"
                    : isNotOrdering
                    ? "bg-rose-50/35 border-rose-200 hover:border-rose-300"
                    : isReduced
                    ? "bg-amber-50/35 border-amber-200 hover:border-amber-300"
                    : store.hasDues
                    ? "bg-white border-slate-200 hover:border-blue-300 hover:shadow-2xs"
                    : "bg-white border-slate-200/90 hover:border-slate-300 hover:shadow-2xs"
                )}
              >
                {/* Line 1: Store Name (Left) + Status/Due Pill (Right) + Desktop Actions */}
                <div className="flex items-start sm:items-center justify-between gap-2">
                  <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (onToggleStoreFocus) {
                          onToggleStoreFocus(formattedName);
                        } else {
                          onSelectClient?.(store.storeName);
                        }
                      }}
                      className={cn(
                        "text-[13px] font-extrabold transition-colors truncate text-left cursor-pointer inline-flex items-center gap-1.5",
                        isFocused ? "text-blue-700" : "text-[#0F172A] hover:text-blue-600"
                      )}
                      title={
                        isFocused
                          ? "Click to clear store filter"
                          : "Click to filter Recent Dispatches & analytics to this store"
                      }
                    >
                      <span className="truncate">{formattedName}</span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                      {isFocused && (
                        <button
                          type="button"
                          onClick={() => onToggleStoreFocus?.(formattedName)}
                          className="inline-flex items-center gap-0.5 text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-full bg-blue-600 text-white whitespace-nowrap shrink-0 cursor-pointer hover:bg-blue-700"
                          title="Clear store spotlight"
                        >
                          <span>Focused</span>
                          <X size={9.5} aria-hidden="true" />
                        </button>
                      )}

                      {isNotOrdering && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 whitespace-nowrap shrink-0">
                          <Clock size={9.5} className="shrink-0 text-rose-600" aria-hidden="true" />
                          {store.daysSinceLastOrder !== null ? `${store.daysSinceLastOrder}d Overdue` : "Overdue"}
                        </span>
                      )}

                      {isReduced && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 whitespace-nowrap shrink-0">
                          <TrendingDown size={9.5} className="shrink-0 text-amber-600" aria-hidden="true" />
                          {store.dropPercentage}% Drop
                        </span>
                      )}

                      {store.hasDues ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0 tabular-nums">
                          ₹{store.unpaidDues.toLocaleString("en-IN")} Due
                        </span>
                      ) : isNormal ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0">
                          <CheckCircle2 size={9.5} className="shrink-0 text-emerald-600" aria-hidden="true" />
                          Settled
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Desktop Action Buttons */}
                  <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                    {isNotOrdering ? (
                      <Link
                        href={`/b2b/dispatch?client=${encodeURIComponent(store.storeName)}`}
                        className="h-7 px-2.5 rounded-lg text-[10.5px] font-extrabold bg-blue-600 hover:bg-blue-700 text-white transition-all inline-flex items-center gap-1 whitespace-nowrap active:scale-95"
                      >
                        <Plus size={11} className="shrink-0" aria-hidden="true" />
                        <span>Dispatch</span>
                      </Link>
                    ) : store.hasDues ? (
                      <Link
                        href={`/b2b/payments?store=${encodeURIComponent(store.storeName)}`}
                        className="h-7 px-2.5 rounded-lg text-[10.5px] font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white transition-all inline-flex items-center gap-1 whitespace-nowrap active:scale-95"
                      >
                        <CreditCard size={11} className="shrink-0" aria-hidden="true" />
                        <span>Collect</span>
                      </Link>
                    ) : null}

                    {onSelectClient && (
                      <button
                        type="button"
                        onClick={() => onSelectClient(store.storeName)}
                        className="h-7 px-2 rounded-lg text-[10.5px] font-bold bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 transition-all inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        title="See what this store buys"
                      >
                        <BarChart2 size={10.5} className="shrink-0" aria-hidden="true" />
                        <span>Mix</span>
                      </button>
                    )}

                    <Link
                      href={`/b2b/customers/${encodeURIComponent(store.storeId || store.storeName)}`}
                      className="h-7 px-2 rounded-lg text-[10.5px] font-bold bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 transition-all inline-flex items-center gap-1 whitespace-nowrap hover:text-blue-600"
                    >
                      <span>Ledger</span>
                      <ArrowRight size={10.5} className="text-slate-400 shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                {/* Line 2: Human Context + Metadata */}
                <div className="space-y-1 text-[10.5px] text-slate-500">
                  <p className="text-slate-600 font-medium leading-snug">
                    {store.explanation}
                    {store.hasDues && (
                      <span className="text-rose-600 font-semibold">
                        {" "}· {store.unpaidSlipsCount} unpaid slip{store.unpaidSlipsCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    {store.phone && (
                      <a
                        href={`tel:${store.phone}`}
                        className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-blue-600 transition-colors"
                        title="Call Store"
                      >
                        <Phone size={10} className="text-slate-400 shrink-0" aria-hidden="true" />
                        <span>{store.phone}</span>
                      </a>
                    )}
                    {store.lastOrderDateStr && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar size={10} className="text-slate-400 shrink-0" aria-hidden="true" />
                        <span>Last: {store.lastOrderDateStr}</span>
                      </span>
                    )}
                    {store.typicalIntervalDays && (
                      <span className="inline-flex items-center gap-1">
                        <Clock size={10} className="text-slate-400 shrink-0" aria-hidden="true" />
                        <span>Every {store.typicalIntervalDays}d</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Line 3 (Mobile Only): Full-Width Symmetrical Action Bar */}
                <div
                  className={cn(
                    "sm:hidden pt-2 mt-1 border-t border-slate-100 gap-2",
                    isNotOrdering || store.hasDues ? "grid grid-cols-2" : "flex"
                  )}
                >
                  {isNotOrdering ? (
                    <Link
                      href={`/b2b/dispatch?client=${encodeURIComponent(store.storeName)}`}
                      className="h-8 px-3 rounded-lg text-[11px] font-extrabold bg-blue-600 hover:bg-blue-700 text-white transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95"
                    >
                      <Plus size={12} className="shrink-0" aria-hidden="true" />
                      <span>Dispatch</span>
                    </Link>
                  ) : store.hasDues ? (
                    <Link
                      href={`/b2b/payments?store=${encodeURIComponent(store.storeName)}`}
                      className="h-8 px-3 rounded-lg text-[11px] font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95"
                    >
                      <CreditCard size={12} className="shrink-0" aria-hidden="true" />
                      <span>Collect</span>
                    </Link>
                  ) : null}

                  <Link
                    href={`/b2b/customers/${encodeURIComponent(store.storeId || store.storeName)}`}
                    className={cn(
                      "h-8 px-3 rounded-lg text-[11px] font-bold bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200 transition-all inline-flex items-center justify-center gap-1 whitespace-nowrap",
                      !(isNotOrdering || store.hasDues) && "w-full"
                    )}
                  >
                    <span>View Ledger</span>
                    <ArrowRight size={11} className="text-slate-400 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {filteredStores.length > 6 && (
        <div className="pt-2.5 mt-2 text-center border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
          >
            {showAll ? "Show Top 6 Stores" : `Show all ${filteredStores.length} stores`}
          </button>
        </div>
      )}
    </div>
  );
}
