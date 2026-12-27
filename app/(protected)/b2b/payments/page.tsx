"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useIsStoreAdmin } from "@/lib/hooks/useIsStoreAdmin";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils/cn";
import { supabaseClient } from "@/lib/supabaseClient";
import { format } from "date-fns";
import {
  CreditCard, Plus, CheckCircle2, Clock, AlertCircle,
  Search, ArrowRight, Store, DollarSign, Send, Filter,
  X, Building2, History, Receipt, RotateCcw
} from "lucide-react";
import {
  formatCafeName,
  computeB2BPaymentAllocations,
  computeB2BLedgerTotals,
  getB2BSlipRemainingDue,
  getSlipDate,
  toLocalIsoDate,
} from "@/lib/utils/bakerUtils";
import {
  buildWhatsAppPaymentLines,
  resolveBusinessPaymentContact,
  summarizeB2BSlip,
  formatSlipDisplayDate,
  formatSlipTime,
  formatDispatchNumber,
} from "@/lib/utils/b2bSlipWhatsapp";
import { resolveStoreWhatsAppConfig } from "@/lib/whatsapp/whatsappConfig";
import { openWhatsAppDeepLink } from "@/lib/whatsapp/deepLink";
import { fetchB2BClients, B2B_CUSTOMERS_UPDATED_EVENT } from "@/lib/services/b2bClients";
import { SelectDropdown, SelectOption } from "@/components/ui/SelectDropdown";
import { useB2BWorkspace, useRecordPaymentMutation } from "@/lib/hooks/useB2BData";

export interface BakerPaymentRecord {
  id: string;
  storeName: string;
  amount: number;
  paymentMode: string;
  date: string;
  invoiceNumber?: string;
  notes?: string;
}

