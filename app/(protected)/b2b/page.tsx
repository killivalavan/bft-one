"use client";

import React, { useState, useEffect, useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { useTenant } from "@/lib/context/TenantContext";
import { useIsStoreAdmin } from "@/lib/hooks/useIsStoreAdmin";
import { cn } from "@/lib/utils/cn";
import { supabaseClient } from "@/lib/supabaseClient";
import { format, subDays, startOfMonth, endOfMonth, isWithinInterval } from "date-fns";
import {
  Send, Truck, Boxes, Layers, Store, CreditCard,
  Plus, AlertCircle,
  Clock, TrendingUp, TrendingDown, Package,
  BarChart3, Calendar, Table,
  Search,
  ChevronDown, ChevronUp,
  X, Eye
} from "lucide-react";
import {
  seedRoyalBakerLocalStorage,
  ROYAL_BAKER_BIZ_ID,
} from "@/lib/data/royalBakerDemoData";
import { useB2BWorkspace } from "@/lib/hooks/useB2BData";
import { useChannelInventory } from "@/lib/hooks/useChannelInventory";
import { ChannelStockAlertsCard } from "@/components/inventory/ChannelInventoryPanels";
import {
  formatCafeName,
  capitalizeWords,
  computeB2BLedgerTotals,
  getB2BSlipRemainingDue,
} from "@/lib/utils/bakerUtils";
import { summarizeB2BSlip, formatDispatchNumber } from "@/lib/utils/b2bSlipWhatsapp";
import { fetchB2BClients, B2B_CUSTOMERS_UPDATED_EVENT } from "@/lib/services/b2bClients";
import StoreActivityMonitor, { MonitorStoreRecord } from "@/components/baker/StoreActivityMonitor";
import DispatchClientIntelligence from "@/components/baker/DispatchClientIntelligence";
import { AnimatedNumber, CollectionRing } from "@/components/baker/B2BMotionPrimitives";
import DispatchQuickPreviewModal from "@/components/baker/DispatchQuickPreviewModal";
import dynamic from "next/dynamic";
import { B2BCitySkeleton } from "@/components/baker/city/B2BCitySkeleton";

const B2BCityDashboard = dynamic(
  () =>
    import("@/components/baker/city/B2BCityDashboard").then(
      (m) => m.B2BCityDashboard
    ),
  {
    ssr: false,
    loading: () => <B2BCitySkeleton />,
  }
);

export interface InvoiceItem {
  id?: string;
  name?: string;
  qty?: number;
  unit?: string;
  rate?: number;
  amount?: number;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone?: string;
  totalAmount: number;
  status: "paid" | "unpaid";
  date: string;
  createdAt?: string;
  title?: string;
  items?: InvoiceItem[];
}

export interface ExpenseRecord {
  id: string;
  name: string;
  amount: number;
  category: string;
  date: string;
  createdAt?: string;
}

export type ReportingPeriod = "this_month" | "last_30_days" | "last_7_days" | "all_time";

const emptySubscribe = () => () => {};

export default function HomeBakerDashboardPage() {
  const { business, isModuleEnabled } = useTenant();
  const { isAdmin } = useIsStoreAdmin();
  const bizId = business?.id || "default";
  const { data: b2bInv } = useChannelInventory(bizId, "b2b");
  const isInventoryOn = Boolean(
    b2bInv?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2b_inventory_enabled") : false)
  );

  // Idiomatic client-side mount detection without cascading renders
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  // Initial State loaded safely via lazy initializers (React 19 compliant, zero hydration cascading renders)
  const [invoices, setInvoices] = useState<InvoiceRecord[]>(() => {
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const stored = localStorage.getItem(`bftone_b2b_dispatches_${bizId}`) || localStorage.getItem(`bftone_invoices_${bizId}`);
        if (stored) return JSON.parse(stored);
      } catch {}
    }
    return [];
  });

  const [stores, setStores] = useState<MonitorStoreRecord[]>(() => {
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const stored = localStorage.getItem(`bftone_customers_${bizId}`);
        if (stored) return JSON.parse(stored);
      } catch {}
    }
    return [];
  });

  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => {
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const stored = localStorage.getItem(`bftone_baker_expenses_${bizId}`);
        if (stored) return JSON.parse(stored);
      } catch {}
    }
    return [];
  });

  // Active Reporting Period Filter
  const [reportingPeriod, setReportingPeriod] = useState<ReportingPeriod>("this_month");
  // 3D View: Hidden by default on page load; dynamically loaded & rendered only when user clicks "3D View".
  const [show3DCity, setShow3DCity] = useState<boolean>(false);
  const [hasActivated3D, setHasActivated3D] = useState<boolean>(false);

  const handleToggle3D = () => {
    const next = !show3DCity;
    setShow3DCity(next);
    if (next && !hasActivated3D) {
      setHasActivated3D(true);
    }
  };

  // Visual Intelligence Hub State
  const [activeChartTab, setActiveChartTab] = useState<"products" | "clients" | "matrix" | "trend">("products");
  const [selectedMatrixClient, setSelectedMatrixClient] = useState<string>("all");

  // Operational Section Filters, Cross-Zone Store Spotlight & Slip Quick-Inspector
  const prefersReducedMotion = useReducedMotion();
  const [slipsStatusFilter, setSlipsStatusFilter] = useState<"all" | "pending" | "paid">("all");
  const [slipsSearchQuery, setSlipsSearchQuery] = useState("");
  const [showAllInvoices, setShowAllInvoices] = useState(false);
  const [focusedStore, setFocusedStore] = useState<string | null>(null);
  const [previewSlip, setPreviewSlip] = useState<InvoiceRecord | null>(null);

  const handleToggleStoreFocus = (storeName: string) => {
    const formatted = formatCafeName(storeName);
    setFocusedStore((prev) => {
      const isSame = prev && prev.trim().toLowerCase() === formatted.trim().toLowerCase();
      const next = isSame ? null : formatted;
      setSelectedMatrixClient(next || "all");
      return next;
    });
  };

  // Authoritative Cloud Data via TanStack Query (2-minute freshness, zero redundant network calls)
  const { data: cloudData } = useB2BWorkspace(bizId);

  // Strict tenant switch handler: reset and reload local state whenever active business changes
  useEffect(() => {
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const storedInv = localStorage.getItem(`bftone_b2b_dispatches_${bizId}`) || localStorage.getItem(`bftone_invoices_${bizId}`);
        setInvoices(storedInv ? JSON.parse(storedInv) : []);
        const storedStores = localStorage.getItem(`bftone_customers_${bizId}`);
        setStores(storedStores ? JSON.parse(storedStores) : []);
        const storedExp = localStorage.getItem(`bftone_baker_expenses_${bizId}`);
        setExpenses(storedExp ? JSON.parse(storedExp) : []);
      } catch {
        setInvoices([]);
        setStores([]);
        setExpenses([]);
      }
    } else {
      setInvoices([]);
      setStores([]);
      setExpenses([]);
    }
  }, [bizId]);

  // Synchronize authoritative cloud data into component state (accurately handles 0-item states)
  useEffect(() => {
    if (cloudData) {
      if (Array.isArray(cloudData.invoices)) {
        setInvoices(cloudData.invoices);
      }
      if (Array.isArray(cloudData.stores)) {
        setStores(cloudData.stores);
      }
      if (Array.isArray(cloudData.expenses)) {
        setExpenses(cloudData.expenses);
      }
    }
  }, [cloudData]);

  // Safe Date Parser Helper (Prioritizes business slip date over database creation timestamp)
  const parseRecordDate = (rec: { date?: string; createdAt?: string }): Date => {
    if (rec.date) {
      const d = new Date(rec.date);
      if (!isNaN(d.getTime())) return d;
    }
    if (rec.createdAt) {
      const d = new Date(rec.createdAt);
      if (!isNaN(d.getTime())) return d;
    }
    return new Date();
  };

  // 1. Synchronize Stores from client update events (useB2BWorkspace cache stays warm)
  useEffect(() => {

    const handleStoresUpdated = (e: Event) => {
      const customEv = e as CustomEvent<{ clients?: MonitorStoreRecord[] }>;
      if (customEv?.detail?.clients) {
        setStores(customEv.detail.clients);
      }
    };
    window.addEventListener(B2B_CUSTOMERS_UPDATED_EVENT, handleStoresUpdated);

    return () => {
      window.removeEventListener(B2B_CUSTOMERS_UPDATED_EVENT, handleStoresUpdated);
    };
  }, [bizId, business?.id]);

  // 2. Compute Active Reporting Period Date Ranges & Previous Equivalent Periods
  const periodDateRanges = useMemo(() => {
    const now = new Date();

    if (reportingPeriod === "this_month") {
      const start = startOfMonth(now);
      const end = endOfMonth(now);
      const prevMonthDate = subDays(start, 5);
      const prevStart = startOfMonth(prevMonthDate);
      const prevEnd = endOfMonth(prevMonthDate);
      return {
        label: format(now, "MMMM yyyy"),
        shortLabel: format(now, "MMM yyyy"),
        dateBadge: `${format(start, "MMM 1")} – ${format(now, "MMM d, yyyy")}`,
        currentInterval: { start, end },
        prevInterval: { start: prevStart, end: prevEnd },
        hasPrevComparison: true,
        prevLabel: format(prevStart, "MMMM"),
      };
    }

    if (reportingPeriod === "last_30_days") {
      const start = subDays(now, 30);
      const prevStart = subDays(now, 60);
      const prevEnd = subDays(now, 31);
      return {
        label: "Last 30 Days",
        shortLabel: "30 Days",
        dateBadge: `${format(start, "MMM d")} – ${format(now, "MMM d, yyyy")}`,
        currentInterval: { start, end: now },
        prevInterval: { start: prevStart, end: prevEnd },
        hasPrevComparison: true,
        prevLabel: "prior 30d",
      };
    }

    if (reportingPeriod === "last_7_days") {
      const start = subDays(now, 7);
      const prevStart = subDays(now, 14);
      const prevEnd = subDays(now, 8);
      return {
        label: "Last 7 Days",
        shortLabel: "7 Days",
        dateBadge: `${format(start, "MMM d")} – ${format(now, "MMM d, yyyy")}`,
        currentInterval: { start, end: now },
        prevInterval: { start: prevStart, end: prevEnd },
        hasPrevComparison: true,
        prevLabel: "prior 7d",
      };
    }

    // "all_time"
    return {
      label: "All Time",
      shortLabel: "All Time",
      dateBadge: "Lifetime Record",
      currentInterval: null,
      prevInterval: null,
      hasPrevComparison: false,
      prevLabel: "",
    };
  }, [reportingPeriod]);

  // 3. Filter Invoices & Expenses according to selected period
  const { currentInvoices, prevInvoices, currentExpenses } = useMemo(() => {
    if (!periodDateRanges.currentInterval) {
      return {
        currentInvoices: invoices,
        prevInvoices: [],
        currentExpenses: expenses,
      };
    }

    const currInv = invoices.filter((inv) => {
      const d = parseRecordDate(inv);
      return isWithinInterval(d, periodDateRanges.currentInterval!);
    });

    const prevInv = periodDateRanges.prevInterval
      ? invoices.filter((inv) => {
          const d = parseRecordDate(inv);
          return isWithinInterval(d, periodDateRanges.prevInterval!);
        })
      : [];

    const currExp = expenses.filter((exp) => {
      const d = parseRecordDate(exp);
      return isWithinInterval(d, periodDateRanges.currentInterval!);
    });

    return {
      currentInvoices: currInv,
      prevInvoices: prevInv,
      currentExpenses: currExp,
    };
  }, [invoices, expenses, periodDateRanges]);

  // 4. Financial Calculations & KPIs
  const rawGrossSales = currentInvoices.reduce((acc, inv) => {
    const val = Number(inv.totalAmount || 0);
    return acc + (Number.isFinite(val) ? val : 0);
  }, 0);
  const grossSales = Number.isFinite(rawGrossSales) ? rawGrossSales : 0;

  const rawCost = currentExpenses.reduce((acc, exp) => {
    const val = Number(exp.amount || 0);
    return acc + (Number.isFinite(val) ? val : 0);
  }, 0);
  const totalRawCost = Number.isFinite(rawCost) ? rawCost : 0;

  const periodWastageLoss = useMemo(() => {
    if (!isInventoryOn) return 0;
    const logs = b2bInv?.wasteLogs || [];
    if (!periodDateRanges.currentInterval) {
      return logs.reduce((sum, w) => sum + Math.max(0, Number(w?.cost_loss) || 0), 0);
    }
    return logs.reduce((sum, w) => {
      const d = parseRecordDate(w);
      if (!isWithinInterval(d, periodDateRanges.currentInterval!)) return sum;
      return sum + Math.max(0, Number(w?.cost_loss) || 0);
    }, 0);
  }, [isInventoryOn, b2bInv?.wasteLogs, periodDateRanges.currentInterval]);

  const netProfit = grossSales - totalRawCost - periodWastageLoss;
  const isProfitPositive = netProfit >= 0;
  const netMargin = grossSales > 0 ? ((netProfit / grossSales) * 100).toFixed(1) : "0";
  const lowStockAlertsCount = isInventoryOn
    ? (b2bInv?.materials || []).filter(
        (m) => m.is_active !== false && (m.current_stock <= 0 || m.current_stock <= m.low_stock_level)
      ).length
    : 0;

  // Collected vs Unpaid Receivables (accounts for partial payments and return credits)
  const periodLedgerTotals = useMemo(
    () => computeB2BLedgerTotals(currentInvoices),
    [currentInvoices]
  );
  const collectedPayments = periodLedgerTotals.collectedAmount;

  // All-Time Unsettled Receivables (so date filters never hide older unpaid client bills)
  const allTimeLedgerTotals = useMemo(
    () => computeB2BLedgerTotals(invoices),
    [invoices]
  );
  const allTimePendingDues = allTimeLedgerTotals.unpaidDues;
  const allTimeOwingStoresCount = useMemo(() => {
    const dueMap = new Map<string, number>();
    invoices.forEach((inv) => {
      const name = formatCafeName(inv.customerName || "").trim().toLowerCase();
      if (!name) return;
      dueMap.set(name, (dueMap.get(name) || 0) + getB2BSlipRemainingDue(inv));
    });
    let count = 0;
    dueMap.forEach((due) => {
      if (due > 0) count += 1;
    });
    return count;
  }, [invoices]);

  const hasLoggedExpenses = totalRawCost + periodWastageLoss > 0;

  const collectionRate = grossSales > 0 ? Math.round(((Number.isFinite(collectedPayments) ? collectedPayments : 0) / grossSales) * 100) : 0;

  const totalDeliveredPieces = currentInvoices.reduce((acc, inv) => {
    return acc + summarizeB2BSlip(inv).deliveredQty;
  }, 0);

  const avgPiecesPerSlip = currentInvoices.length > 0 ? (totalDeliveredPieces / currentInvoices.length).toFixed(1) : "0";

  // Previous Period Comparisons
  const prevGrossSales = prevInvoices.reduce((acc, inv) => {
    const val = Number(inv.totalAmount || 0);
    return acc + (Number.isFinite(val) ? val : 0);
  }, 0);
  const hasPreviousPeriodData = periodDateRanges.hasPrevComparison && prevInvoices.length > 0;
  const salesDeltaPct =
    hasPreviousPeriodData && prevGrossSales > 0
      ? Math.round(((grossSales - prevGrossSales) / prevGrossSales) * 100)
      : null;

  // 5. Visual Intelligence Aggregations
  const { productAnalytics, clientAnalytics, timelineAnalytics, clientNames } = useMemo(() => {
    const prodMap: Record<string, { name: string; units: number; revenue: number; slipsCount: number; clients: Record<string, number> }> = {};
    const clientMap: Record<string, { name: string; billed: number; paid: number; unpaid: number; units: number; topProduct: string; lastDate?: string }> = {};
    const dateMap: Record<string, { date: string; rawDate: string; units: number; revenue: number }> = {};
    const clientSet = new Set<string>();

    currentInvoices.forEach((inv) => {
      const cName = formatCafeName(inv.customerName || "Direct Store");
      clientSet.add(cName);
      const invDate = inv.date || format(new Date(), "MMM dd");
      const total = Number(inv.totalAmount ?? (inv as any).total_amount ?? 0);
      const signedDue = getB2BSlipRemainingDue(inv);

      // Client aggregation
      if (!clientMap[cName]) {
        clientMap[cName] = { name: cName, billed: 0, paid: 0, unpaid: 0, units: 0, topProduct: "-", lastDate: invDate };
      }
      clientMap[cName].billed += total;
      clientMap[cName].unpaid += signedDue;
      clientMap[cName].paid = Math.max(0, clientMap[cName].billed - Math.max(0, clientMap[cName].unpaid));

      // Timeline aggregation
      if (!dateMap[invDate]) {
        dateMap[invDate] = { date: invDate, rawDate: invDate, units: 0, revenue: 0 };
      }
      dateMap[invDate].revenue += total;

      // Line items aggregation (units count delivered items only; revenue reflects net signed amounts)
      const slipSummary = summarizeB2BSlip(inv);
      slipSummary.allItems.forEach((it) => {
        const pName = capitalizeWords(it.name || "Item");
        const qty = Number(it.qty) || 0;
        const amt = Number(it.amount) || (it.isReturn ? -(qty * (Number(it.rate) || 0)) : qty * (Number(it.rate) || 0));

        if (!it.isReturn) {
          clientMap[cName].units += qty;
          dateMap[invDate].units += qty;
        }

        if (!prodMap[pName]) {
          prodMap[pName] = { name: pName, units: 0, revenue: 0, slipsCount: 0, clients: {} };
        }
        if (!it.isReturn) {
          prodMap[pName].units += qty;
          prodMap[pName].slipsCount += 1;
          prodMap[pName].clients[cName] = (prodMap[pName].clients[cName] || 0) + qty;
        }
        prodMap[pName].revenue += amt;
      });
    });

    // Find top product and reconcile dues for each client
    Object.values(clientMap).forEach((c) => {
      c.unpaid = Math.max(0, c.unpaid);
      c.paid = Math.max(0, c.billed - c.unpaid);
      let maxQty = -1;
      let topP = "-";
      Object.entries(prodMap).forEach(([pName, pData]) => {
        const clientQty = pData.clients[c.name] || 0;
        if (clientQty > maxQty && clientQty > 0) {
          maxQty = clientQty;
          topP = pName;
        }
      });
      c.topProduct = topP;
    });

    const sortedProducts = Object.values(prodMap).sort((a, b) => b.units - a.units);
    const sortedClients = Object.values(clientMap).sort((a, b) => b.billed - a.billed);
    const sortedTimeline = Object.values(dateMap).slice(-10);

    return {
      productAnalytics: sortedProducts,
      clientAnalytics: sortedClients,
      timelineAnalytics: sortedTimeline,
      clientNames: Array.from(clientSet),
    };
  }, [currentInvoices]);

  // Product x Client Matrix Data
  const matrixData = useMemo(() => {
    if (selectedMatrixClient === "all") {
      return productAnalytics.map((p) => ({
        name: p.name,
        units: p.units,
        revenue: p.revenue,
      }));
    }

    const targetClient = selectedMatrixClient;
    return productAnalytics
      .map((p) => {
        const unitsForClient = p.clients[targetClient] || 0;
        const avgRate = p.units > 0 ? p.revenue / p.units : 0;
        return {
          name: p.name,
          units: unitsForClient,
          revenue: Math.round(unitsForClient * avgRate),
        };
      })
      .filter((it) => it.units > 0);
  }, [productAnalytics, selectedMatrixClient]);

  // 6. Filtered Slips (cross-filtered by focusedStore when Store Spotlight is active)
  const storeScopedInvoices = useMemo(() => {
    if (!focusedStore) return currentInvoices;
    const target = focusedStore.trim().toLowerCase();
    return currentInvoices.filter(
      (inv) => formatCafeName(inv.customerName || "").trim().toLowerCase() === target
    );
  }, [currentInvoices, focusedStore]);

  const filteredInvoicesList = useMemo(() => {
    return storeScopedInvoices.filter((inv) => {
      // Status filter
      if (slipsStatusFilter === "pending" && inv.status !== "unpaid") return false;
      if (slipsStatusFilter === "paid" && inv.status !== "paid") return false;

      // Search query
      if (slipsSearchQuery.trim()) {
        const q = slipsSearchQuery.toLowerCase().trim();
        const matchesNumber =
          (inv.invoiceNumber || "").toLowerCase().includes(q) ||
          formatDispatchNumber(inv.invoiceNumber).toLowerCase().includes(q);
        const matchesName = (inv.customerName || "").toLowerCase().includes(q);
        return matchesNumber || matchesName;
      }
      return true;
    });
  }, [storeScopedInvoices, slipsStatusFilter, slipsSearchQuery]);

  const displayedInvoices = showAllInvoices ? filteredInvoicesList : filteredInvoicesList.slice(0, 6);

  const formatShortDispatchDate = (inv: InvoiceRecord) => {
    const d = parseRecordDate(inv);
    return isNaN(d.getTime()) ? inv.date : format(d, "dd MMM");
  };

  const getSlipItemsPreview = (inv: InvoiceRecord) => {
    const summary = summarizeB2BSlip(inv);
    if (summary.allItems.length === 0) return "No items listed";
    const delivered = summary.deliveredItems;
    const targetItems = delivered.length > 0 ? delivered : summary.returnedItems;
    const previewParts = targetItems.slice(0, 2).map((it) => `${capitalizeWords(it.name)} × ${it.qty}`);
    const extraCount = targetItems.length - 2;
    const prefix =
      summary.deliveredQty > 0
        ? `${summary.deliveredQty} pcs`
        : `${summary.returnedQty} returned`;
    return `${prefix} · ${previewParts.join(", ")}${extraCount > 0 ? ` +${extraCount} more` : ""}`;
  };

  // Time-of-day greeting
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  if (!isMounted) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3">
        <div className="w-9 h-9 rounded-full border-3 border-blue-600 border-t-transparent animate-spin" />
        <span className="text-xs font-semibold text-slate-500 uppercase tracking-widest">
          Loading B2B Supply Workspace...
        </span>
      </div>
    );
  }

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-4 sm:space-y-5">
      {/* ========================================================= */}
      {/* 1. TOP HEADER & PRIMARY ACTIONS                           */}
      {/* ========================================================= */}
      <div className="md:sticky md:top-0 z-20 w-full transition-all">
        {/* Top Grey Spacer above card only */}
        <div className="hidden md:block w-full h-3 bg-[#F8FAFC]" />

        {/* Card Container (Transparent background so corners never bleed grey) */}
        <div className="w-full px-1 sm:px-2 md:px-0">
          <div className="w-full px-3.5 sm:px-5 py-3 sm:py-3.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 bg-white rounded-2xl sm:rounded-3xl border border-[#E2E8F0] shadow-xs">
          {/* Store Identity & Welcome Message */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-blue-600 text-white flex items-center justify-center font-black text-lg sm:text-xl shadow-xs shrink-0 ring-4 ring-blue-50">
              <Truck size={18} className="sm:hidden" aria-hidden="true" />
              <Truck size={20} className="hidden sm:block" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h1 className="text-sm sm:text-lg font-black text-[#0F172A] tracking-tight truncate">
                  {formatCafeName(business?.name || "B2B Supply Hub")}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap shrink-0">
                  Verified B2B Hub
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#64748B] truncate mt-0.5">
                {isAdmin ? (
                  <>
                    <span className="sm:hidden">{greeting} · Wholesale dispatch &amp; profit</span>
                    <span className="hidden sm:inline">{greeting} · Wholesale dispatch operations &amp; profit analytics</span>
                  </>
                ) : (
                  <span>{greeting} · Wholesale dispatch operations</span>
                )}
              </p>
            </div>
          </div>

          {/* Primary Action Buttons (Period Switcher, Low Stock Pill, 3D Toggle & New Dispatch) */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between xl:justify-end gap-2 sm:gap-2.5 w-full xl:w-auto shrink-0">
            {isAdmin && (
              <div
                className="grid grid-cols-4 sm:inline-flex items-center gap-0.5 p-1 bg-slate-100 rounded-xl border border-slate-200/80 text-xs font-bold text-slate-600 w-full sm:w-auto"
                role="group"
                aria-label="Reporting period selector"
              >
                <Calendar size={12} className="text-slate-400 ml-1 mr-0.5 shrink-0 hidden sm:inline" aria-hidden="true" />
                {(
                  [
                    { id: "this_month", label: "This Month", shortLabel: "Month", title: "Current calendar month" },
                    { id: "last_30_days", label: "30d", shortLabel: "30d", title: "Last 30 days" },
                    { id: "last_7_days", label: "7d", shortLabel: "7d", title: "Last 7 days" },
                    { id: "all_time", label: "All", shortLabel: "All", title: "All time records" },
                  ] as const
                ).map((period) => {
                  const isActive = reportingPeriod === period.id;
                  return (
                    <button
                      key={period.id}
                      type="button"
                      onClick={() => setReportingPeriod(period.id)}
                      title={period.title}
                      className={cn(
                        "relative h-7 px-2 sm:px-2.5 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer text-[11px] font-bold whitespace-nowrap",
                        isActive ? "text-blue-700 font-extrabold" : "hover:text-slate-900"
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="b2b-period-pill"
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 440, damping: 32 }
                          }
                          className="absolute inset-0 rounded-lg bg-white shadow-2xs"
                        />
                      )}
                      <span className="relative z-10 sm:hidden">{period.shortLabel}</span>
                      <span className="relative z-10 hidden sm:inline">{period.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className={cn(isAdmin ? "grid grid-cols-2 sm:flex" : "flex", "items-center gap-2 w-full sm:w-auto shrink-0")}>
              {/* Low Stock Alert Pill (Admin, Desktop) */}
              {isAdmin && lowStockAlertsCount > 0 && (
                <Link
                  href="/b2b/products?tab=materials&filter=low"
                  className="hidden lg:inline-flex h-9 px-2.5 rounded-xl text-[11px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-all items-center gap-1 whitespace-nowrap"
                  title="Review low stock materials"
                >
                  <AlertCircle size={13} className="text-amber-600 shrink-0" aria-hidden="true" />
                  <span>{lowStockAlertsCount} Low Stock</span>
                </Link>
              )}

              {/* 3D City View Toggle (Admin Only) */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleToggle3D}
                  className={cn(
                    "relative w-full sm:w-auto h-9 px-3 sm:px-3.5 rounded-xl text-xs font-extrabold transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer border active:scale-95 group",
                    show3DCity
                      ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                      : "bg-gradient-to-r from-indigo-50 via-blue-50 to-violet-50 text-indigo-800 border-indigo-200/90 hover:border-indigo-400 hover:shadow-xs"
                  )}
                  title="Explore your partner stores in interactive 3D"
                >
                  {!show3DCity && (
                    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                    </span>
                  )}
                  <Layers
                    size={14}
                    className={cn(
                      "shrink-0 transition-transform duration-200 group-hover:scale-110",
                      show3DCity ? "text-emerald-400" : "text-indigo-600"
                    )}
                    aria-hidden="true"
                  />
                  <span>{show3DCity ? "Hide 3D City" : "3D City"}</span>
                </button>
              )}

              {/* Quick Action Button: New Dispatch Slip */}
              <Link
                href="/b2b/dispatch"
                className="w-full sm:w-auto h-9 justify-center px-3 sm:px-3.5 rounded-xl text-xs font-black bg-[#2563EB] hover:bg-blue-700 text-white transition-all shadow-xs inline-flex items-center gap-1.5 whitespace-nowrap active:scale-95 cursor-pointer ring-2 ring-blue-600/20"
              >
                <Plus size={15} className="shrink-0" aria-hidden="true" />
                <span>New Dispatch</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>

      <div className="w-full px-1 sm:px-2 md:px-0 pt-2.5 sm:pt-3 pb-6 space-y-5 sm:space-y-6">
        {/* Interactive Three.js 3D Supply City Dashboard (Admin Only) */}
        <AnimatePresence initial={false}>
          {isAdmin && show3DCity && (
            <motion.div
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: "easeOut" }}
              className="w-full"
            >
              <React.Suspense fallback={<B2BCitySkeleton />}>
                <B2BCityDashboard
                  bizId={bizId}
                  businessName={business?.name || "B2B Supply Hub"}
                  isVisible={show3DCity}
                />
              </React.Suspense>
            </motion.div>
          )}
        </AnimatePresence>

        {!isAdmin && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Today&apos;s Dispatches</p>
              <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">
                {invoices.filter((i) => i.date === format(new Date(), "yyyy-MM-dd")).length}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Unpaid Dispatches</p>
              <p className="text-xl font-black text-amber-600 mt-1 tabular-nums">
                {invoices.filter((i) => i.status === "unpaid").length}
              </p>
            </div>
            <Link
              href="/b2b/dispatch"
              className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 hover:border-blue-400 transition-all flex items-center justify-between gap-2"
            >
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Quick Action</p>
                <p className="text-xs sm:text-sm font-extrabold text-blue-900 mt-0.5">New Dispatch</p>
              </div>
              <Send size={16} className="text-blue-600 shrink-0" />
            </Link>
            <Link
              href="/b2b/payments"
              className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 hover:border-emerald-400 transition-all flex items-center justify-between gap-2"
            >
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Collections</p>
                <p className="text-xs sm:text-sm font-extrabold text-emerald-900 mt-0.5">Record Payment</p>
              </div>
              <CreditCard size={16} className="text-emerald-600 shrink-0" />
            </Link>
          </div>
        )}

        {isAdmin && (
          <>
        {/* Active Period Summary Line (compact, zero duplicate box) */}
        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-slate-500 font-medium">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-slate-700">Showing:</span>
            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-extrabold border border-blue-200/80 whitespace-nowrap">
              {periodDateRanges.dateBadge}
            </span>
          </div>
          <span className="tabular-nums whitespace-nowrap shrink-0">
            {currentInvoices.length} dispatch{currentInvoices.length === 1 ? "" : "es"} · {totalDeliveredPieces.toLocaleString("en-IN")} pcs
          </span>
        </div>

        {/* ========================================================= */}
        {/* 2. MOBILE-ONLY QUICK ACTION CARDS (Sidebar covers desktop) */}
        {/* ========================================================= */}
        <div className="grid grid-cols-2 md:hidden gap-2">
          <Link
            href="/b2b/dispatch"
            className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-white border border-[#E2E8F0] hover:border-blue-400 hover:shadow-xs transition-all flex items-center gap-2 sm:gap-3 group"
          >
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-blue-100">
              <Send size={15} className="sm:hidden" aria-hidden="true" />
              <Send size={18} className="hidden sm:block" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] xs:text-[11.5px] sm:text-xs font-black text-[#0F172A] block leading-tight truncate">
                <span className="xs:hidden">New Dispatch</span>
                <span className="hidden xs:inline">Sales Entry</span>
              </span>
              <span className="text-[9.5px] sm:text-[11px] text-[#64748B] block mt-0.5 truncate">
                <span className="xs:hidden">Dispatch</span>
                <span className="hidden xs:inline">New Dispatch</span>
              </span>
            </div>
          </Link>

          <Link
            href={lowStockAlertsCount > 0 ? "/b2b/products?tab=materials&filter=low" : "/b2b/products"}
            className={cn(
              "p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-white border hover:shadow-xs transition-all flex items-center gap-2 sm:gap-3 group",
              lowStockAlertsCount > 0
                ? "border-amber-300 hover:border-amber-400"
                : "border-[#E2E8F0] hover:border-blue-400"
            )}
          >
            <div className={cn(
              "w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border",
              lowStockAlertsCount > 0
                ? "bg-amber-50 text-amber-600 border-amber-200"
                : "bg-blue-50 text-blue-600 border-blue-100"
            )}>
              <Package size={15} className="sm:hidden" aria-hidden="true" />
              <Package size={18} className="hidden sm:block" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] xs:text-[11.5px] sm:text-xs font-black text-[#0F172A] block leading-tight truncate">
                  <span className="xs:hidden">Catalog</span>
                  <span className="hidden xs:inline">
                    {isInventoryOn ? "Products & Stock" : "Product Catalog"}
                  </span>
                </span>
                {lowStockAlertsCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-100 text-rose-700 border border-rose-200 shrink-0">
                    {lowStockAlertsCount} Low
                  </span>
                )}
              </div>
              <span className="text-[9.5px] sm:text-[11px] text-[#64748B] block mt-0.5 truncate">
                {lowStockAlertsCount > 0 ? "Tap to restock alerts" : "Pricing & Costs"}
              </span>
            </div>
          </Link>

          <Link
            href="/b2b/customers"
            className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-white border border-[#E2E8F0] hover:border-blue-400 hover:shadow-xs transition-all flex items-center gap-2 sm:gap-3 group"
          >
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-blue-100">
              <Store size={15} className="sm:hidden" aria-hidden="true" />
              <Store size={18} className="hidden sm:block" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] xs:text-[11.5px] sm:text-xs font-black text-[#0F172A] block leading-tight truncate">
                <span className="xs:hidden">Ledgers</span>
                <span className="hidden xs:inline">Client Ledgers</span>
              </span>
              <span className="text-[9.5px] sm:text-[11px] text-[#64748B] block mt-0.5 truncate">
                Dues &amp; History
              </span>
            </div>
          </Link>

          <Link
            href="/b2b/payments"
            className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-white border border-[#E2E8F0] hover:border-emerald-400 hover:shadow-xs transition-all flex items-center gap-2 sm:gap-3 group"
          >
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-emerald-100">
              <CreditCard size={15} className="sm:hidden" aria-hidden="true" />
              <CreditCard size={18} className="hidden sm:block" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] xs:text-[11.5px] sm:text-xs font-black text-[#0F172A] block leading-tight truncate">
                <span className="xs:hidden">Payments</span>
                <span className="hidden xs:inline">Record Payment</span>
              </span>
              <span className="text-[9.5px] sm:text-[11px] text-[#64748B] block mt-0.5 truncate">
                Clear Balances
              </span>
            </div>
          </Link>
        </div>

        {/* ========================================================= */}
        {/* 3. BUSINESS KPI CARDS (ANIMATED & TACTILE)                */}
        {/* ========================================================= */}
        <div className="grid grid-cols-2 max-[359px]:grid-cols-1 xl:grid-cols-4 gap-2.5 sm:gap-4">
          {/* Card 1: Gross Billed Sales */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.25, delay: 0 }}
          >
            <Link
              href="/b2b/dispatch?tab=history"
              className="h-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white border border-[#E2E8F0] hover:border-blue-300 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all flex flex-col justify-between group"
            >
              <div className="flex items-center justify-between gap-1 sm:gap-1.5">
                <p className="text-[10px] sm:text-[11px] font-bold text-[#64748B] uppercase tracking-wider leading-tight">
                  <span className="sm:hidden">Gross Sales</span>
                  <span className="hidden sm:inline">Gross Billed Sales</span>
                </p>
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold shrink-0 border border-blue-100 group-hover:scale-105 transition-transform">
                  <TrendingUp size={14} className="sm:hidden" aria-hidden="true" />
                  <TrendingUp size={16} className="hidden sm:block" aria-hidden="true" />
                </div>
              </div>
              <div className="mt-2 sm:mt-2.5">
                <h3 className="text-lg sm:text-2xl font-black text-[#0F172A] tabular-nums tracking-tight">
                  <AnimatedNumber value={grossSales} prefix="₹" />
                </h3>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mt-1 sm:mt-1.5 gap-0.5 sm:gap-1 text-xs">
                  <span className="text-[#64748B] font-semibold text-[10.5px] sm:text-xs truncate">
                    {currentInvoices.length} dispatch{currentInvoices.length === 1 ? "" : "es"}
                  </span>
                  {salesDeltaPct !== null ? (
                    <span
                      className={cn(
                        "text-[9.5px] sm:text-[10px] font-extrabold px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0 w-fit",
                        salesDeltaPct >= 0
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-rose-50 text-rose-700 border border-rose-200"
                      )}
                    >
                      {salesDeltaPct >= 0 ? "+" : ""}{salesDeltaPct}% vs {periodDateRanges.prevLabel}
                    </span>
                  ) : (
                    <span className="text-[9.5px] sm:text-[10px] text-blue-600 font-bold whitespace-nowrap shrink-0">
                      {periodDateRanges.shortLabel}
                    </span>
                  )}
                </div>
                {grossSales > 0 && (
                  <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden" title={`${collectionRate}% collected in this period`}>
                    <motion.div
                      initial={prefersReducedMotion ? { width: `${Math.min(100, Math.max(0, collectionRate))}%` } : { width: 0 }}
                      animate={{ width: `${Math.min(100, Math.max(0, collectionRate))}%` }}
                      transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 20 }}
                      className="h-full rounded-full bg-emerald-500"
                    />
                  </div>
                )}
              </div>
            </Link>
          </motion.div>

          {/* Card 2: Take-Home Profit (Honest zero-expense state) */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.25, delay: prefersReducedMotion ? 0 : 0.045 }}
          >
            <Link
              href="/b2b/expenses"
              className={cn(
                "h-full p-3 sm:p-4 rounded-xl sm:rounded-2xl border shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all flex flex-col justify-between group",
                !hasLoggedExpenses && grossSales > 0
                  ? "bg-amber-50/45 border-amber-200/90 hover:border-amber-400"
                  : isProfitPositive
                  ? "bg-emerald-50/70 border-emerald-200/90 hover:border-emerald-400"
                  : "bg-rose-50/80 border-rose-200/90 hover:border-rose-400"
              )}
            >
              <div className="flex items-center justify-between gap-1 sm:gap-1.5">
                <p className={cn(
                  "text-[10px] sm:text-[11px] font-bold uppercase tracking-wider leading-tight",
                  !hasLoggedExpenses && grossSales > 0
                    ? "text-amber-800"
                    : isProfitPositive
                    ? "text-emerald-800"
                    : "text-rose-800"
                )}>
                  <span className="sm:hidden">Net Profit</span>
                  <span className="hidden sm:inline">Take-Home Profit</span>
                </p>
                <div className={cn(
                  "w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl flex items-center justify-center font-bold shadow-2xs shrink-0 text-white group-hover:scale-105 transition-transform",
                  !hasLoggedExpenses && grossSales > 0
                    ? "bg-amber-500"
                    : isProfitPositive
                    ? "bg-emerald-600"
                    : "bg-rose-600"
                )}>
                  {isProfitPositive ? (
                    <>
                      <TrendingUp size={14} className="sm:hidden" aria-hidden="true" />
                      <TrendingUp size={16} className="hidden sm:block" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <TrendingDown size={14} className="sm:hidden" aria-hidden="true" />
                      <TrendingDown size={16} className="hidden sm:block" aria-hidden="true" />
                    </>
                  )}
                </div>
              </div>
              <div className="mt-2 sm:mt-2.5">
                <h3 className={cn(
                  "text-lg sm:text-2xl font-black tabular-nums tracking-tight",
                  !hasLoggedExpenses && grossSales > 0
                    ? "text-slate-900"
                    : isProfitPositive
                    ? "text-emerald-700"
                    : "text-rose-600"
                )}>
                  <AnimatedNumber
                    value={Math.round(netProfit)}
                    prefix={hasLoggedExpenses && isProfitPositive ? "+₹" : "₹"}
                  />
                </h3>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mt-1 sm:mt-1.5 gap-0.5 sm:gap-1 text-xs">
                  {!hasLoggedExpenses && grossSales > 0 ? (
                    <>
                      <span className="font-bold text-[10.5px] sm:text-xs text-amber-800 truncate">
                        No costs logged
                      </span>
                      <span className="text-[9.5px] sm:text-[10px] font-extrabold text-blue-700 whitespace-nowrap shrink-0 group-hover:translate-x-0.5 transition-transform">
                        + Add Expense →
                      </span>
                    </>
                  ) : (
                    <>
                      <span className={cn(
                        "font-bold text-[10.5px] sm:text-xs truncate",
                        isProfitPositive ? "text-emerald-700" : "text-rose-600"
                      )}>
                        {netMargin}% profit margin
                      </span>
                      <span className="text-[9.5px] sm:text-[10px] text-slate-500 font-semibold truncate" title="Total operating expenses and spoilage">
                        {isInventoryOn && periodWastageLoss > 0
                          ? `Cost+Waste: ₹${Math.round(totalRawCost + periodWastageLoss).toLocaleString("en-IN")}`
                          : `Cost: ₹${Math.round(totalRawCost).toLocaleString("en-IN")}`}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </Link>
          </motion.div>

          {/* Card 3: Pending Client Dues (All-Time Unsettled Receivables + Animated Collection Ring) */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.25, delay: prefersReducedMotion ? 0 : 0.09 }}
          >
            <Link
              href="/b2b/customers"
              className="h-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white border border-[#E2E8F0] hover:border-rose-300 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all flex flex-col justify-between group"
            >
              <div className="flex items-center justify-between gap-1 sm:gap-1.5">
                <p className="text-[10px] sm:text-[11px] font-bold text-[#64748B] uppercase tracking-wider leading-tight">
                  <span className="sm:hidden">Pending Dues</span>
                  <span className="hidden sm:inline">Pending Client Dues</span>
                </p>
                {grossSales > 0 ? (
                  <CollectionRing percentage={collectionRate} size={32} strokeWidth={3.2} />
                ) : (
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold shrink-0 border border-rose-100">
                    <AlertCircle size={14} className="sm:hidden" aria-hidden="true" />
                    <AlertCircle size={16} className="hidden sm:block" aria-hidden="true" />
                  </div>
                )}
              </div>
              <div className="mt-2.5">
                <h3 className="text-lg sm:text-2xl font-black text-rose-600 tabular-nums tracking-tight">
                  <AnimatedNumber value={allTimePendingDues} prefix="₹" />
                </h3>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mt-1 sm:mt-1.5 gap-0.5 sm:gap-1 text-xs">
                  <span className="text-[#64748B] font-semibold text-[10.5px] sm:text-xs truncate">
                    {allTimeOwingStoresCount} store{allTimeOwingStoresCount === 1 ? "" : "s"} owing · all time
                  </span>
                  <span className="text-[9.5px] sm:text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-200 whitespace-nowrap shrink-0 w-fit">
                    {collectionRate}% Collected
                  </span>
                </div>
              </div>
            </Link>
          </motion.div>

          {/* Card 4: Dispatched Volume */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.25, delay: prefersReducedMotion ? 0 : 0.135 }}
          >
            <Link
              href="/b2b/dispatch?tab=history"
              className="h-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white border border-[#E2E8F0] hover:border-blue-300 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all flex flex-col justify-between group"
            >
              <div className="flex items-center justify-between gap-1 sm:gap-1.5">
                <p className="text-[10px] sm:text-[11px] font-bold text-[#64748B] uppercase tracking-wider leading-tight">
                  Dispatched Units
                </p>
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold shrink-0 border border-blue-100 group-hover:scale-105 transition-transform">
                  <Boxes size={14} className="sm:hidden" aria-hidden="true" />
                  <Boxes size={16} className="hidden sm:block" aria-hidden="true" />
                </div>
              </div>
              <div className="mt-2.5">
                <h3 className="text-lg sm:text-2xl font-black text-[#0F172A] tabular-nums tracking-tight">
                  <AnimatedNumber value={totalDeliveredPieces} suffix=" pcs" />
                </h3>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mt-1 sm:mt-1.5 gap-0.5 sm:gap-1 text-xs">
                  <span className="text-blue-600 font-semibold text-[10.5px] sm:text-xs truncate">
                    {clientAnalytics.length} active store{clientAnalytics.length === 1 ? "" : "s"}
                  </span>
                  <span className="text-[9.5px] sm:text-[10px] text-slate-500 font-bold truncate">
                    Avg {avgPiecesPerSlip} pcs/slip
                  </span>
                </div>
              </div>
            </Link>
          </motion.div>
        </div>

        {/* ========================================================= */}
        {/* 3B. DEDICATED INVENTORY & INGREDIENT ALERTS SPACE         */}
        {/* ========================================================= */}
        <ChannelStockAlertsCard
          bizId={bizId}
          channel="b2b"
          isInventoryOn={isInventoryOn}
          materials={b2bInv?.materials || []}
          recipes={b2bInv?.recipes || []}
          products={Array.isArray(cloudData?.products) ? cloudData.products : []}
          currencySymbol={business?.currency_symbol || "₹"}
          manageHref="/b2b/products?tab=materials&filter=low"
          catalogHref="/b2b/products"
        />
          </>
        )}

        {/* ========================================================= */}
        {/* ZONE 2: DAILY OPERATIONS SPLIT                            */}
        {/* Left (7 cols): Unified Partner Stores & Dues              */}
        {/* Right (5 cols): Recent Dispatches with Item Previews      */}
        {/* ========================================================= */}
        <div className={cn("grid grid-cols-1 gap-4 sm:gap-5", isAdmin && "lg:grid-cols-12 items-stretch")}>
          {isAdmin && (
            <div className="lg:col-span-7 min-w-0">
              <StoreActivityMonitor
                invoices={invoices}
                stores={stores}
                focusedStore={focusedStore}
                onToggleStoreFocus={handleToggleStoreFocus}
                onSelectClient={(cName) => {
                  setSelectedMatrixClient(cName);
                  setActiveChartTab("matrix");
                  const el = document.getElementById("b2b-visual-intelligence");
                  el?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              />
            </div>
          )}

          {/* Right Column: Recent Delivery Slips with Quick-Inspector Modal */}
          <div className={cn("bg-white p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-[#E2E8F0] shadow-xs flex flex-col", isAdmin && "lg:col-span-5")}>
            <div className="flex items-center justify-between gap-2 border-b border-[#F1F5F9] pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                  <Clock size={16} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm sm:text-[15px] text-[#0F172A] tracking-tight whitespace-nowrap">
                    Recent Dispatches
                  </h3>
                </div>
              </div>
              <Link
                href="/b2b/dispatch?tab=history"
                className="text-[11px] sm:text-xs font-bold text-blue-600 hover:underline whitespace-nowrap shrink-0"
              >
                History ({currentInvoices.length}) →
              </Link>
            </div>

            {/* Active Store Spotlight Banner (Animated Cross-Filter Chip) */}
            <AnimatePresence initial={false}>
              {focusedStore && (
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
                  className="overflow-hidden"
                >
                  <div className="mt-2.5 px-2.5 py-1.5 rounded-xl bg-blue-50/90 border border-blue-200 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-blue-900 font-semibold truncate flex items-center gap-1.5">
                      <Store size={12} className="text-blue-600 shrink-0" aria-hidden="true" />
                      <span>
                        Spotlight: <strong className="font-extrabold">{focusedStore}</strong> ({storeScopedInvoices.length})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setFocusedStore(null);
                        setSelectedMatrixClient("all");
                      }}
                      className="inline-flex items-center gap-0.5 text-[10.5px] font-extrabold text-blue-700 hover:text-blue-900 px-1.5 py-0.5 rounded-md hover:bg-blue-100 transition-colors cursor-pointer shrink-0"
                    >
                      <span>Clear</span>
                      <X size={11} aria-hidden="true" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Quick Filter Tabs + Search */}
            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-stretch xl:items-center justify-between gap-2 pt-3 pb-2">
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg text-[11px] font-bold overflow-x-auto scrollbar-none w-full sm:w-auto lg:w-full xl:w-auto">
                {(
                  [
                    {
                      id: "all" as const,
                      label: `All (${storeScopedInvoices.length})`,
                      activeText: "text-slate-900 font-extrabold",
                    },
                    {
                      id: "pending" as const,
                      label: `Pending (${storeScopedInvoices.filter((i) => i.status === "unpaid").length})`,
                      activeText: "text-rose-700 font-extrabold",
                    },
                    {
                      id: "paid" as const,
                      label: `Paid (${storeScopedInvoices.filter((i) => i.status === "paid").length})`,
                      activeText: "text-emerald-700 font-extrabold",
                    },
                  ]
                ).map((tab) => {
                  const isActive = slipsStatusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSlipsStatusFilter(tab.id)}
                      className={cn(
                        "relative flex-1 sm:flex-initial text-center px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap",
                        isActive ? tab.activeText : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="b2b-slips-status-pill"
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 440, damping: 32 }
                          }
                          className="absolute inset-0 rounded-md bg-white shadow-2xs"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-40 lg:w-full xl:w-36 shrink-0">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="text"
                  value={slipsSearchQuery}
                  onChange={(e) => setSlipsSearchQuery(e.target.value)}
                  placeholder="Slip # or store..."
                  aria-label="Filter dispatches by dispatch number or store name"
                  className="w-full pl-7 pr-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Slips List (Click any row to open Quick-Inspector Modal) */}
            <div
              className={cn(
                "divide-y divide-slate-100 flex-1 overflow-x-hidden pr-0.5",
                showAllInvoices ? "max-h-[470px] overflow-y-auto" : "overflow-y-visible"
              )}
            >
              {displayedInvoices.map((inv, idx) => {
                const remainingDue = getB2BSlipRemainingDue(inv);
                const isPartiallyPaid =
                  inv.status !== "paid" &&
                  remainingDue > 0 &&
                  remainingDue < Math.abs(Number(inv.totalAmount || 0));

                return (
                  <motion.button
                    key={inv.id}
                    type="button"
                    onClick={() => setPreviewSlip(inv)}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: prefersReducedMotion ? 0 : 0.16,
                      delay: prefersReducedMotion ? 0 : Math.min(idx * 0.025, 0.12),
                    }}
                    className="w-full text-left py-2.5 px-2 rounded-xl hover:bg-blue-50/45 transition-colors flex items-start justify-between gap-2.5 group cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-bold text-blue-600 whitespace-nowrap text-[11px] group-hover:underline">
                          {formatDispatchNumber(inv.invoiceNumber)}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-extrabold text-xs sm:text-[13px] text-[#0F172A] tracking-tight truncate">
                          {formatCafeName(inv.customerName)}
                        </span>
                        <Eye
                          size={11.5}
                          className="text-blue-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                      <p className="text-[11px] text-slate-600 font-medium truncate">
                        {getSlipItemsPreview(inv)}
                      </p>
                      <span className="text-[10px] text-slate-400 font-medium block">
                        {formatShortDispatchDate(inv)}
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-black text-[#0F172A] text-xs sm:text-[13px] block whitespace-nowrap tabular-nums">
                        ₹{inv.totalAmount.toLocaleString("en-IN")}
                      </span>
                      <span
                        className={cn(
                          "text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-full inline-block mt-0.5 whitespace-nowrap tabular-nums",
                          inv.status === "paid"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : isPartiallyPaid
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : "bg-rose-50 text-rose-700 border border-rose-200"
                        )}
                      >
                        {inv.status === "paid"
                          ? "Paid"
                          : isPartiallyPaid
                          ? `₹${Math.round(remainingDue).toLocaleString("en-IN")} Due`
                          : "Pending"}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
              {displayedInvoices.length === 0 && (
                <div className="py-8 px-2 text-center text-slate-400 text-xs font-semibold">
                  No dispatches found matching your filters.
                </div>
              )}
            </div>

            {filteredInvoicesList.length > 6 && (
              <div className="pt-2.5 mt-2 text-center border-t border-slate-100 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => setShowAllInvoices(!showAllInvoices)}
                  className="text-xs font-bold text-blue-600 hover:underline cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                >
                  {showAllInvoices ? (
                    <>
                      <span>Show Recent 6</span>
                      <ChevronUp size={13} aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <span>+{filteredInvoicesList.length - 6} more · Expand</span>
                      <ChevronDown size={13} aria-hidden="true" />
                    </>
                  )}
                </button>
                <span className="text-slate-300">·</span>
                <Link
                  href="/b2b/dispatch?tab=history"
                  className="text-xs font-bold text-slate-600 hover:text-blue-600 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  Invoices Table →
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* ========================================================= */}
        {/* ZONE 3: CRISP PRODUCT & CLIENT INTELLIGENCE               */}
        {/* ========================================================= */}
        {isAdmin && (
          <div id="b2b-visual-intelligence" className="scroll-mt-24">
            <DispatchClientIntelligence
              activeChartTab={activeChartTab}
              setActiveChartTab={setActiveChartTab}
              productAnalytics={productAnalytics}
              clientAnalytics={clientAnalytics}
              timelineAnalytics={timelineAnalytics}
              clientNames={clientNames}
              matrixData={matrixData}
              selectedMatrixClient={selectedMatrixClient}
              setSelectedMatrixClient={(client) => {
                setSelectedMatrixClient(client);
                setFocusedStore(client === "all" ? null : client);
              }}
              periodDateRanges={periodDateRanges}
              totalDeliveredPieces={totalDeliveredPieces}
              grossSales={grossSales}
              pendingDues={allTimePendingDues}
            />
          </div>
        )}
      </div>

      {/* In-Place Dispatch Slip Quick-Inspector Modal */}
      <DispatchQuickPreviewModal
        slip={previewSlip}
        onClose={() => setPreviewSlip(null)}
        business={business}
        isAdmin={isAdmin}
        onFocusStore={(storeName) => {
          setFocusedStore(storeName);
          setSelectedMatrixClient(storeName);
        }}
      />
    </div>
  );
}
