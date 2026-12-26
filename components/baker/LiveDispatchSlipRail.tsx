"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { addDays, format, isToday, isTomorrow, isYesterday, parseISO, subDays } from "date-fns";
import { cn } from "@/lib/utils/cn";
import { type BakerProduct, capitalizeWords, formatCafeName } from "@/lib/utils/bakerUtils";
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Download,
  History,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Send,
  Store,
  Trash2,
  UserRound,
  X,
} from "lucide-react";

export interface DispatchRecipient {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  business_id?: string;
}

export interface DispatchDraftLineItem {
  product: BakerProduct;
  qty: number;
  total: number;
  profit: number;
  isReturn: boolean;
}

export interface LastStoreSlipSummary {
  deliveredCount: number;
  deliveredQty: number;
  grossTotal: number;
  date?: string;
}

export interface ExpressDispatchedSlip {
  invoiceNumber: string;
  customerName: string;
  totalAmount?: number;
  [key: string]: unknown;
}

export type DispatchSettlementMode = "credit" | "paid" | "partial";
export type DispatchPaymentMethod = "UPI" | "Cash";

export interface LiveDispatchSlipRailProps {
  selectedStore: DispatchRecipient | null;
  isWalkinSelected: boolean;
  storePendingDue: number;
  includePreviousDue: boolean;
  onToggleIncludePreviousDue: (next: boolean) => void;
  onOpenStorePicker: () => void;
  onSelectWalkin: () => void;

  // Slip Date (YYYY-MM-DD)
  slipDateIso: string;
  onChangeSlipDateIso: (isoDate: string) => void;

  // Unified Payment Settlement (Partner Stores & Walk-in)
  settlementMode: DispatchSettlementMode;
  onChangeSettlementMode: (mode: DispatchSettlementMode) => void;
  partialPaidInput: string;
  onChangePartialPaidInput: (val: string) => void;
  paymentMethod: DispatchPaymentMethod;
  onChangePaymentMethod: (method: DispatchPaymentMethod) => void;

  lastExpressSlip: ExpressDispatchedSlip | null;
  onDismissLastExpressSlip: () => void;
  onResendWhatsApp: (slip: ExpressDispatchedSlip) => void;
  onRedownloadPdf: (slip: ExpressDispatchedSlip) => void;
  onReprintSlip?: (slip: ExpressDispatchedSlip) => void;

  lastStoreSlipSummary: LastStoreSlipSummary | null;
  onRepeatLastSlip: () => void;

  deliveredLineItems: DispatchDraftLineItem[];
  returnedLineItems: DispatchDraftLineItem[];
  grossDeliveredTotal: number;
  returnDeductionTotal: number;
  netBillTotal: number;
  totalUnitsDelivered: number;
  totalUnitsReturned: number;
  estimatedProfit: number;
  overallMargin: string;
  isAdmin: boolean;
  isSaving: boolean;
  savingIntent: "record" | "whatsapp" | "pdf" | null;

  onChangeDeliveryQty: (productId: string, delta: number) => void;
  onClearDeliveryItem: (productId: string) => void;
  onChangeReturnQty: (productId: string, delta: number) => void;
  onClearReturnItem: (productId: string) => void;
  onResetDraft: () => void;

  onRecordAndDispatch: () => void;
  onExpressWhatsApp: () => void;
  onExpressPdf: () => void;
}

function getTodayIso(): string {
  return format(new Date(), "yyyy-MM-dd");
}

function formatSlipDateChip(isoDate: string): { label: string; isCustom: boolean } {
  try {
    const parsed = parseISO(isoDate);
    if (isNaN(parsed.getTime())) return { label: "Today", isCustom: false };
    if (isToday(parsed)) return { label: "Today", isCustom: false };
    if (isYesterday(parsed)) return { label: `Yesterday · ${format(parsed, "MMM d")}`, isCustom: true };
    if (isTomorrow(parsed)) return { label: `Tomorrow · ${format(parsed, "MMM d")}`, isCustom: true };
    return { label: format(parsed, "MMM d, yyyy"), isCustom: true };
  } catch {
    return { label: "Today", isCustom: false };
  }
}