export default function BakerPaymentsPage() {
  const { business } = useTenant();
  const { isAdmin } = useIsStoreAdmin();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const initialStore = searchParams?.get("store") || "";
  const initialAction = searchParams?.get("action") || "";
  const bizId = business?.id || "default";

  // Authoritative cloud workspace data & mutation hook via TanStack Query
  const { data: cloudWorkspace } = useB2BWorkspace(bizId);
  const recordPaymentMutation = useRecordPaymentMutation(bizId);

  const [invoices, setInvoices] = useState<any[]>(() => {
    if (Array.isArray(cloudWorkspace?.invoices) && cloudWorkspace.invoices.length > 0) {
      return cloudWorkspace.invoices;
    }
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const raw = localStorage.getItem(`bftone_b2b_dispatches_${bizId}`) || localStorage.getItem(`bftone_invoices_${bizId}`);
        if (raw) return JSON.parse(raw);
      } catch {}
    }
    return [];
  });
  const [stores, setStores] = useState<any[]>(() => {
    if (Array.isArray(cloudWorkspace?.stores) && cloudWorkspace.stores.length > 0) {
      return cloudWorkspace.stores;
    }
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const raw = localStorage.getItem(`bftone_customers_${bizId}`);
        if (raw) return JSON.parse(raw);
      } catch {}
    }
    return [];
  });
  const [paymentsHistory, setPaymentsHistory] = useState<BakerPaymentRecord[]>(() => {
    if (Array.isArray(cloudWorkspace?.payments) && cloudWorkspace.payments.length > 0) {
      return cloudWorkspace.payments.map((p: any) => ({
        id: String(p.id || `pay-${Date.now()}`),
        storeName: String(p.storeName || p.client_name || "Partner Store"),
        amount: Number(p.amount || 0),
        paymentMode: String(p.paymentMode || p.payment_method || "UPI"),
        date: String(p.date || ""),
        invoiceNumber: p.invoiceNumber || p.reference_no || undefined,
        notes: p.notes || "",
      }));
    }
    if (typeof window !== "undefined" && bizId && bizId !== "default") {
      try {
        const raw = localStorage.getItem(`bftone_baker_payments_${bizId}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed.map((p: any) => ({
              id: String(p.id || `pay-${Date.now()}`),
              storeName: String(p.storeName || p.client_name || "Partner Store"),
              amount: Number(p.amount || 0),
              paymentMode: String(p.paymentMode || p.payment_method || "UPI"),
              date: String(p.date || ""),
              invoiceNumber: p.invoiceNumber || p.reference_no || undefined,
              notes: p.notes || "",
            }));
          }
        }
      } catch {}
    }
    return [];
  });

  // Main Tracking Filters
  const [selectedStoreFilter, setSelectedStoreFilter] = useState<string>(initialStore || "all");
  const [statusFilter, setStatusFilter] = useState<"all" | "unpaid" | "paid">("unpaid");
  const [activeTab, setActiveTab] = useState<"slips" | "history">("slips");
  const [searchQuery, setSearchQuery] = useState("");

  // Record Payment Modal
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [selectedInvoiceNumber, setSelectedInvoiceNumber] = useState<string | null>(null);
  const [selectedStoreName, setSelectedStoreName] = useState(initialStore);
  const [amountReceived, setAmountReceived] = useState("");
  const [paymentMode, setPaymentMode] = useState("UPI (GPay / PhonePe)");
  const [notes, setNotes] = useState("");

  const normalizePaymentRow = (p: any): BakerPaymentRecord => ({
    id: String(p.id || `pay-${Date.now()}`),
    storeName: String(p.storeName || p.client_name || "Partner Store"),
    amount: Number(p.amount || 0),
    paymentMode: String(p.paymentMode || p.payment_method || "UPI"),
    date: String(p.date || ""),
    invoiceNumber: p.invoiceNumber || p.reference_no || undefined,
    notes: p.notes || "",
  });

  // Load Invoices & Stores
  useEffect(() => {
    try {
      const storedInvs = localStorage.getItem(`bftone_b2b_dispatches_${bizId}`) || localStorage.getItem(`bftone_invoices_${bizId}`);
      if (storedInvs) {
        setInvoices(JSON.parse(storedInvs));
      }

      const storedCusts = localStorage.getItem(`bftone_customers_${bizId}`);
      if (storedCusts) {
        setStores(JSON.parse(storedCusts));
      }

      const storedPayments = localStorage.getItem(`bftone_baker_payments_${bizId}`);
      if (storedPayments) {
        const parsed = JSON.parse(storedPayments);
        if (Array.isArray(parsed)) setPaymentsHistory(parsed.map(normalizePaymentRow));
      }
    } catch {}

    // Synchronize cloud data from TanStack Query
    if (cloudWorkspace) {
      if (Array.isArray(cloudWorkspace.payments) && cloudWorkspace.payments.length > 0) {
        setPaymentsHistory(cloudWorkspace.payments.map(normalizePaymentRow));
      }
      if (Array.isArray(cloudWorkspace.invoices) && cloudWorkspace.invoices.length > 0) {
        setInvoices(cloudWorkspace.invoices);
      }
      if (Array.isArray(cloudWorkspace.stores) && cloudWorkspace.stores.length > 0) {
        setStores(cloudWorkspace.stores);
      }
    }

    // Stores stay warm via useB2BWorkspace cache + B2B_CUSTOMERS_UPDATED_EVENT (zero redundant mount fetch)

    const handleStoresUpdated = (e: any) => {
      if (e?.detail?.clients) {
        setStores(e.detail.clients);
      }
    };
    window.addEventListener(B2B_CUSTOMERS_UPDATED_EVENT, handleStoresUpdated);

    return () => {
      window.removeEventListener(B2B_CUSTOMERS_UPDATED_EVENT, handleStoresUpdated);
    };
  }, [bizId, business?.id]);

  // Synchronize cloud data reactively from TanStack Query
  useEffect(() => {
    if (cloudWorkspace) {
      const hasServerSource = Boolean(cloudWorkspace.source);
      if (Array.isArray(cloudWorkspace.payments) && (hasServerSource || cloudWorkspace.payments.length > 0)) {
        setPaymentsHistory(cloudWorkspace.payments.map(normalizePaymentRow));
      }
      if (Array.isArray(cloudWorkspace.invoices) && (hasServerSource || cloudWorkspace.invoices.length > 0)) {
        setInvoices(cloudWorkspace.invoices);
      }
      if (Array.isArray(cloudWorkspace.stores) && (hasServerSource || cloudWorkspace.stores.length > 0)) {
        setStores(cloudWorkspace.stores);
      }
    }
  }, [cloudWorkspace]);

  // Synchronize cross-tab or local storage updates
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === `bftone_invoices_${bizId}` && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) setInvoices(parsed);
        } catch {}
      }
      if (e.key === `bftone_customers_${bizId}` && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) setStores(parsed);
        } catch {}
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [bizId]);

  // Synchronize when initialStore query param updates
  useEffect(() => {
    if (initialStore) {
      setSelectedStoreFilter(initialStore);
      if (initialAction === "record") {
        setSelectedInvoiceId(null);
        setSelectedInvoiceNumber(null);
        setSelectedStoreName(initialStore);
        setIsRecordModalOpen(true);
      }
    }
  }, [initialStore, initialAction]);

  // Build unique list of available stores from both registered stores and invoices
  const availableStores = useMemo(() => {
    const storeNamesSet = new Set<string>();
    stores.forEach((s) => {
      if (s.name?.trim()) storeNamesSet.add(s.name.trim());
    });
    invoices.forEach((inv) => {
      const name = inv.customerName || inv.client_name;
      if (name?.trim()) storeNamesSet.add(name.trim());
    });
    return Array.from(storeNamesSet).sort((a, b) => a.localeCompare(b));
  }, [stores, invoices]);

  // Per-store metrics map
  const storeStats = useMemo(() => {
    const map: Record<
      string,
      {
        totalBilled: number;
        unpaidDues: number;
        paidAmount: number;
        unpaidCount: number;
        paidCount: number;
        phone?: string;
      }
    > = {};

    availableStores.forEach((storeName) => {
      const storeInvs = invoices.filter((inv) => {
        const invName = (inv.customerName || inv.client_name || "").toLowerCase().trim();
        const sName = storeName.toLowerCase().trim();
        return invName === sName || (invName && sName && (invName.replace(/[^a-z0-9]/g, "") === sName.replace(/[^a-z0-9]/g, "")));
      });
      const storeObj = stores.find((s) => (s.name || "").toLowerCase().trim() === storeName.toLowerCase().trim());

      const totals = computeB2BLedgerTotals(storeInvs);

      map[storeName] = {
        totalBilled: totals.totalBilled,
        unpaidDues: totals.unpaidDues,
        paidAmount: totals.collectedAmount,
        unpaidCount: totals.unpaidCount,
        paidCount: totals.paidCount,
        phone: storeObj?.phone || storeInvs[0]?.customerPhone || storeInvs[0]?.client_phone,
      };
    });

    return map;
  }, [availableStores, stores, invoices]);

  // Open modal prefilled from a specific delivery slip or return slip (uses remaining unsettled balance, not full slip total)
  const handleOpenRecordPaymentModal = (inv: any) => {
    setSelectedInvoiceId(inv.id);
    setSelectedInvoiceNumber(inv.invoiceNumber);
    setSelectedStoreName(inv.customerName);
    const isRet = (inv.totalAmount || 0) < 0 || Boolean(inv.isReturn) || (inv.invoiceNumber || "").startsWith("RET-");
    const remainingAbs = Math.abs(getB2BSlipRemainingDue(inv));
    const positiveAmt = remainingAbs > 0 ? remainingAbs : Math.abs(inv.totalAmount || 0);
    setAmountReceived(String(positiveAmt));
    const displayNo = formatDispatchNumber(inv.invoiceNumber);
    setNotes(isRet ? `Refund / credit settled for return note ${displayNo}` : `Settlement for dispatch ${displayNo}`);
    setPaymentMode(isRet ? "Cash Refund" : "UPI (GPay / PhonePe)");
    setIsRecordModalOpen(true);
  };

  // Open generic record payment modal (defaults to current store filter if selected)
  const handleOpenNewPaymentModal = () => {
    const defaultStore =
      selectedStoreFilter !== "all"
        ? selectedStoreFilter
        : stores[0]?.name || availableStores[0] || "";

    setSelectedInvoiceId(null);
    setSelectedInvoiceNumber(null);
    setSelectedStoreName(defaultStore);
    const storeDues = storeStats[defaultStore]?.unpaidDues;
    setAmountReceived(storeDues && storeDues > 0 ? String(storeDues) : "");
    setNotes(storeDues && storeDues > 0 ? `Clearing balance for ${defaultStore}` : "");
    setPaymentMode("UPI (GPay / PhonePe)");
    setIsRecordModalOpen(true);
  };

  // Record Payment / Refund Settlement Submit
  const handleRecordPaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amountReceived);
    if (!selectedStoreName || isNaN(amt) || amt <= 0) {
      toast({ title: "Invalid Amount", description: "Please enter a valid amount.", variant: "error" });
      return;
    }

    const isRetSlip = Boolean(
      selectedInvoiceId &&
      invoices.some((inv) => inv.id === selectedInvoiceId && ((inv.totalAmount || 0) < 0 || inv.isReturn || (inv.invoiceNumber || "").startsWith("RET-")))
    );

    // 1. Allocate payment FIFO (oldest unpaid first, matching server) or onto the chosen reference slip
    const matchedStoreObj = stores.find(
      (s) => (s.name || "").toLowerCase().trim() === selectedStoreName.toLowerCase().trim()
    );
    const signedAmt = isRetSlip ? -amt : amt;
    const fifoCandidates = [...invoices]
      .filter((inv) => String(inv?.status || "").toLowerCase() !== "paid")
      .sort((a, b) => getSlipDate(a).getTime() - getSlipDate(b).getTime());

    const allocations = computeB2BPaymentAllocations({
      slips: fifoCandidates,
      amount: signedAmt,
      clientName: selectedStoreName,
      clientId: matchedStoreObj?.id,
      referenceNo: selectedInvoiceNumber || undefined,
    });
    const allocMap = new Map(allocations.map((a) => [a.id, a.amount]));

    const nextInvoices = invoices.map((inv) => {
      const applied = allocMap.get(inv.id);
      if (!applied) return inv;
      const rawTotal = Number(inv.totalAmount ?? inv.total_amount ?? 0);
      const absTotal = Math.abs(rawTotal);
      const curPaid = Math.max(0, Number(inv.paidAmount ?? inv.paid_amount ?? 0));
      const nextPaid = Math.round(Math.min(absTotal, curPaid + applied) * 100) / 100;
      const remAbs = Math.round(Math.max(0, absTotal - nextPaid) * 100) / 100;
      const nextDue = rawTotal < 0 ? -remAbs : remAbs;
      const nextStatus = remAbs <= 0 ? "paid" : "unpaid";
      return {
        ...inv,
        status: nextStatus,
        paidAmount: nextPaid,
        paid_amount: nextPaid,
        balanceDue: nextDue,
        balance_due: nextDue,
      };
    });

    setInvoices(nextInvoices);
    try {
      localStorage.setItem(`bftone_b2b_dispatches_${bizId}`, JSON.stringify(nextInvoices));
      localStorage.setItem(`bftone_invoices_${bizId}`, JSON.stringify(nextInvoices));
    } catch {}

    // 2. Add to payment history (negative for refund payout so ledger balances correctly)
    const newRecord: BakerPaymentRecord = {
      id: `pay-${Date.now()}`,
      storeName: selectedStoreName,
      amount: isRetSlip ? -amt : amt,
      paymentMode,
      date: format(new Date(), "MMM dd, yyyy"),
      invoiceNumber: selectedInvoiceNumber || undefined,
      notes: notes.trim() || (selectedInvoiceNumber ? (isRetSlip ? `Refund settled for return note ${formatDispatchNumber(selectedInvoiceNumber)}` : `Settlement for dispatch ${formatDispatchNumber(selectedInvoiceNumber)}`) : "Account balance clearance"),
    };

    const nextHistory = [newRecord, ...paymentsHistory];
    setPaymentsHistory(nextHistory);
    try {
      localStorage.setItem(`bftone_baker_payments_${bizId}`, JSON.stringify(nextHistory));
    } catch {}

    // Asynchronously persist payment transaction & reconciled invoices to Supabase
    recordPaymentMutation.mutateAsync({
      payment: {
        id: newRecord.id,
        client_id: matchedStoreObj?.id || "",
        client_name: newRecord.storeName,
        amount: newRecord.amount,
        payment_method: newRecord.paymentMode,
        reference_no: newRecord.invoiceNumber || "",
        notes: newRecord.notes,
        date: toLocalIsoDate(new Date()),
        dateIso: toLocalIsoDate(new Date()),
      },
      updatedInvoices: nextInvoices,
    }).catch((e) => {
      console.warn("Cloud payment recording note:", e);
    });

    setIsRecordModalOpen(false);
    setSelectedInvoiceId(null);
    setSelectedInvoiceNumber(null);
    setAmountReceived("");
    setNotes("");
    toast({
      title: isRetSlip ? "Refund / Credit Settled" : "Payment Recorded",
      description: isRetSlip
        ? `₹${amt.toLocaleString("en-IN")} refund settlement logged for ${selectedStoreName}`
        : `₹${amt.toLocaleString("en-IN")} payment recorded for ${selectedStoreName}`,
      variant: "success",
    });
  };

  // WhatsApp Single Slip Reminder
  const handleSendReminder = (inv: any) => {
    const waConfig = resolveStoreWhatsAppConfig(business);
    const paymentContact = resolveBusinessPaymentContact(business, waConfig.whatsapp_phone);
    const paymentLines = buildWhatsAppPaymentLines(paymentContact, {
      includeUpi: waConfig.include_upi,
      includeContactPhone: waConfig.include_contact_phone,
    });
    const paymentBlock = paymentLines.length > 0 ? `${paymentLines.join("\n")}\n\n` : "";

    const remainingDue =
      inv.balanceDue !== undefined && Number.isFinite(Number(inv.balanceDue)) && Number(inv.balanceDue) > 0
        ? Math.round(Number(inv.balanceDue) * 100) / 100
        : Math.max(0, Math.round((Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0)) * 100) / 100);

    const message =
      `Hello *${formatCafeName(inv.customerName)}* 👋\n` +
      `Friendly reminder from *${business?.name || "Dispatch Central"}*:\n` +
      `Dispatch *${formatDispatchNumber(inv.invoiceNumber)}* dated ${inv.date} for *₹${remainingDue.toLocaleString("en-IN")}* is pending payment.\n\n` +
      paymentBlock +
      `_Please let us know once paid. Thank you!_`;

    void openWhatsAppDeepLink({
      phone: inv.customerPhone || "",
      message,
      defaultCountryCode: waConfig.default_country_code,
    });
    toast({ title: "Reminder Opened on WhatsApp! 📱", description: `Sent to ${inv.customerName}` });
  };

  // Consolidated WhatsApp Reminder for all pending dues of a store
  const handleSendStoreConsolidatedReminder = (storeName: string) => {
    const storeInvs = invoices.filter(
      (inv) =>
        (inv.customerName || "").toLowerCase().trim() === storeName.toLowerCase().trim() &&
        inv.status === "unpaid"
    );

    if (storeInvs.length === 0) {
      toast({ title: "No Pending Dues", description: `${storeName} has zero pending dues!`, variant: "success" });
      return;
    }

    const getSlipDue = (inv: any) =>
      inv.balanceDue !== undefined && Number.isFinite(Number(inv.balanceDue)) && Number(inv.balanceDue) > 0
        ? Math.round(Number(inv.balanceDue) * 100) / 100
        : Math.max(0, Math.round((Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0)) * 100) / 100);

    const totalDues = Math.round(storeInvs.reduce((acc, inv) => acc + getSlipDue(inv), 0) * 100) / 100;
    const waConfig = resolveStoreWhatsAppConfig(business);
    const paymentContact = resolveBusinessPaymentContact(business, waConfig.whatsapp_phone);
    const paymentLines = buildWhatsAppPaymentLines(paymentContact, {
      includeUpi: waConfig.include_upi,
      includeContactPhone: waConfig.include_contact_phone,
    });
    const paymentBlock = paymentLines.length > 0 ? `\n${paymentLines.join("\n")}\n` : "";

    const slipsBreakdown = storeInvs
      .map((inv) => `• Dispatch ${formatDispatchNumber(inv.invoiceNumber)} (${inv.date}): ₹${getSlipDue(inv).toLocaleString("en-IN")}`)
      .join("\n");

    const message =
      `Hello *${formatCafeName(storeName)}* 👋\n\n` +
      `Payment summary from *${business?.name || "CounterCub Dispatch"}*:\n` +
      `Total Outstanding Due: *₹${totalDues.toLocaleString("en-IN")}* (${storeInvs.length} ${storeInvs.length === 1 ? "dispatch" : "dispatches"})\n\n` +
      `*Pending Dispatches:*\n${slipsBreakdown}\n` +
      paymentBlock +
      `\n_Please confirm once transferred. Thank you!_`;

    const phone = storeStats[storeName]?.phone || storeInvs[0]?.customerPhone || "";
    void openWhatsAppDeepLink({
      phone,
      message,
      defaultCountryCode: waConfig.default_country_code,
    });
    toast({
      title: "Consolidated Reminder Opened! 📱",
      description: `Summary of ${storeInvs.length} dispatches sent to ${storeName}`,
    });
  };

  // Metrics for Current Scope (Store-specific or All Stores)
  const isSpecificStore = selectedStoreFilter !== "all";
  const activeStoreStats = isSpecificStore ? storeStats[selectedStoreFilter] : null;

  const scopedInvoices = useMemo(() => {
    if (!isSpecificStore) return invoices;
    return invoices.filter(
      (inv) => (inv.customerName || "").toLowerCase().trim() === selectedStoreFilter.toLowerCase().trim()
    );
  }, [invoices, isSpecificStore, selectedStoreFilter]);

  const totalPendingAmount = Math.max(
    0,
    scopedInvoices.reduce((acc, i) => {
      const s = String(i.status || "").toLowerCase();
      if (s === "paid") return acc;
      const summary = summarizeB2BSlip(i);
      const rawTotal = Number(i.totalAmount ?? i.total_amount ?? summary.netTotal ?? 0);
      const isRet = summary.isPureReturn || rawTotal < 0;
      const total = Math.abs(rawTotal);
      const paid = Math.abs(Number(i.paidAmount ?? i.paid_amount ?? 0));
      if (isRet) {
        return acc - Math.max(0, total - paid);
      }
      const due = Number(i.balanceDue ?? i.balance_due ?? Math.max(0, total - paid));
      if (s === "unpaid" || s === "pending" || due > 0) {
        return acc + Math.max(0, due);
      }
      return acc;
    }, 0)
  );

  const totalCollectedAmount = scopedInvoices
    .filter((i) => i.status === "paid")
    .reduce((acc, i) => acc + (i.totalAmount || 0), 0);

  const settlementRate =
    scopedInvoices.length > 0
      ? Math.round((scopedInvoices.filter((i) => i.status === "paid").length / scopedInvoices.length) * 100)
      : 0;

  // Filtered Delivery Slips List
  const filteredInvoices = useMemo(() => {
    return scopedInvoices.filter((inv) => {
      const matchesStatus =
        statusFilter === "all" ? true : statusFilter === "unpaid" ? inv.status === "unpaid" : inv.status === "paid";
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (inv.customerName || "").toLowerCase().includes(q) ||
        (inv.invoiceNumber || "").toLowerCase().includes(q) ||
        formatDispatchNumber(inv.invoiceNumber).toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [scopedInvoices, statusFilter, searchQuery]);

  // Filtered Payments History List
  const filteredHistory = useMemo(() => {
    return paymentsHistory.filter((pay) => {
      const matchesStore =
        !isSpecificStore || (pay.storeName || "").toLowerCase().trim() === selectedStoreFilter.toLowerCase().trim();
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (pay.storeName || "").toLowerCase().includes(q) ||
        (pay.notes || "").toLowerCase().includes(q) ||
        (pay.invoiceNumber || "").toLowerCase().includes(q) ||
        formatDispatchNumber(pay.invoiceNumber).toLowerCase().includes(q) ||
        (pay.paymentMode || "").toLowerCase().includes(q);
      return matchesStore && matchesSearch;
    });
  }, [paymentsHistory, isSpecificStore, selectedStoreFilter, searchQuery]);

  // Stores with dues count for quick chip summary
  const totalStoresWithDuesCount = useMemo(() => {
    return Object.values(storeStats).filter((s) => s.unpaidDues > 0).length;
  }, [storeStats]);

  // Rich options for Store Filter SelectDropdown
  const storeFilterOptions = useMemo((): SelectOption[] => {
    const list: SelectOption[] = [
      {
        value: "all",
        label: `All Stores (${availableStores.length})`,
        icon: <Building2 size={13} className="text-blue-600" />,
        badge: totalStoresWithDuesCount > 0 ? `${totalStoresWithDuesCount} with dues` : "All clear",
        badgeVariant: totalStoresWithDuesCount > 0 ? "danger" : "success",
      },
    ];

    availableStores.forEach((storeName) => {
      const s = storeStats[storeName];
      const hasDues = s && s.unpaidDues > 0;
      list.push({
        value: storeName,
        label: formatCafeName(storeName),
        icon: <Store size={13} className="text-slate-500" />,
        badge: hasDues ? `₹${s.unpaidDues.toLocaleString("en-IN")} due` : "✓ Clear",
        badgeVariant: hasDues ? "danger" : "success",
      });
    });

    return list;
  }, [availableStores, storeStats, totalStoresWithDuesCount]);

  // Rich options for Modal Record Payment SelectDropdown
  const storeRecordOptions = useMemo((): SelectOption[] => {
    return availableStores.map((s) => {
      const due = storeStats[s]?.unpaidDues || 0;
      return {
        value: s,
        label: formatCafeName(s),
        icon: <Store size={13} className="text-slate-500" />,
        badge: due > 0 ? `₹${due.toLocaleString("en-IN")} due` : "✓ Clear",
        badgeVariant: due > 0 ? "danger" : "success",
      };
    });
  }, [availableStores, storeStats]);

  // Selected slip for modal (differentiates delivery slip vs return slip refund)
  const selectedSlip = useMemo(() => {
    if (!selectedInvoiceId) return null;
    return invoices.find((i) => i.id === selectedInvoiceId) || null;
  }, [selectedInvoiceId, invoices]);

  const isSelectedSlipReturn = Boolean(
    selectedSlip &&
    ((selectedSlip.totalAmount || 0) < 0 || Boolean(selectedSlip.isReturn) || (selectedSlip.invoiceNumber || "").startsWith("RET-"))
  );

  // Helper to render celebratory and meaningful empty states
  const renderSlipsEmptyState = () => {
    const unpaidCount = scopedInvoices.filter((i) => i.status === "unpaid").length;
    const isAllPaid = scopedInvoices.length > 0 && unpaidCount === 0;

    if (isAllPaid) {
      return (
        <div className="max-w-md mx-auto py-2 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto shadow-2xs">
            <CheckCircle2 size={26} />
          </div>
          <div>
            <h4 className="font-extrabold text-base text-[#0F172A]">
              {isSpecificStore
                ? `All Bills Paid for ${formatCafeName(selectedStoreFilter)}! 🎉`
                : "All Bills Paid & Cleared! 🎉"}
            </h4>
            <p className="text-xs text-[#64748B] mt-1 max-w-sm mx-auto leading-relaxed">
              Zero outstanding dues. All {scopedInvoices.length} {scopedInvoices.length === 1 ? "dispatch has" : "dispatches have"} been fully settled.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
            {statusFilter === "unpaid" && (
              <button
                type="button"
                onClick={() => setStatusFilter("all")}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs transition cursor-pointer"
              >
                View Cleared Dispatches ({scopedInvoices.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
            >
              View Payment Receipts
            </button>
          </div>
        </div>
      );
    }

    if (searchQuery.trim()) {
      return (
        <div className="max-w-md mx-auto py-2 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 text-slate-500 flex items-center justify-center mx-auto shadow-2xs">
            <Search size={22} />
          </div>
          <div>
            <h4 className="font-extrabold text-sm text-[#0F172A]">No Matching Dispatches</h4>
            <p className="text-xs text-slate-400 mt-0.5">
              No dispatches match &ldquo;{searchQuery}&rdquo;.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs transition cursor-pointer"
          >
            Clear Search
          </button>
        </div>
      );
    }

    if (statusFilter === "paid" && scopedInvoices.length > 0) {
      return (
        <div className="max-w-md mx-auto py-2 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto shadow-2xs">
            <Clock size={22} />
          </div>
          <div>
            <h4 className="font-extrabold text-sm text-[#0F172A]">No Cleared Payments Yet</h4>
            <p className="text-xs text-slate-400 mt-0.5">
              All {scopedInvoices.length} {scopedInvoices.length === 1 ? "dispatch is" : "dispatches are"} currently pending payment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter("unpaid")}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition cursor-pointer"
          >
            View Pending Dispatches ({scopedInvoices.length})
          </button>
        </div>
      );
    }

    return (
      <div className="max-w-md mx-auto py-2 text-center space-y-2.5">
        <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 text-slate-500 flex items-center justify-center mx-auto shadow-2xs">
          <Receipt size={22} />
        </div>
        <div>
          <h4 className="font-extrabold text-sm text-[#0F172A]">
            {isSpecificStore
              ? `No Dispatches for ${formatCafeName(selectedStoreFilter)}`
              : "No Dispatches Recorded Yet"}
          </h4>
          <p className="text-xs text-slate-400 mt-0.5">
            Deliveries created from B2B Dispatch will appear here for settlement tracking.
          </p>
        </div>
        <Link
          href="/b2b/invoices"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition"
        >
          <span>Go to Deliveries</span>
          <ArrowRight size={13} />
        </Link>
      </div>
    );
  };

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-6">
      {/* Top Header Card - docks cleanly below AppShell mobile header on mobile */}
      <div className="sticky top-14 md:top-0 z-20 w-full px-1 sm:px-2 md:px-0 bg-[#F8FAFC] pt-1.5 sm:pt-2 md:pt-3 pb-2.5 sm:pb-3 transition-all">
        <div className="w-full px-3.5 sm:px-5 py-3 sm:py-3.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 bg-white rounded-3xl border border-[#E2E8F0] shadow-xs">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 flex items-center justify-center font-bold text-lg sm:text-xl shadow-2xs shrink-0">
              <CreditCard size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-xl font-extrabold text-[#0F172A] tracking-tight">
                  Payment Tracking &amp; Settlements
                </h1>
                {isSpecificStore ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-blue-800 border border-blue-200 shrink-0">
                    Store: {formatCafeName(selectedStoreFilter)}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                    {availableStores.length} Stores Tracked
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-[#64748B] hidden sm:block mt-0.5">
                Track pending dues, clear invoices, and record payments filtered by store name
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            <button
              onClick={handleOpenNewPaymentModal}
              className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs font-extrabold bg-[#2563EB] hover:bg-blue-700 active:scale-95 text-white transition-all shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus size={14} className="shrink-0" />
              <span>Record Payment</span>
            </button>
          </div>
        </div>
      </div>

      <div className="w-full px-1 sm:px-2 md:px-0 pt-1 pb-6 space-y-5 sm:space-y-6">
        {/* ==================================================== */}
        {/* STORE SELECTION CHIPS (HORIZONTAL SCROLL BAR)        */}
        {/* ==================================================== */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs px-0.5">
            <span className="font-extrabold text-slate-700 flex items-center gap-1.5 uppercase tracking-wider text-[11px]">
              <Store size={13} className="text-blue-600" />
              <span>Track By Store</span>
            </span>
            {isSpecificStore && (
              <button
                type="button"
                onClick={() => setSelectedStoreFilter("all")}
                className="text-blue-600 hover:underline font-bold text-xs flex items-center gap-1 cursor-pointer"
              >
                <X size={12} />
                <span>Show All Stores</span>
              </button>
            )}
          </div>

          {/* Quick Filter Horizontal Scroll */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 pt-0.5 scrollbar-thin">
            {/* All Stores Chip */}
            <button
              type="button"
              onClick={() => setSelectedStoreFilter("all")}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all shrink-0 flex items-center gap-1.5 cursor-pointer border shadow-2xs",
                selectedStoreFilter === "all"
                  ? "bg-[#0F172A] text-white border-[#0F172A]"
                  : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50"
              )}
            >
              <span>All Stores</span>
              <span className={cn(
                "px-1.5 py-0.2 rounded-md text-[10px] font-black",
                selectedStoreFilter === "all" ? "bg-slate-800 text-slate-200" : "bg-rose-100 text-rose-800"
              )}>
                {totalStoresWithDuesCount > 0 ? `${totalStoresWithDuesCount} with dues` : "All clear"}
              </span>
            </button>

            {/* Individual Store Chips */}
            {availableStores.map((storeName) => {
              const stats = storeStats[storeName];
              const isSelected = selectedStoreFilter.toLowerCase().trim() === storeName.toLowerCase().trim();
              const hasDues = stats && stats.unpaidDues > 0;

              return (
                <button
                  key={storeName}
                  type="button"
                  onClick={() => setSelectedStoreFilter(storeName)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 cursor-pointer border shadow-2xs",
                    isSelected
                      ? "bg-blue-600 text-white border-blue-600 shadow-blue-200"
                      : "bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40"
                  )}
                >
                  <span className="truncate max-w-[140px] sm:max-w-[180px]">{formatCafeName(storeName)}</span>
                  {hasDues ? (
                    <span
                      className={cn(
                        "px-1.5 py-0.2 rounded-md text-[10px] font-black",
                        isSelected ? "bg-white/20 text-white" : "bg-rose-100 text-rose-800"
                      )}
                    >
                      ₹{stats.unpaidDues.toLocaleString("en-IN")}
                    </span>
                  ) : (
                    <span
                      className={cn(
                        "px-1.5 py-0.2 rounded-md text-[10px] font-bold",
                        isSelected ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800"
                      )}
                    >
                      ✓ Clear
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* ==================================================== */}
        {/* SELECTED STORE SPOTLIGHT CARD (WHEN STORE SELECTED)  */}
        {/* ==================================================== */}
        {isSpecificStore && activeStoreStats && (
          <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-blue-900 to-indigo-900 text-white shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/20 text-white">
                  Active Store Filter
                </span>
                {activeStoreStats.unpaidDues > 0 ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-500/90 text-white">
                    ₹{activeStoreStats.unpaidDues.toLocaleString("en-IN")} Pending Dues
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/90 text-white">
                    ✓ All Dues Settled
                  </span>
                )}
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                {formatCafeName(selectedStoreFilter)}
              </h2>
              {activeStoreStats.phone && (
                <p className="text-xs text-blue-200 font-mono">
                  Phone: {activeStoreStats.phone}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {activeStoreStats.unpaidDues > 0 && (
                <button
                  type="button"
                  onClick={() => handleSendStoreConsolidatedReminder(selectedStoreFilter)}
                  className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-[#16A34A] hover:bg-[#15803D] text-white flex items-center gap-1.5 shadow-xs cursor-pointer transition"
                  title="Send combined WhatsApp reminder for all pending dispatches of this store"
                >
                  <Send size={13} />
                  <span>Send Store Reminder</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenNewPaymentModal}
                className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-white text-slate-900 hover:bg-slate-100 flex items-center gap-1.5 shadow-xs cursor-pointer transition"
              >
                <Plus size={13} />
                <span>Record Store Payment</span>
              </button>
            </div>
          </div>
        )}

        {/* ==================================================== */}
        {/* METRIC CARDS (DYNAMICALLY SCOPED, ADMIN ONLY)        */}
        {/* ==================================================== */}
        {isAdmin && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                {isSpecificStore ? "Store Pending Dues" : "Total Pending Dues"}
              </p>
              <h3 className="text-2xl font-black text-rose-600 mt-0.5">₹{totalPendingAmount.toLocaleString("en-IN")}</h3>
              <p className="text-xs text-rose-600/80 font-semibold mt-1">
                {scopedInvoices.filter((i) => i.status === "unpaid").length} unpaid dispatches
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
              <AlertCircle size={20} />
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                {isSpecificStore ? "Store Settled Amount" : "Total Settled Collections"}
              </p>
              <h3 className="text-2xl font-black text-emerald-600 mt-0.5">₹{totalCollectedAmount.toLocaleString("en-IN")}</h3>
              <p className="text-xs text-emerald-600/80 font-semibold mt-1">
                {scopedInvoices.filter((i) => i.status === "paid").length} dispatches cleared into bank/cash
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <CheckCircle2 size={20} />
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                {isSpecificStore ? "Store Settlement Rate" : "Global Settlement Rate"}
              </p>
              <h3 className="text-2xl font-black text-[#0F172A] mt-0.5">{settlementRate}%</h3>
              <p className="text-xs text-[#64748B] font-semibold mt-1">Paid dispatch percentage</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <Clock size={20} />
            </div>
          </div>
        </div>
        )}

        {/* ==================================================== */}
        {/* FILTER BAR & VIEW TABS                               */}
        {/* ==================================================== */}
        <div className="bg-white p-3.5 sm:p-5 rounded-3xl border border-[#E2E8F0] shadow-xs space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* View Switcher: Delivery Slips vs Payment History */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl shrink-0 max-w-full overflow-x-auto scrollbar-none">
              <button
                type="button"
                onClick={() => setActiveTab("slips")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                  activeTab === "slips" ? "bg-white text-[#0F172A] shadow-2xs" : "text-slate-600 hover:text-slate-900"
                )}
              >
                <Receipt size={13} />
                <span>Dispatches ({scopedInvoices.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                  activeTab === "history" ? "bg-white text-emerald-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                )}
              >
                <History size={13} />
                <span>Receipts History ({filteredHistory.length})</span>
              </button>
            </div>

            {/* Status Pills (Only when on Slips Tab) */}
            {activeTab === "slips" && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0 max-w-full overflow-x-auto scrollbar-none">
                <button
                  type="button"
                  onClick={() => setStatusFilter("unpaid")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                    statusFilter === "unpaid" ? "bg-white text-rose-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Pending ({scopedInvoices.filter((i) => i.status === "unpaid").length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("paid")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                    statusFilter === "paid" ? "bg-white text-emerald-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Settled ({scopedInvoices.filter((i) => i.status === "paid").length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                    statusFilter === "all" ? "bg-white text-[#0F172A] shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  All ({scopedInvoices.length})
                </button>
              </div>
            )}
          </div>

          {/* Search bar & Store Select Filter Dropdown */}
          <div className="flex flex-col sm:flex-row items-center gap-2 pt-1 border-t border-slate-100">
            {/* Store Select Dropdown */}
            <div className="w-full sm:w-72 shrink-0">
              <SelectDropdown
                value={selectedStoreFilter}
                onChange={(val) => setSelectedStoreFilter(val)}
                options={storeFilterOptions}
                size="sm"
                placeholder="Filter by Store..."
                searchPlaceholder="Search store name..."
              />
            </div>

            {/* Keyword Search */}
            <div className="relative flex-1 w-full">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder={
                  activeTab === "slips"
                    ? "Search dispatch # or store..."
                    : "Search receipt notes, store, or reference..."
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              />
            </div>
          </div>
        </div>

        {/* ==================================================== */}
        {/* VIEW 1: DELIVERY SLIPS (PENDING & SETTLED)           */}
        {/* ==================================================== */}
        {activeTab === "slips" && (
          <div className="space-y-3">
            {/* MOBILE & TABLET VIEW: Vertical Card Feed */}
            <div className="lg:hidden space-y-3">
              {filteredInvoices.map((inv) => {
                const formattedStore = formatCafeName(inv.customerName);
                const isRet = (inv.totalAmount || 0) < 0 || Boolean(inv.isReturn) || (inv.invoiceNumber || "").startsWith("RET-");
                return (
                  <div
                    key={inv.id}
                    className={cn(
                      "p-4 rounded-2xl border shadow-2xs space-y-3 transition-all",
                      isRet ? "bg-amber-50/30 border-amber-200/80" : "bg-white border-[#E2E8F0]"
                    )}
                  >
                    {/* Header: Icon, Store Name, Slip # and Status */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={cn(
                          "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                          isRet ? "bg-amber-100/80 border-amber-200 text-amber-800" : "bg-blue-50 border-blue-200/80 text-blue-700"
                        )}>
                          {isRet ? <RotateCcw size={16} /> : <Store size={16} />}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-extrabold text-sm text-[#0F172A] leading-snug truncate" title={formattedStore}>
                            {formattedStore}
                          </h4>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] flex-wrap">
                            <span className={cn(
                              "font-mono font-bold",
                              isRet ? "text-amber-800" : "text-blue-600"
                            )}>
                              {formatDispatchNumber(inv.invoiceNumber)}
                            </span>
                            {isRet ? (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-200">
                                Return Credit
                              </span>
                            ) : summarizeB2BSlip(inv).isMixed ? (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
                                ↺ Incl. Return
                              </span>
                            ) : null}
                            <span className="text-slate-300">•</span>
                            <span className="text-[#64748B] font-medium">
                              {formatSlipDisplayDate(inv.date) || inv.date}
                              {formatSlipTime(inv) ? (
                                <span className="text-slate-400 ml-1">· {formatSlipTime(inv)}</span>
                              ) : null}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Status Badge */}
                      <div className="shrink-0">
                        {inv.status === "unpaid" ? (
                          isRet ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-200">
                              <RotateCcw size={10} />
                              <span>Refund Due</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
                              <AlertCircle size={10} />
                              <span>Pending</span>
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 size={10} />
                            <span>{isRet ? "Refunded" : "Settled"}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 3-Stat Financial Grid */}
                    <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/60 text-center">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                          {isRet ? "Credit Owed" : "Amount"}
                        </span>
                        <span className={cn(
                          "text-xs font-black mt-0.5 block truncate",
                          isRet ? "text-amber-800" : "text-[#0F172A]"
                        )}>
                          {isRet ? `-₹${Math.abs(inv.totalAmount).toLocaleString("en-IN")}` : `₹${inv.totalAmount.toLocaleString("en-IN")}`}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-slate-200">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Items</span>
                        <span className="text-xs font-semibold text-slate-700 mt-0.5 block truncate">{(inv.items || []).length} {isRet ? "returned" : "items"}</span>
                      </div>
                      <div className="min-w-0 border-l border-slate-200">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Status</span>
                        <span
                          className={cn(
                            "text-xs font-black mt-0.5 block truncate",
                            inv.status === "unpaid" ? (isRet ? "text-amber-800" : "text-rose-600") : "text-emerald-700"
                          )}
                        >
                          {inv.status === "unpaid" ? (isRet ? "Refund Owed" : "Due") : "Cleared"}
                        </span>
                      </div>
                    </div>

                    {/* Actions Row */}
                    {inv.status === "unpaid" ? (
                      <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => handleOpenRecordPaymentModal(inv)}
                          className={cn(
                            "flex-1 py-2 px-3 rounded-xl text-xs font-extrabold text-white shadow-2xs transition-all flex items-center justify-center gap-1.5 cursor-pointer",
                            isRet ? "bg-amber-600 hover:bg-amber-700" : "bg-emerald-600 hover:bg-emerald-700"
                          )}
                        >
                          {isRet ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
                          <span>{isRet ? "Settle Refund / Credit" : "Mark as Paid"}</span>
                        </button>
                        {!isRet && (
                          <button
                            type="button"
                            onClick={() => handleSendReminder(inv)}
                            className="py-2 px-3 rounded-xl text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-all flex items-center gap-1.5 cursor-pointer"
                            title="Send WhatsApp Reminder"
                          >
                            <Send size={13} />
                            <span>Reminder</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
                        <span className="text-[11px] text-slate-400 font-medium">{isRet ? "Refund status" : "Payment status"}</span>
                        <span className="text-emerald-700 font-bold flex items-center gap-1 text-[11px]">
                          <CheckCircle2 size={12} /> {isRet ? "Refund Settled" : "Settled & Verified"}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredInvoices.length === 0 && (
                <div className="bg-white p-6 sm:p-8 rounded-3xl border border-[#E2E8F0] text-center shadow-2xs">
                  {renderSlipsEmptyState()}
                </div>
              )}
            </div>

            {/* DESKTOP VIEW: Responsive Slips & Payments Table */}
            <div className="hidden lg:block bg-white rounded-3xl border border-[#E2E8F0] shadow-xs overflow-hidden">
              <div className="w-full">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                      <th className="py-3 px-2.5 xl:px-4">Dispatch #</th>
                      <th className="py-3 px-2.5 xl:px-4">Partner Store</th>
                      <th className="py-3 px-2.5 xl:px-4">Date</th>
                      <th className="py-3 px-2.5 xl:px-4">Amount (₹)</th>
                      <th className="py-3 px-2.5 xl:px-4">Payment Status</th>
                      <th className="py-3 px-2.5 xl:px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] text-[11.5px] xl:text-xs font-semibold text-[#0F172A]">
                    {filteredInvoices.map((inv) => {
                      const isRet = (inv.totalAmount || 0) < 0 || Boolean(inv.isReturn) || (inv.invoiceNumber || "").startsWith("RET-");
                      return (
                        <tr key={inv.id} className={cn("transition-colors", isRet ? "bg-amber-50/20 hover:bg-amber-50/40" : "hover:bg-slate-50/80")}>
                          <td className="py-3 px-2.5 xl:px-4 font-mono font-bold align-middle">
                            <div className="flex flex-col items-start gap-1">
                              <span className={cn("whitespace-nowrap", isRet ? "text-amber-800" : "text-blue-600")}>
                                {formatDispatchNumber(inv.invoiceNumber)}
                              </span>
                              {isRet ? (
                                <span className="px-1.5 py-0.5 rounded text-[8.5px] leading-none font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-200 whitespace-nowrap">
                                  Return
                                </span>
                              ) : summarizeB2BSlip(inv).isMixed ? (
                                <span className="px-1.5 py-0.5 rounded text-[8.5px] leading-none font-black uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                  ↺ Incl. Return
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-3 px-2.5 xl:px-4 align-middle">
                            <button
                              type="button"
                              onClick={() => setSelectedStoreFilter(inv.customerName)}
                              className="flex items-start gap-1.5 xl:gap-2 hover:text-blue-600 transition text-left cursor-pointer min-w-0"
                              title={`Filter to ${inv.customerName}`}
                            >
                              <Store size={14} className={cn("shrink-0 mt-0.5", isRet ? "text-amber-600" : "text-blue-500")} />
                              <span className="font-extrabold text-xs xl:text-sm text-[#0F172A] tracking-tight font-sans break-words whitespace-normal leading-snug hover:underline">
                                {formatCafeName(inv.customerName)}
                              </span>
                            </button>
                          </td>
                          <td className="py-3 px-2.5 xl:px-4 text-[#64748B] font-medium align-middle whitespace-nowrap">
                            <div className="flex flex-col leading-tight">
                              <span>{formatSlipDisplayDate(inv.date) || inv.date}</span>
                              {formatSlipTime(inv) && (
                                <span className="text-[10.5px] text-slate-400 mt-0.5 tabular-nums">
                                  {formatSlipTime(inv)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-2.5 xl:px-4 font-black text-sm xl:text-base align-middle whitespace-nowrap tabular-nums">
                            {isRet ? (
                              <span className="text-amber-800 font-mono">
                                -₹{Math.abs(inv.totalAmount).toLocaleString("en-IN")}
                              </span>
                            ) : (
                              <span className="text-[#0F172A]">
                                ₹{inv.totalAmount.toLocaleString("en-IN")}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-2.5 xl:px-4 align-middle">
                            {inv.status === "unpaid" ? (
                              isRet ? (
                                <span className="inline-flex items-center gap-1 px-2 xl:px-2.5 py-0.5 xl:py-1 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-200 whitespace-nowrap">
                                  <RotateCcw size={10} className="shrink-0" />
                                  <span>Refund Due</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 xl:px-2.5 py-0.5 xl:py-1 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                                  <AlertCircle size={10} className="shrink-0" />
                                  <span>Pending Payment</span>
                                </span>
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 xl:px-2.5 py-0.5 xl:py-1 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                <CheckCircle2 size={10} className="shrink-0" />
                                <span>{isRet ? "Refund Settled" : "Settled (Paid)"}</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-2.5 xl:px-4 text-right align-middle whitespace-nowrap">
                            <div className="inline-flex items-center gap-1 xl:gap-1.5 whitespace-nowrap">
                              {inv.status === "unpaid" ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRecordPaymentModal(inv)}
                                    className={cn(
                                      "px-2.5 xl:px-3 py-1.5 rounded-lg text-[11px] xl:text-xs font-extrabold text-white shadow-2xs transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap",
                                      isRet ? "bg-amber-600 hover:bg-amber-700" : "bg-emerald-600 hover:bg-emerald-700"
                                    )}
                                    title={isRet ? "Settle return refund payout to client" : "Record payment to mark dispatch as paid"}
                                  >
                                    {isRet ? <RotateCcw size={13} /> : <CheckCircle2 size={13} />}
                                    <span>{isRet ? "Settle Refund" : "Mark Paid"}</span>
                                  </button>
                                  {!isRet && (
                                    <button
                                      type="button"
                                      onClick={() => handleSendReminder(inv)}
                                      className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 border border-emerald-200 transition-all cursor-pointer"
                                      title="Send Reminder on WhatsApp"
                                    >
                                      <Send size={13} />
                                    </button>
                                  )}
                                </>
                              ) : (
                                <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1 whitespace-nowrap">
                                  <CheckCircle2 size={13} /> {isRet ? "Refunded" : "Cleared"}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredInvoices.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-12 px-4 text-center">
                          {renderSlipsEmptyState()}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ==================================================== */}
        {/* VIEW 2: PAYMENT RECEIPTS HISTORY LOG                 */}
        {/* ==================================================== */}
        {activeTab === "history" && (
          <div className="bg-white rounded-3xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-extrabold text-sm text-[#0F172A]">Payment Receipts &amp; Collections Log</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isSpecificStore ? `Showing payments recorded for ${selectedStoreFilter}` : "All incoming UPI and cash logs"}
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 shrink-0">
                {filteredHistory.length} Recorded
              </span>
            </div>

            {/* Mobile & Tablet Card View */}
            <div className="lg:hidden divide-y divide-slate-100">
              {filteredHistory.map((pay) => {
                const isRefund = pay.amount < 0 || (pay.notes || "").toLowerCase().includes("refund");
                return (
                  <div key={pay.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-extrabold text-sm text-[#0F172A] truncate">
                          {formatCafeName(pay.storeName)}
                        </p>
                        <p className="text-[11px] text-slate-400 font-medium mt-0.5">{pay.date}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className={cn("font-black text-sm tabular-nums", isRefund ? "text-amber-800" : "text-emerald-600")}>
                          {isRefund ? `-₹${Math.abs(pay.amount).toLocaleString("en-IN")}` : `₹${pay.amount.toLocaleString("en-IN")}`}
                        </span>
                        <div className="mt-0.5 flex items-center justify-end gap-1">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {pay.paymentMode}
                          </span>
                          {isRefund && (
                            <span className="text-[9px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-200 px-1.5 py-0.5 rounded">
                              Refund
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100 break-words">
                      {pay.notes || (pay.invoiceNumber ? `Dispatch #${formatDispatchNumber(pay.invoiceNumber)}` : "Balance payment")}
                    </p>
                  </div>
                );
              })}
              {filteredHistory.length === 0 && (
                <div className="py-12 px-4 text-center text-[#64748B]">
                  <p className="font-bold text-sm">No payment history recorded yet.</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Payments recorded using &ldquo;Record Payment&rdquo; will be logged here.
                  </p>
                </div>
              )}
            </div>

            {/* Desktop Table View */}
            <div className="hidden lg:block w-full">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                    <th className="py-3 px-3 xl:px-4">Date</th>
                    <th className="py-3 px-3 xl:px-4">Store / Client</th>
                    <th className="py-3 px-3 xl:px-4">Amount (₹)</th>
                    <th className="py-3 px-3 xl:px-4">Payment Mode</th>
                    <th className="py-3 px-3 xl:px-4">Dispatch / Reference Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-xs font-semibold text-[#0F172A]">
                  {filteredHistory.map((pay) => {
                    const isRefund = pay.amount < 0 || (pay.notes || "").toLowerCase().includes("refund");
                    return (
                      <tr key={pay.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-3 xl:px-4 text-[#64748B] font-medium whitespace-nowrap">{pay.date}</td>
                        <td className="py-3.5 px-3 xl:px-4 font-extrabold text-[#0F172A] break-words whitespace-normal leading-snug">
                          {formatCafeName(pay.storeName)}
                        </td>
                        <td className={cn(
                          "py-3.5 px-3 xl:px-4 font-black whitespace-nowrap tabular-nums",
                          isRefund ? "text-amber-800" : "text-emerald-600"
                        )}>
                          {isRefund ? `-₹${Math.abs(pay.amount).toLocaleString("en-IN")}` : `₹${pay.amount.toLocaleString("en-IN")}`}
                          {isRefund && (
                            <span className="ml-1.5 text-[9.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-200 px-1.5 py-0.2 rounded">
                              Refund Paid
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 xl:px-4 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {pay.paymentMode}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 xl:px-4 text-slate-600 font-medium break-words whitespace-normal leading-snug">
                          {pay.notes || (pay.invoiceNumber ? `Dispatch #${formatDispatchNumber(pay.invoiceNumber)}` : "Balance payment")}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredHistory.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-[#64748B]">
                        <p className="font-bold text-sm">No payment history recorded yet.</p>
                        <p className="text-xs text-slate-400 mt-1">
                          Payments recorded using &ldquo;Record Payment&rdquo; will be logged here.
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ==================================================== */}
      {/* RECORD PAYMENT MODAL                                 */}
      {/* ==================================================== */}
      {isRecordModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full border border-slate-200 shadow-2xl p-4 sm:p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center font-bold shrink-0",
                  isSelectedSlipReturn ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"
                )}>
                  {isSelectedSlipReturn ? <RotateCcw size={16} /> : <CreditCard size={16} />}
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-[#0F172A]">
                    {isSelectedSlipReturn
                      ? "Settle Client Return Refund"
                      : (selectedInvoiceNumber ? "Settle Dispatch" : "Record Store Payment")}
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    {isSelectedSlipReturn
                      ? `Record refund payout or return credit settlement for Return #${formatDispatchNumber(selectedInvoiceNumber)}`
                      : (selectedInvoiceNumber
                          ? `Record payment received for Dispatch #${formatDispatchNumber(selectedInvoiceNumber)}`
                          : "Clear dues and record incoming UPI or cash")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRecordModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {selectedInvoiceNumber && (
              <div className={cn(
                "p-3 rounded-2xl flex items-center justify-between",
                isSelectedSlipReturn ? "bg-amber-50/90 border border-amber-200/90" : "bg-blue-50/80 border border-blue-200/80"
              )}>
                <div>
                  <p className={cn("text-xs font-bold", isSelectedSlipReturn ? "text-amber-950" : "text-blue-900")}>
                    Dispatch #{formatDispatchNumber(selectedInvoiceNumber)}
                  </p>
                  <p className={cn("text-[11px]", isSelectedSlipReturn ? "text-amber-800/80" : "text-blue-700/80")}>
                    {selectedStoreName}
                  </p>
                </div>
                <span className={cn(
                  "font-mono font-extrabold text-xs px-2 py-0.5 rounded-full border",
                  isSelectedSlipReturn ? "bg-amber-100 text-amber-900 border-amber-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                )}>
                  {isSelectedSlipReturn ? `Return Credit (-₹${Math.abs(selectedSlip?.totalAmount || 0).toLocaleString("en-IN")})` : "Target Dispatch"}
                </span>
              </div>
            )}

            <form onSubmit={handleRecordPaymentSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">
                  {isSelectedSlipReturn ? "Client / Store Receiving Refund *" : "Paying Store / Café *"}
                </label>
                <SelectDropdown
                  value={selectedStoreName}
                  onChange={(st) => {
                    setSelectedStoreName(st);
                    const due = storeStats[st]?.unpaidDues;
                    if (due && due > 0 && !selectedInvoiceNumber) {
                      setAmountReceived(String(due));
                      setNotes(`Clearing dues for ${st}`);
                    }
                  }}
                  options={storeRecordOptions}
                  size="md"
                  placeholder="Select store / café..."
                  searchPlaceholder="Search store name..."
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-[#0F172A]">
                    {isSelectedSlipReturn ? "Refund / Settlement Amount (₹) *" : "Amount Received (₹) *"}
                  </label>
                  {!isSelectedSlipReturn && selectedStoreName && storeStats[selectedStoreName]?.unpaidDues > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmountReceived(String(storeStats[selectedStoreName].unpaidDues))}
                      className="text-[10.5px] font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      Fill full dues (₹{storeStats[selectedStoreName].unpaidDues.toLocaleString("en-IN")})
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  placeholder={isSelectedSlipReturn ? "e.g. 75" : "e.g. 3500"}
                  value={amountReceived}
                  onChange={(e) => setAmountReceived(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base font-black text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {isSelectedSlipReturn && (
                  <p className="text-[11px] text-amber-800 font-medium mt-1">
                    ✓ Confirming ₹{amountReceived || "0"} refund payout or credit note settlement issued to {formatCafeName(selectedStoreName)}.
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">
                  {isSelectedSlipReturn ? "Settlement / Refund Mode" : "Payment Mode"}
                </label>
                <div className={cn("grid gap-2", isSelectedSlipReturn ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
                  {(isSelectedSlipReturn
                    ? ["Cash Refund", "UPI Payout", "Bill Credit", "Bank Transfer"]
                    : ["UPI (GPay / PhonePe)", "Cash", "Bank Transfer"]
                  ).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMode(m)}
                      className={cn(
                        "py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer text-center truncate",
                        paymentMode === m
                          ? (isSelectedSlipReturn ? "bg-amber-800 text-white border-amber-800" : "bg-[#0F172A] text-white border-[#0F172A]")
                          : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                      )}
                    >
                      {m.split(" ")[0]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#0F172A] block mb-1">Notes / UTR Reference</label>
                <input
                  type="text"
                  placeholder="Optional UPI UTR or notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsRecordModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={cn(
                    "flex-1 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-xs cursor-pointer transition flex items-center justify-center gap-1.5",
                    isSelectedSlipReturn ? "bg-amber-600 hover:bg-amber-700" : "bg-emerald-600 hover:bg-emerald-700"
                  )}
                >
                  {isSelectedSlipReturn ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
                  <span>{isSelectedSlipReturn ? "Confirm Refund / Settle Return" : "Record Payment"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