export function LiveDispatchSlipRail({
  selectedStore,
  isWalkinSelected,
  storePendingDue,
  includePreviousDue,
  onToggleIncludePreviousDue,
  onOpenStorePicker,
  onSelectWalkin,
  slipDateIso,
  onChangeSlipDateIso,
  settlementMode,
  onChangeSettlementMode,
  partialPaidInput,
  onChangePartialPaidInput,
  paymentMethod,
  onChangePaymentMethod,
  lastExpressSlip,
  onDismissLastExpressSlip,
  onResendWhatsApp,
  onRedownloadPdf,
  onReprintSlip,
  lastStoreSlipSummary,
  onRepeatLastSlip,
  deliveredLineItems,
  returnedLineItems,
  grossDeliveredTotal,
  returnDeductionTotal,
  netBillTotal,
  totalUnitsDelivered,
  totalUnitsReturned,
  estimatedProfit,
  overallMargin,
  isAdmin,
  isSaving,
  savingIntent,
  onChangeDeliveryQty,
  onClearDeliveryItem,
  onChangeReturnQty,
  onClearReturnItem,
  onResetDraft,
  onRecordAndDispatch,
  onExpressWhatsApp,
  onExpressPdf,
}: LiveDispatchSlipRailProps) {
  const [isDatePopoverOpen, setIsDatePopoverOpen] = useState(false);
  const datePopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isDatePopoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (datePopoverRef.current && !datePopoverRef.current.contains(e.target as Node)) {
        setIsDatePopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsDatePopoverOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [isDatePopoverOpen]);

  const hasDeliveredItems = deliveredLineItems.length > 0;
  const hasReturnedItems = returnedLineItems.length > 0;
  const hasAnyItems = hasDeliveredItems || hasReturnedItems;
  const isMixedDraft = hasDeliveredItems && hasReturnedItems;
  const isPureReturnDraft = !hasDeliveredItems && hasReturnedItems;
  const isZeroReplacementDraft = isMixedDraft && netBillTotal === 0;
  const isNetCreditDraft = netBillTotal < 0;

  const dateChip = formatSlipDateChip(slipDateIso);
  const todayIso = getTodayIso();
  const yesterdayIso = format(subDays(new Date(), 1), "yyyy-MM-dd");
  const tomorrowIso = format(addDays(new Date(), 1), "yyyy-MM-dd");

  const parsedPartial = Math.max(0, Number(partialPaidInput) || 0);
  const clampedPartial = Math.min(parsedPartial, Math.max(0, netBillTotal));
  const partialBalanceDue = Math.max(0, Math.round((netBillTotal - clampedPartial) * 100) / 100);

  const hasCarryForwardOption = !isWalkinSelected && storePendingDue > 0 && hasAnyItems;
  const activePreviousDue = hasCarryForwardOption && includePreviousDue ? storePendingDue : 0;
  const currentDueForTotal = isNetCreditDraft
    ? -Math.abs(netBillTotal)
    : netBillTotal <= 0
      ? 0
      : settlementMode === "paid"
        ? 0
        : settlementMode === "partial"
          ? partialBalanceDue
          : netBillTotal;
  const totalPayableWithPrev =
    activePreviousDue > 0
      ? Math.max(0, Math.round((activePreviousDue + currentDueForTotal) * 100) / 100)
      : netBillTotal;

  const formattedNetTotal =
    netBillTotal < 0
      ? `-₹${Math.abs(netBillTotal).toLocaleString("en-IN")}`
      : `₹${netBillTotal.toLocaleString("en-IN")}`;
  const formattedDisplayTotal =
    activePreviousDue > 0
      ? `₹${totalPayableWithPrev.toLocaleString("en-IN")}`
      : formattedNetTotal;

  const primaryCtaLabel = !selectedStore
    ? `Select Store to Dispatch (${formattedNetTotal})`
    : isSaving && savingIntent === "record"
      ? "Recording Slip..."
      : isPureReturnDraft
        ? `Record Return Slip (-₹${returnDeductionTotal.toLocaleString("en-IN")})`
        : isNetCreditDraft
          ? `Record Net Credit (${formattedNetTotal})`
          : isZeroReplacementDraft
            ? "Record Replacement Slip (₹0)"
            : `Record & Dispatch · ${formattedNetTotal}`;

  const handlePrimaryClick = () => {
    if (!hasAnyItems || isSaving) return;
    if (!selectedStore) {
      onOpenStorePicker();
      return;
    }
    onRecordAndDispatch();
  };

  return (
    <aside
      id="dispatch-review-section"
      aria-label="Live Dispatch Slip"
      className="bg-white rounded-3xl border border-[#E2E8F0] shadow-xs flex flex-col scroll-mt-24 lg:h-full lg:min-h-0"
    >
      {/* ============================================================ */}
      {/* ZONE 1: FLATTENED INVOICE-GRADE HEADER + SLIP DATE CHIP      */}
      {/* ============================================================ */}
      <div className="rounded-t-3xl shrink-0 px-4 py-2.5 border-b border-slate-100 bg-white space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={cn(
                "w-7 h-7 rounded-lg border flex items-center justify-center shrink-0",
                isNetCreditDraft
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-slate-50 text-slate-700 border-slate-200"
              )}
            >
              <Receipt size={14} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-[13.5px] font-extrabold text-[#0F172A] leading-tight truncate">
                  Dispatch Slip
                </h2>
                {hasAnyItems && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 tabular-nums shrink-0">
                    {totalUnitsDelivered > 0 ? `${totalUnitsDelivered} pcs` : ""}
                    {totalUnitsDelivered > 0 && totalUnitsReturned > 0 ? " · " : ""}
                    {totalUnitsReturned > 0 ? `↺ ${totalUnitsReturned}` : ""}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Compact Slip Date Chip + Popover */}
            <div className="relative" ref={datePopoverRef}>
              <div className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => setIsDatePopoverOpen((open) => !open)}
                  aria-expanded={isDatePopoverOpen}
                  title="Change dispatch slip date (backdate or prep tomorrow)"
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap",
                    dateChip.isCustom
                      ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900"
                  )}
                >
                  <Calendar size={11.5} aria-hidden="true" />
                  <span>{dateChip.label}</span>
                </button>
                {dateChip.isCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeSlipDateIso(todayIso);
                      setIsDatePopoverOpen(false);
                    }}
                    title="Reset date to Today"
                    aria-label="Reset date to Today"
                    className="ml-0.5 p-1 rounded-md text-amber-600 hover:text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                )}
              </div>

              {isDatePopoverOpen && (
                <div className="absolute right-0 mt-1.5 z-40 w-60 rounded-2xl bg-white border border-slate-200 shadow-xl p-3 space-y-2.5 animate-in fade-in zoom-in-95 duration-100">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400">
                      Slip Date
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsDatePopoverOpen(false)}
                      className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Close date selector"
                    >
                      <X size={12} />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { label: "Yesterday", iso: yesterdayIso },
                      { label: "Today", iso: todayIso },
                      { label: "Tomorrow", iso: tomorrowIso },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          onChangeSlipDateIso(preset.iso);
                          setIsDatePopoverOpen(false);
                        }}
                        className={cn(
                          "py-1.5 px-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer",
                          slipDateIso === preset.iso
                            ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        )}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="pt-1 border-t border-slate-100">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Custom Date
                    </label>
                    <input
                      type="date"
                      value={slipDateIso}
                      onChange={(e) => {
                        if (e.target.value) {
                          onChangeSlipDateIso(e.target.value);
                          setIsDatePopoverOpen(false);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {hasAnyItems && (
              <button
                type="button"
                onClick={onResetDraft}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                title="Clear all items in slip"
                aria-label="Clear all items in slip"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Express Post-Dispatch Confirmation Strip */}
        {lastExpressSlip && (
          <div className="px-2.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 animate-in fade-in slide-in-from-top-1 duration-150">
            <div className="min-w-0">
              <p className="text-[11px] font-extrabold text-emerald-900 truncate">
                ✓ Saved {lastExpressSlip.invoiceNumber}
              </p>
              <p className="text-[10px] font-semibold text-emerald-700 truncate">
                {formatCafeName(lastExpressSlip.customerName)} ·{" "}
                {(lastExpressSlip.totalAmount || 0) < 0
                  ? `-₹${Math.abs(lastExpressSlip.totalAmount || 0).toLocaleString("en-IN")}`
                  : `₹${(lastExpressSlip.totalAmount || 0).toLocaleString("en-IN")}`}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {onReprintSlip && (
                <button
                  type="button"
                  onClick={() => onReprintSlip(lastExpressSlip)}
                  className="p-1.5 rounded-lg bg-white hover:bg-emerald-100 text-slate-700 border border-emerald-200 transition cursor-pointer"
                  title="Print slip again"
                  aria-label="Print last slip"
                >
                  <Printer size={11.5} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onResendWhatsApp(lastExpressSlip)}
                className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                title="Share again on WhatsApp"
                aria-label="Share last slip on WhatsApp"
              >
                <Send size={11.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onRedownloadPdf(lastExpressSlip)}
                className="p-1.5 rounded-lg bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition cursor-pointer"
                title="Download PDF again"
                aria-label="Download last slip PDF"
              >
                <Download size={11.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onDismissLastExpressSlip}
                className="p-1 rounded-lg text-emerald-600 hover:text-emerald-900 hover:bg-emerald-100 transition cursor-pointer"
                aria-label="Dismiss saved slip notice"
              >
                <X size={11.5} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Flattened Invoice-Style Recipient Row (Zero Box-in-a-Box Nesting) */}
        {selectedStore ? (
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
                  To
                </span>
                <p className="text-xs font-extrabold text-[#0F172A] truncate">
                  {isWalkinSelected ? selectedStore.name : formatCafeName(selectedStore.name)}
                </p>
                {!isWalkinSelected ? (
                  storePendingDue > 0 ? (
                    <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.2 rounded-md whitespace-nowrap shrink-0 tabular-nums">
                      ₹{storePendingDue.toLocaleString("en-IN")} due
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded-md whitespace-nowrap shrink-0">
                      ✓ Clear
                    </span>
                  )
                ) : (
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded-md whitespace-nowrap shrink-0">
                    Walk-in
                  </span>
                )}
              </div>
              {selectedStore.phone && (
                <p className="text-[10.5px] font-mono text-slate-400 truncate mt-0.5 pl-5">
                  {selectedStore.phone}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isWalkinSelected && (
                <Link
                  href="/b2b/customers"
                  className="inline-flex items-center gap-0.5 text-[11px] font-bold text-slate-500 hover:text-[#2563EB] transition-colors"
                  title="Open Client Ledger"
                >
                  <span>Ledger</span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
              )}
              <button
                type="button"
                onClick={onOpenStorePicker}
                className="lg:hidden px-2 py-1 rounded-lg text-[10.5px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
              >
                Change
              </button>
            </div>
          </div>
        ) : (
          <div className="px-2.5 py-2 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenStorePicker}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
            >
              <Store size={14} className="text-amber-600 shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-amber-900 truncate group-hover:underline">
                Select recipient café…
              </span>
            </button>
            <button
              type="button"
              onClick={onSelectWalkin}
              className="px-2 py-1 rounded-lg text-[10.5px] font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1"
            >
              <UserRound size={11} aria-hidden="true" />
              <span>Walk-in</span>
            </button>
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* ZONE 2: SCROLLABLE LIVE ITEMIZED BILL BODY (lg+ only)        */}
      {/* ============================================================ */}
      <div className="p-3.5 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain scrollbar-thin scrollbar-thumb-slate-200">
        {hasAnyItems ? (
          <div className="space-y-3">
            {/* Delivered Items */}
            {hasDeliveredItems && (
              <div className="rounded-2xl border border-slate-200/80 overflow-hidden bg-white">
                {isMixedDraft && (
                  <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Package size={11} className="text-blue-600" aria-hidden="true" />
                      Delivered ({totalUnitsDelivered} pcs)
                    </span>
                    <span className="tabular-nums text-[#0F172A]">
                      ₹{grossDeliveredTotal.toLocaleString("en-IN")}
                    </span>
                  </div>
                )}
                <div className="divide-y divide-slate-100">
                  {deliveredLineItems.map((it) => {
                    const rate = Number(it.product.selling_price ?? it.product.rate ?? 0);
                    return (
                      <div
                        key={`rail-del-${it.product.id}`}
                        className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#0F172A] truncate">
                            {capitalizeWords(it.product.name)}
                          </p>
                          <div className="flex items-center gap-1.5 text-[10.5px] text-slate-400 mt-0.5">
                            <span className="tabular-nums">₹{rate}</span>
                            {isAdmin && (
                              <span className="text-emerald-600 font-semibold tabular-nums">
                                · +₹{Number.isFinite(it.profit) ? it.profit : 0}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                            <button
                              type="button"
                              onClick={() => onChangeDeliveryQty(it.product.id, -1)}
                              aria-label={`Decrease ${it.product.name} delivered quantity`}
                              className="w-6 h-6 rounded-md bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Minus size={11} aria-hidden="true" />
                            </button>
                            <span className="w-7 text-center text-xs font-black tabular-nums text-[#0F172A]">
                              {it.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => onChangeDeliveryQty(it.product.id, 1)}
                              aria-label={`Increase ${it.product.name} delivered quantity`}
                              className="w-6 h-6 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Plus size={11} aria-hidden="true" />
                            </button>
                          </div>

                          <div className="w-15 text-right">
                            <span className="text-xs font-black text-[#0F172A] tabular-nums block">
                              ₹{(Number.isFinite(it.total) ? it.total : 0).toLocaleString("en-IN")}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => onClearDeliveryItem(it.product.id)}
                            aria-label={`Remove ${it.product.name} from delivered items`}
                            className="w-6 h-6 rounded-md text-slate-300 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <X size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Returned / Expired Items */}
            {hasReturnedItems && (
              <div className="rounded-2xl border border-amber-200/90 overflow-hidden bg-white">
                <div className="px-3 py-1.5 bg-amber-50/80 border-b border-amber-200/60 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-amber-900">
                  <span className="inline-flex items-center gap-1">
                    <RotateCcw size={11} aria-hidden="true" />
                    Returned ({totalUnitsReturned} pcs)
                  </span>
                  <span className="tabular-nums">
                    -₹{returnDeductionTotal.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="divide-y divide-amber-100">
                  {returnedLineItems.map((it) => {
                    const rate = Number(it.product.selling_price ?? it.product.rate ?? 0);
                    return (
                      <div
                        key={`rail-ret-${it.product.id}`}
                        className="px-3 py-2 bg-amber-50/25 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-amber-950 truncate">
                            {capitalizeWords(it.product.name)}
                          </p>
                          <p className="text-[10.5px] text-amber-700/80 mt-0.5 tabular-nums">
                            @ ₹{rate} · credit
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="inline-flex items-center rounded-lg border border-amber-300 bg-amber-50 p-0.5">
                            <button
                              type="button"
                              onClick={() => onChangeReturnQty(it.product.id, -1)}
                              aria-label={`Decrease ${it.product.name} returned quantity`}
                              className="w-6 h-6 rounded-md bg-white hover:bg-amber-100 text-amber-800 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Minus size={11} aria-hidden="true" />
                            </button>
                            <span className="w-7 text-center text-xs font-black tabular-nums text-amber-950">
                              {it.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => onChangeReturnQty(it.product.id, 1)}
                              aria-label={`Increase ${it.product.name} returned quantity`}
                              className="w-6 h-6 rounded-md bg-amber-600 hover:bg-amber-700 text-white flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Plus size={11} aria-hidden="true" />
                            </button>
                          </div>

                          <div className="w-15 text-right">
                            <span className="text-xs font-black text-amber-800 tabular-nums block">
                              -₹{(Number.isFinite(it.total) ? it.total : 0).toLocaleString("en-IN")}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => onClearReturnItem(it.product.id)}
                            aria-label={`Remove ${it.product.name} from returned items`}
                            className="w-6 h-6 rounded-md text-amber-400 hover:text-amber-900 hover:bg-amber-100 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <X size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center py-6 px-2 text-center space-y-3.5">
            <div className="w-10 h-10 rounded-2xl bg-slate-50 border border-slate-200/80 text-slate-400 flex items-center justify-center">
              <Package size={18} aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-700">
                No items in this slip yet
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed max-w-[230px] mx-auto">
                Tap <strong className="text-slate-600">+</strong> or{" "}
                <strong className="text-slate-600">+5</strong> on products to build the bill live.
              </p>
            </div>

            {selectedStore && !isWalkinSelected && lastStoreSlipSummary && (
              <button
                type="button"
                onClick={onRepeatLastSlip}
                className="w-full p-2.5 rounded-2xl bg-slate-50/90 hover:bg-blue-50/50 border border-slate-200 hover:border-blue-300 text-left flex items-center justify-between gap-2.5 transition-all cursor-pointer active:scale-[0.99] group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-white group-hover:bg-[#2563EB] text-slate-600 group-hover:text-white border border-slate-200 group-hover:border-[#2563EB] flex items-center justify-center shrink-0 transition-colors">
                    <History size={14} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] truncate">
                      Repeat Last Slip
                    </p>
                    <p className="text-[10.5px] font-medium text-slate-500 truncate tabular-nums">
                      {lastStoreSlipSummary.deliveredQty} pcs · ₹
                      {lastStoreSlipSummary.grossTotal.toLocaleString("en-IN")}
                      {lastStoreSlipSummary.date ? ` (${lastStoreSlipSummary.date})` : ""}
                    </p>
                  </div>
                </div>
                <span className="px-2 py-1 rounded-lg bg-white group-hover:bg-[#2563EB] text-slate-700 group-hover:text-white border border-slate-200 group-hover:border-[#2563EB] text-[10.5px] font-bold shrink-0 transition-colors">
                  Fill
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* ZONE 3: PROGRESSIVE SETTLEMENT & SINGLE-HERO CTA FOOTER      */}
      {/* ============================================================ */}
      <div className="rounded-b-3xl shrink-0 px-4 py-2.5 border-t border-slate-200/80 bg-slate-50/80 space-y-2">
        {/* Mixed Bill Sub-Breakdown */}
        {isMixedDraft && (
          <div className="grid grid-cols-2 gap-2 px-3 py-1.5 rounded-xl bg-white border border-slate-200/80 text-[11px]">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-500 font-medium">Delivered</span>
              <span className="font-bold text-[#0F172A] tabular-nums">
                ₹{grossDeliveredTotal.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1 border-l border-slate-200 pl-2">
              <span className="text-amber-700 font-medium">Returns</span>
              <span className="font-bold text-amber-700 tabular-nums">
                -₹{returnDeductionTotal.toLocaleString("en-IN")}
              </span>
            </div>
          </div>
        )}

        {/* Contextual Profit / Credit / Replacement Micro-Strip */}
        {hasAnyItems && (
          isNetCreditDraft ? (
            <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200/90 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-amber-900">Ledger Credit</span>
              <span className="font-black text-amber-800 tabular-nums">
                -₹{Math.abs(netBillTotal).toLocaleString("en-IN")}
              </span>
            </div>
          ) : isZeroReplacementDraft ? (
            <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/90 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-emerald-900">1-for-1 Replacement</span>
              <span className="font-black text-emerald-800">₹0 Settled</span>
            </div>
          ) : isAdmin ? (
            <div className="flex items-center justify-between gap-2 text-[11px] px-0.5">
              <span className="text-slate-500 font-medium">
                Est. Profit:{" "}
                <strong
                  className={cn(
                    "font-bold tabular-nums",
                    estimatedProfit >= 0 ? "text-emerald-700" : "text-rose-700"
                  )}
                >
                  {estimatedProfit < 0
                    ? `-₹${Math.abs(estimatedProfit).toLocaleString("en-IN")}`
                    : `+₹${estimatedProfit.toLocaleString("en-IN")}`}
                </strong>
              </span>
              <span
                className={cn(
                  "text-[10.5px] font-bold tabular-nums",
                  estimatedProfit >= 0 ? "text-emerald-700" : "text-rose-700"
                )}
              >
                {Number.isFinite(Number(overallMargin)) ? overallMargin : "0"}% margin
              </span>
            </div>
          ) : null
        )}

        {/* Unified Payment Settlement Controls (Partner Stores & Walk-in, Progressive Disclosure) */}
        {hasAnyItems && netBillTotal > 0 && (
          <div className="space-y-1.5 pt-0.5">
            <div
              className="grid grid-cols-3 gap-0.5 p-0.5 rounded-xl bg-white border border-slate-200/90"
              role="radiogroup"
              aria-label="Slip payment settlement"
            >
              {(
                [
                  { id: "credit", label: isWalkinSelected ? "Due" : "Credit Due" },
                  { id: "paid", label: "Paid Now" },
                  { id: "partial", label: "Partial ₹" },
                ] as const
              ).map((opt) => {
                const active = settlementMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeSettlementMode(opt.id)}
                    className={cn(
                      "py-1.5 px-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap",
                      active
                        ? opt.id === "paid"
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : opt.id === "partial"
                            ? "bg-blue-600 text-white shadow-2xs"
                            : "bg-slate-900 text-white shadow-2xs"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {(settlementMode === "paid" || settlementMode === "partial") && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200/90">
                {settlementMode === "partial" ? (
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className="text-[11px] font-bold text-slate-400 shrink-0">₹</span>
                    <input
                      type="number"
                      min="0"
                      max={netBillTotal}
                      inputMode="numeric"
                      placeholder="Paid amt"
                      value={partialPaidInput}
                      onChange={(e) => onChangePartialPaidInput(e.target.value)}
                      className="w-20 text-xs font-extrabold tabular-nums text-[#0F172A] placeholder:text-slate-300 focus:outline-none border-b border-slate-200 focus:border-blue-500 py-0.5"
                    />
                    <span className="text-[10.5px] font-semibold text-rose-600 tabular-nums truncate">
                      Due ₹{partialBalanceDue.toLocaleString("en-IN")}
                    </span>
                  </div>
                ) : (
                  <span className="text-[11px] font-semibold text-emerald-700 truncate">
                    Settled via
                  </span>
                )}

                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 border border-slate-200 shrink-0">
                  {(["UPI", "Cash"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangePaymentMethod(m)}
                      className={cn(
                        "px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer",
                        paymentMethod === m
                          ? "bg-white text-[#0F172A] shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Walk-in Net Credit Refund Toggle */}
        {hasAnyItems && isWalkinSelected && isNetCreditDraft && (
          <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-xl bg-white border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeSettlementMode("paid")}
              className={cn(
                "py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                settlementMode === "paid"
                  ? "bg-emerald-600 text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Refunded Now
            </button>
            <button
              type="button"
              onClick={() => onChangeSettlementMode("credit")}
              className={cn(
                "py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                settlementMode !== "paid"
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Account Credit
            </button>
          </div>
        )}

        {/* Carry-Forward Previous Unsettled Due Toggle */}
        {hasCarryForwardOption && (
          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-rose-50/70 border border-rose-200/80 cursor-pointer select-none">
            <span className="flex items-center gap-2 min-w-0">
              <input
                type="checkbox"
                checked={includePreviousDue}
                onChange={(e) => onToggleIncludePreviousDue(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-rose-600 cursor-pointer shrink-0"
              />
              <span className="text-[11px] font-bold text-rose-900 truncate">
                Add Prev. Unsettled Due
              </span>
            </span>
            <span className="text-[11px] font-extrabold text-rose-700 tabular-nums shrink-0">
              +₹{storePendingDue.toLocaleString("en-IN")}
            </span>
          </label>
        )}

        {/* Prominent Net Payable Row */}
        <div className="flex items-baseline justify-between gap-2 pt-0.5">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              {activePreviousDue > 0
                ? isNetCreditDraft
                  ? "Updated Balance"
                  : "Total Payable"
                : isNetCreditDraft
                  ? "Net Credit"
                  : isZeroReplacementDraft
                    ? "Net Payable"
                    : isMixedDraft
                      ? "Net Payable"
                      : "Billed Total"}
            </span>
            {activePreviousDue > 0 && (
              <span className="ml-1.5 text-[10px] font-semibold text-slate-400 tabular-nums">
                (Today {formattedNetTotal})
              </span>
            )}
          </div>
          <span
            className={cn(
              "text-2xl font-black tracking-tight tabular-nums leading-none",
              activePreviousDue > 0
                ? "text-rose-700"
                : isNetCreditDraft
                  ? "text-amber-700"
                  : isZeroReplacementDraft
                    ? "text-emerald-700"
                    : "text-[#0F172A]"
            )}
          >
            {formattedDisplayTotal}
          </span>
        </div>

        {/* Single-Hero CTA Footer (Zero Pastel Disabled Soup) */}
        {hasAnyItems ? (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={handlePrimaryClick}
              className={cn(
                "w-full h-10 px-4 rounded-xl text-xs sm:text-[13px] font-extrabold disabled:opacity-50 disabled:cursor-not-allowed text-white flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer shadow-sm",
                !selectedStore || isNetCreditDraft
                  ? "bg-amber-600 hover:bg-amber-700 shadow-amber-500/15"
                  : "bg-[#2563EB] hover:bg-[#1D4ED8] shadow-blue-500/20"
              )}
            >
              {!selectedStore ? (
                <Store size={15} className="shrink-0" aria-hidden="true" />
              ) : isNetCreditDraft ? (
                <RotateCcw size={15} className="shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{primaryCtaLabel}</span>
              {selectedStore && !isSaving && (
                <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-bold tracking-tight shrink-0">
                  Ctrl+↵
                </kbd>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  if (!selectedStore) {
                    onOpenStorePicker();
                    return;
                  }
                  onExpressWhatsApp();
                }}
                className="h-8.5 px-3 rounded-xl text-[11.5px] font-bold bg-white hover:bg-emerald-50/70 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 hover:text-emerald-800 border border-slate-200 hover:border-emerald-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Send size={12.5} className="shrink-0 text-emerald-600" aria-hidden="true" />
                <span className="truncate">
                  {isSaving && savingIntent === "whatsapp" ? "Sending..." : "Save & WhatsApp"}
                </span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  if (!selectedStore) {
                    onOpenStorePicker();
                    return;
                  }
                  onExpressPdf();
                }}
                className="h-8.5 px-3 rounded-xl text-[11.5px] font-bold bg-white hover:bg-blue-50/70 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 hover:text-blue-800 border border-slate-200 hover:border-blue-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download size={12.5} className="shrink-0 text-blue-600" aria-hidden="true" />
                <span className="truncate">
                  {isSaving && savingIntent === "pdf" ? "Saving..." : "Save & PDF"}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full h-10 px-4 rounded-xl bg-slate-100 border border-slate-200/80 text-slate-400 text-xs font-bold flex items-center justify-center select-none">
            Tap + on products to build dispatch slip
          </div>
        )}
      </div>
    </aside>
  );
}
