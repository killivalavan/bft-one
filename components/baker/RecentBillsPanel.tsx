"use client";

import React, { useState, useEffect, useMemo, useRef, memo } from "react";
import {
  Search,
  Store,
  RotateCcw,
  Printer,
  Download,
  Send,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  UserRound,
  SlidersHorizontal,
  Calendar,
  FileText,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { capitalizeWords, formatCafeName, getB2BSlipRemainingDue } from "@/lib/utils/bakerUtils";
import {
  summarizeB2BSlip,
  formatSlipDisplayDate,
  formatSlipTime,
  formatDispatchNumber,
  type B2BSlipSummary,
} from "@/lib/utils/b2bSlipWhatsapp";
import {
  createDefaultRecentBillsFilters,
  extractBillFilterOptions,
  getTodayIso,
  shiftIsoDate,
  resolveDateWindow,
  getBillPaymentState,
  countActiveSecondaryFilters,
  countActiveRecentBillsFilters,
  type BillStoreOption,
  type RecentBillsFilters,
  type RecentBillsDateMode,
  type RecentBillsPaymentFilter,
  type RecentBillsTypeFilter,
  type RecentBillsSortBy,
} from "@/lib/utils/b2bRecentBillsFilter";
import { useInfiniteRecentBills } from "@/lib/hooks/useB2BData";

export interface RecentBillsPanelProps {
  bizId: string;
  stores: Array<{ id: string; name: string; phone?: string; address?: string }>;
  products: Array<{ id: string; name: string }>;
  fallbackBills: any[];
  onPrintBill: (slip: any) => void;
  onDownloadPdf: (slip: any) => void;
  onSendWhatsApp: (slip: any) => void;
  onViewDetails: (slip: any) => void;
  onCreateNewBill: () => void;
  onCountChange?: (meta: { count: number; label: string; isFiltered: boolean }) => void;
}

interface BillItemProps {
  slip: any;
  summary: B2BSlipSummary;
  onPrintBill: (slip: any) => void;
  onDownloadPdf: (slip: any) => void;
  onSendWhatsApp: (slip: any) => void;
  onViewDetails: (slip: any) => void;
}

const MobileBillCard = memo(function MobileBillCard({
  slip,
  summary,
  onPrintBill,
  onDownloadPdf,
  onSendWhatsApp,
  onViewDetails,
}: BillItemProps) {
  const formattedCustomer = formatCafeName(slip.customerName);
  const isRet = summary.isPureReturn || (slip.totalAmount || 0) < 0;
  const isMixed = summary.isMixed;
  const payState = getBillPaymentState(slip, summary);
  const dueAmt = getB2BSlipRemainingDue(slip);

  return (
    <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs space-y-3 transition-all">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={cn(
              "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
              isRet
                ? "bg-amber-50 border-amber-200/80 text-amber-700"
                : "bg-blue-50 border-blue-200/80 text-blue-700"
            )}
          >
            {isRet ? <RotateCcw size={16} /> : <Store size={16} />}
          </div>
          <div className="min-w-0">
            <h4 className="font-extrabold text-sm text-[#0F172A] leading-snug truncate" title={formattedCustomer}>
              {formattedCustomer}
            </h4>
            <div className="flex items-center gap-2 mt-0.5 text-[11px] flex-wrap">
              <span className={cn("font-mono font-bold", isRet ? "text-amber-700" : "text-blue-600")}>
                {formatDispatchNumber(slip.invoiceNumber)}
              </span>
              {isMixed ? (
                <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                  ↺ Incl. Return
                </span>
              ) : isRet ? (
                <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                  Return
                </span>
              ) : null}
              <span className="text-slate-300">•</span>
              <span className="text-[#64748B] font-medium">
                {formatSlipDisplayDate(slip.date) || slip.date}
                {formatSlipTime(slip) ? (
                  <span className="text-slate-400 font-semibold ml-1">· {formatSlipTime(slip)}</span>
                ) : null}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onPrintBill(slip)}
            className="p-1.5 rounded-lg border border-slate-200/60 text-slate-600 hover:text-[#0F172A] hover:bg-slate-100 transition cursor-pointer"
            title="Print Bill"
            aria-label="Print Bill"
          >
            <Printer size={14} />
          </button>
          <button
            type="button"
            onClick={() => onDownloadPdf(slip)}
            className={cn(
              "p-1.5 rounded-lg border border-slate-200/60 transition cursor-pointer",
              isRet ? "text-amber-700 hover:bg-amber-50" : "text-slate-600 hover:text-blue-600 hover:bg-blue-50"
            )}
            title="Download Bill PDF"
            aria-label="Download Bill PDF"
          >
            <Download size={14} />
          </button>
          <button
            type="button"
            onClick={() => onSendWhatsApp(slip)}
            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 border border-emerald-200/60 transition cursor-pointer"
            title="Share on WhatsApp"
            aria-label="Share on WhatsApp"
          >
            <Send size={14} />
          </button>
          <button
            type="button"
            onClick={() => onViewDetails(slip)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-slate-200/60 transition cursor-pointer"
            title="View Details"
            aria-label="View Details"
          >
            <Eye size={14} />
          </button>
        </div>
      </div>

      <div className="text-xs bg-slate-50/80 p-2 rounded-xl border border-slate-100 text-[#0F172A] flex items-center justify-between gap-2">
        <span className="font-medium text-slate-600 text-[11px] truncate">
          {summary.allItems
            .slice(0, 3)
            .map((it) => `${it.isReturn ? "↺ " : ""}${it.qty}x ${capitalizeWords(it.name)}`)
            .join(", ")}
          {summary.allItems.length > 3 ? ` +${summary.allItems.length - 3} more` : ""}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {summary.deliveredQty > 0 && (
            <span className="px-1.5 py-0.5 rounded-md font-extrabold text-[10px] border bg-blue-50 text-blue-700 border-blue-200/60">
              {summary.deliveredQty} pcs
            </span>
          )}
          {summary.returnedQty > 0 && (
            <span className="px-1.5 py-0.5 rounded-md font-extrabold text-[10px] border bg-amber-50 text-amber-800 border-amber-200/60">
              ↺ {summary.returnedQty} returned
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/60 text-center">
        <div className="min-w-0">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
            {isRet ? "Net Credit" : isMixed ? "Net Bill" : "Total Bill"}
          </span>
          <span
            className={cn(
              "text-xs font-black mt-0.5 block truncate tabular-nums",
              isRet ? "text-amber-700" : "text-[#0F172A]"
            )}
          >
            {(slip.totalAmount || 0) < 0
              ? `-₹${Math.abs(slip.totalAmount || 0).toLocaleString("en-IN")}`
              : `₹${(slip.totalAmount || 0).toLocaleString("en-IN")}`}
          </span>
        </div>
        <div className="min-w-0 border-l border-slate-200">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
            {isMixed ? "Returns" : "Total Qty"}
          </span>
          <span
            className={cn(
              "text-xs font-semibold mt-0.5 block truncate",
              isMixed ? "text-amber-700 font-bold" : "text-slate-700"
            )}
          >
            {isMixed
              ? `-₹${summary.returnDeduction.toLocaleString("en-IN")}`
              : summary.deliveredQty > 0
                ? `${summary.deliveredQty} units`
                : `${summary.returnedQty} returned`}
          </span>
        </div>
        <div className="min-w-0 border-l border-slate-200">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Payment</span>
          <span
            className={cn(
              "text-xs font-black mt-0.5 block truncate",
              payState === "credit"
                ? "text-amber-700"
                : payState === "paid"
                  ? "text-emerald-700"
                  : payState === "partial"
                    ? "text-amber-700"
                    : "text-rose-600"
            )}
          >
            {payState === "credit"
              ? "Credited"
              : payState === "paid"
                ? "Settled"
                : payState === "partial"
                  ? "Partial"
                  : "Due"}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
        <span className="text-[11px] text-slate-400 font-medium">Status</span>
        {payState === "credit" ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
            🔄 Deducted from Balance
          </span>
        ) : payState === "paid" ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
            ✓ {summary.isZeroReplacement ? "Replacement Settled" : "Settled (Paid)"}
          </span>
        ) : payState === "partial" ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
            Partial · ₹{dueAmt.toLocaleString("en-IN")} due
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
            Pending Dues
          </span>
        )}
      </div>
    </div>
  );
});

const DesktopBillRow = memo(function DesktopBillRow({
  slip,
  summary,
  onPrintBill,
  onDownloadPdf,
  onSendWhatsApp,
  onViewDetails,
}: BillItemProps) {
  const isRet = summary.isPureReturn || (slip.totalAmount || 0) < 0;
  const isMixed = summary.isMixed;
  const formattedCustomer = formatCafeName(slip.customerName);
  const payState = getBillPaymentState(slip, summary);
  const dueAmt = getB2BSlipRemainingDue(slip);
  const previewItemsText = `${summary.allItems
    .slice(0, 2)
    .map((it) => `${it.isReturn ? "↺ " : ""}${it.qty}x ${capitalizeWords(it.name)}`)
    .join(", ")}${summary.allItems.length > 2 ? "..." : ""}`;

  return (
    <tr className="hover:bg-slate-50/80 transition-colors">
      <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
        <div className="flex flex-col items-start gap-1 font-mono font-bold">
          <span className={cn("whitespace-nowrap", isRet ? "text-amber-700" : "text-blue-600")}>
            {formatDispatchNumber(slip.invoiceNumber)}
          </span>
          {isMixed ? (
            <span className="px-1.5 py-0.5 rounded text-[8.5px] leading-none font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
              ↺ Incl. Return
            </span>
          ) : isRet ? (
            <span className="px-1.5 py-0.5 rounded text-[8.5px] leading-none font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
              Return
            </span>
          ) : null}
        </div>
      </td>
      <td className="py-3 px-2 xl:px-3.5 2xl:px-4 text-slate-600 align-middle">
        <div className="flex flex-col leading-tight">
          <span className="font-semibold text-slate-700 whitespace-nowrap">
            {formatSlipDisplayDate(slip.date) || slip.date}
          </span>
          {formatSlipTime(slip) && (
            <span className="text-[10.5px] font-medium text-slate-400 mt-0.5 tabular-nums whitespace-nowrap">
              {formatSlipTime(slip)}
            </span>
          )}
        </div>
      </td>
      <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
        <div className="flex items-start gap-1.5 font-extrabold text-xs xl:text-sm text-[#0F172A] tracking-tight font-sans min-w-0">
          {isRet ? (
            <RotateCcw size={13} className="text-amber-600 shrink-0 mt-0.5" />
          ) : (
            <Store size={13} className="text-blue-500 shrink-0 mt-0.5" />
          )}
          <span className="break-words whitespace-normal leading-snug">{formattedCustomer}</span>
        </div>
      </td>
      <td className="py-3 px-2 xl:px-3.5 2xl:px-4 text-slate-600 align-middle">
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {summary.deliveredQty > 0 && (
              <span className="font-bold text-[#0F172A] whitespace-nowrap">{summary.deliveredQty} pcs</span>
            )}
            {summary.returnedQty > 0 && (
              <span className="font-bold text-amber-700 whitespace-nowrap">
                {summary.deliveredQty > 0 ? "· " : ""}↺ {summary.returnedQty} returned
              </span>
            )}
          </div>
          <span className="text-slate-400 text-[11px] break-words whitespace-normal leading-snug">
            {previewItemsText}
          </span>
        </div>
      </td>
      <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
        <div className="flex flex-col leading-tight">
          <span
            className={cn(
              "text-xs xl:text-sm font-black whitespace-nowrap tabular-nums",
              isRet ? "text-amber-700" : "text-[#0F172A]"
            )}
          >
            {(slip.totalAmount || 0) < 0
              ? `-₹${Math.abs(slip.totalAmount || 0).toLocaleString("en-IN")}`
              : `₹${(slip.totalAmount || 0).toLocaleString("en-IN")}`}
          </span>
          {isMixed && (
            <span className="text-[10px] font-bold text-amber-700 mt-0.5 leading-snug">
              Gross ₹{summary.grossDelivered.toLocaleString("en-IN")} · Return -₹
              {summary.returnDeduction.toLocaleString("en-IN")}
            </span>
          )}
        </div>
      </td>
      <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
        {payState === "credit" ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
            🔄 Credit Deducted
          </span>
        ) : payState === "paid" ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
            ✓ {summary.isZeroReplacement ? "Replacement" : "Settled"}
          </span>
        ) : payState === "partial" ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap tabular-nums">
            Partial · ₹{dueAmt.toLocaleString("en-IN")}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
            Pending Dues
          </span>
        )}
      </td>
      <td className="py-3 px-2 xl:px-3.5 2xl:px-4 text-right align-middle whitespace-nowrap">
        <div className="inline-flex items-center gap-0.5 xl:gap-1">
          <button
            type="button"
            onClick={() => onPrintBill(slip)}
            className="p-1 xl:p-1.5 rounded-lg text-slate-600 hover:text-[#0F172A] hover:bg-slate-100 transition cursor-pointer"
            title="Print Bill"
            aria-label="Print Bill"
          >
            <Printer size={14} />
          </button>
          <button
            type="button"
            onClick={() => onDownloadPdf(slip)}
            className="p-1 xl:p-1.5 rounded-lg text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
            title="Download / Print Bill PDF"
            aria-label="Download / Print Bill PDF"
          >
            <Download size={14} />
          </button>
          <button
            type="button"
            onClick={() => onSendWhatsApp(slip)}
            className="p-1 xl:p-1.5 rounded-lg text-[#16A34A] hover:bg-[#16A34A]/10 transition cursor-pointer"
            title="Resend on WhatsApp"
            aria-label="Resend on WhatsApp"
          >
            <Send size={14} />
          </button>
          <button
            type="button"
            onClick={() => onViewDetails(slip)}
            className="p-1 xl:p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
            title="View Bill Details"
            aria-label="View Bill Details"
          >
            <Eye size={14} />
          </button>
        </div>
      </td>
    </tr>
  );
});

function StoreFilterDropdown({
  value,
  options,
  onChange,
}: {
  value: string;
  options: BillStoreOption[];
  onChange: (nextKey: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => options.find((opt) => opt.key === value) || null,
    [options, value]
  );

  const walkinOption = useMemo(
    () => options.find((opt) => opt.isWalkin) || null,
    [options]
  );
  const partnerOptions = useMemo(
    () => options.filter((opt) => !opt.isWalkin),
    [options]
  );

  const q = query.trim().toLowerCase();
  const showWalkin = useMemo(() => {
    if (!walkinOption) return false;
    if (!q) return true;
    return walkinOption.label.toLowerCase().includes(q) || "walkin".includes(q) || "cash".includes(q);
  }, [walkinOption, q]);

  const filteredPartners = useMemo(() => {
    if (!q) return partnerOptions;
    return partnerOptions.filter((opt) => opt.label.toLowerCase().includes(q));
  }, [partnerOptions, q]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleSelect = (nextKey: string) => {
    onChange(nextKey);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={containerRef} className="relative flex-1 sm:flex-initial min-w-[155px] sm:min-w-[195px]">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) setQuery("");
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Filter by store"
        className={cn(
          "w-full h-9 pl-2.5 pr-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer",
          selected
            ? "bg-blue-50/70 border-blue-200 text-blue-800 hover:bg-blue-50"
            : "bg-slate-50 border-slate-200 text-[#0F172A] hover:bg-white hover:border-slate-300"
        )}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {selected?.isWalkin ? (
            <UserRound size={13} className="text-amber-600 shrink-0" />
          ) : (
            <Store size={13} className={cn("shrink-0", selected ? "text-blue-600" : "text-slate-400")} />
          )}
          <span className="truncate">{selected ? selected.label : "All Stores"}</span>
        </span>
        <span className="flex items-center gap-0.5 shrink-0">
          {selected && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  e.preventDefault();
                  onChange("");
                }
              }}
              className="p-0.5 rounded-md text-blue-500 hover:text-blue-800 hover:bg-blue-100/80 transition"
              title="Clear store filter"
              aria-label="Clear store filter"
            >
              <X size={12} />
            </span>
          )}
          <ChevronDown
            size={13.5}
            className={cn("text-slate-400 transition-transform duration-150", open && "rotate-180")}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute right-0 mt-1.5 w-64 sm:w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-white border border-slate-200 shadow-xl z-40 overflow-hidden animate-in fade-in zoom-in-95 duration-100"
        >
          {/* Sticky Search Input */}
          <div className="p-2 border-b border-slate-100 bg-slate-50/70">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find store..."
                className="w-full h-8 pl-7.5 pr-7 rounded-lg bg-white border border-slate-200 text-xs font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear store search"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {!q && (
              <button
                type="button"
                role="option"
                aria-selected={!value}
                onClick={() => handleSelect("")}
                className={cn(
                  "w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-left transition cursor-pointer",
                  !value
                    ? "bg-blue-50 text-blue-700"
                    : "text-slate-700 hover:bg-slate-50"
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className={cn("w-6 h-6 rounded-lg flex items-center justify-center shrink-0", !value ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500")}>
                    <Store size={12.5} />
                  </span>
                  <span>All Stores</span>
                </span>
                {!value && <Check size={14} className="text-blue-600 shrink-0" />}
              </button>
            )}

            {showWalkin && walkinOption && (
              <button
                type="button"
                role="option"
                aria-selected={value === walkinOption.key}
                onClick={() => handleSelect(walkinOption.key)}
                className={cn(
                  "w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-left transition cursor-pointer",
                  value === walkinOption.key
                    ? "bg-amber-50 text-amber-800"
                    : "text-slate-700 hover:bg-slate-50"
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center shrink-0">
                    <UserRound size={12.5} />
                  </span>
                  <span className="truncate">{walkinOption.label}</span>
                </span>
                {value === walkinOption.key && <Check size={14} className="text-amber-700 shrink-0" />}
              </button>
            )}

            {filteredPartners.length > 0 && (
              <>
                <div className="px-2.5 pt-2 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Partner Stores ({filteredPartners.length})
                </div>
                {filteredPartners.map((st) => {
                  const isActive = value === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => handleSelect(st.key)}
                      className={cn(
                        "w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 text-left transition cursor-pointer",
                        isActive
                          ? "bg-blue-50 text-blue-700 font-bold"
                          : "text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={cn(
                            "w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border text-[10px] font-black",
                            isActive
                              ? "bg-blue-100 border-blue-200 text-blue-700"
                              : "bg-slate-50 border-slate-200/80 text-slate-500"
                          )}
                        >
                          {st.label.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="truncate">{st.label}</span>
                      </span>
                      {isActive && <Check size={14} className="text-blue-600 shrink-0" />}
                    </button>
                  );
                })}
              </>
            )}

            {!showWalkin && filteredPartners.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-400 font-medium">
                No stores match &ldquo;{query}&rdquo;
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RecentBillsSkeleton() {
  return (
    <div className="space-y-3 animate-pulse">
      <div className="h-24 bg-white rounded-2xl border border-[#E2E8F0] p-4" />
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-12 rounded-xl bg-slate-100" />
        ))}
      </div>
    </div>
  );
}

export default function RecentBillsPanel({
  bizId,
  stores,
  products,
  fallbackBills,
  onPrintBill,
  onDownloadPdf,
  onSendWhatsApp,
  onViewDetails,
  onCreateNewBill,
  onCountChange,
}: RecentBillsPanelProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const yesterdayIso = useMemo(() => shiftIsoDate(todayIso, -1), [todayIso]);

  const [filters, setFilters] = useState<RecentBillsFilters>(() =>
    createDefaultRecentBillsFilters(todayIso)
  );
  const [searchInput, setSearchInput] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  // 250ms debounce for search input so typing never triggers per-character requests
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.search === searchInput ? prev : { ...prev, search: searchInput }));
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Filter options merge active catalog/stores with any historical entries already cached
  const filterOptions = useMemo(
    () => extractBillFilterOptions(fallbackBills, stores, products),
    [fallbackBills, stores, products]
  );

  const selectedStoreOption = useMemo(
    () => filterOptions.stores.find((s) => s.key === filters.storeKey),
    [filterOptions.stores, filters.storeKey]
  );
  const selectedProductOption = useMemo(
    () => filterOptions.products.find((p) => p.key === filters.productKey),
    [filterOptions.products, filters.productKey]
  );

  const {
    data,
    isLoading,
    isFetching,
    isFetchingNextPage,
    isPlaceholderData,
    hasNextPage,
    fetchNextPage,
  } = useInfiniteRecentBills(bizId, filters, {
    enabled: true,
    fallbackBills,
    storeLabelHint: selectedStoreOption?.isWalkin ? undefined : selectedStoreOption?.label,
    productLabelHint: selectedProductOption?.label,
  });

  const bills = useMemo(() => {
    if (!data?.pages) return [];
    const seen = new Set<string>();
    const out: any[] = [];
    for (const page of data.pages) {
      for (const slip of page.dispatches || []) {
        const key = String(slip?.id || slip?.invoiceNumber || "");
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        out.push(slip);
      }
    }
    return out;
  }, [data?.pages]);

  // Pre-compute slip summary once per bill item
  const summarizedBills = useMemo(
    () => bills.map((slip) => ({ slip, summary: summarizeB2BSlip(slip) })),
    [bills]
  );

  const latestPage = data?.pages?.[data.pages.length - 1];
  const totalCount = latestPage?.totalCount ?? bills.length;
  const summary = latestPage?.summary ?? {
    totalBilled: 0,
    unpaidDues: 0,
    deliveredQty: 0,
    returnedQty: 0,
    matchedProductDeliveredQty: 0,
    matchedProductReturnedQty: 0,
  };

  const dateWindow = useMemo(() => resolveDateWindow(filters, todayIso), [filters, todayIso]);
  const secondaryActiveCount = useMemo(() => countActiveSecondaryFilters(filters), [filters]);
  const totalActiveCount = useMemo(
    () => countActiveRecentBillsFilters(filters, todayIso),
    [filters, todayIso]
  );

  // Sync active count and day label up to the parent chip & header pill
  // Skip while loading or displaying keepPreviousData placeholder so the old filter's count never leaks onto the new label
  useEffect(() => {
    if (!onCountChange || isLoading || isPlaceholderData) return;
    onCountChange({
      count: totalCount,
      label: dateWindow.shortChipLabel,
      isFiltered: totalActiveCount > 0,
    });
  }, [onCountChange, isLoading, isPlaceholderData, totalCount, dateWindow.shortChipLabel, totalActiveCount]);

  // Infinite scroll via IntersectionObserver
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchNextPage();
        }
      },
      { rootMargin: "240px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const handleStepDay = (delta: number) => {
    setFilters((prev) => {
      const base = prev.dateMode === "day" ? prev.selectedDate : todayIso;
      return {
        ...prev,
        dateMode: "day",
        selectedDate: shiftIsoDate(base, delta),
      };
    });
  };

  const handleSelectDatePreset = (preset: "today" | "yesterday" | "7d" | "30d" | "custom" | "all") => {
    if (preset === "today") {
      setFilters((prev) => ({ ...prev, dateMode: "day", selectedDate: todayIso }));
    } else if (preset === "yesterday") {
      setFilters((prev) => ({ ...prev, dateMode: "day", selectedDate: yesterdayIso }));
    } else if (preset === "custom") {
      setFilters((prev) => ({
        ...prev,
        dateMode: "custom",
        customFrom: prev.customFrom || shiftIsoDate(todayIso, -6),
        customTo: prev.customTo || todayIso,
      }));
    } else {
      setFilters((prev) => ({ ...prev, dateMode: preset as RecentBillsDateMode }));
    }
  };

  const handleResetFilters = () => {
    setSearchInput("");
    setFilters(createDefaultRecentBillsFilters(todayIso));
  };

  const activePresetId = useMemo(() => {
    if (filters.dateMode === "day") {
      if (filters.selectedDate === todayIso) return "today";
      if (filters.selectedDate === yesterdayIso) return "yesterday";
      return "specific";
    }
    return filters.dateMode;
  }, [filters.dateMode, filters.selectedDate, todayIso, yesterdayIso]);

  const remainingToLoad = Math.max(0, totalCount - bills.length);
  const canStepNextDay = filters.dateMode !== "day" || filters.selectedDate < todayIso;

  return (
    <div className="space-y-3.5 animate-in fade-in">
      {/* Unified Day-First Filter Toolbar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs space-y-3">
        {/* Top Row: Day Navigator + Quick Range Pills */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          {/* Compact Day Stepper with Jump-to-Date */}
          <div className="inline-flex items-center gap-1 bg-slate-100/90 border border-slate-200/80 rounded-xl p-1 w-fit max-w-full">
            <button
              type="button"
              onClick={() => handleStepDay(-1)}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 hover:bg-white hover:text-[#0F172A] transition cursor-pointer shrink-0"
              title="Previous Day"
              aria-label="Previous Day"
            >
              <ChevronLeft size={15} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (dateInputRef.current?.showPicker) {
                  try {
                    dateInputRef.current.showPicker();
                  } catch {
                    dateInputRef.current.click();
                  }
                } else {
                  dateInputRef.current?.click();
                }
              }}
              className="relative px-2.5 h-7 rounded-lg bg-white border border-slate-200/70 shadow-2xs flex items-center gap-1.5 text-xs font-extrabold text-[#0F172A] hover:border-blue-300 transition cursor-pointer whitespace-nowrap"
              title="Pick a specific date"
            >
              <Calendar size={12.5} className="text-blue-600 shrink-0" />
              <span>{dateWindow.label}</span>
              <input
                ref={dateInputRef}
                type="date"
                value={filters.dateMode === "day" ? filters.selectedDate : todayIso}
                max={todayIso}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
                    setFilters((prev) => ({ ...prev, dateMode: "day", selectedDate: val }));
                  }
                }}
                aria-label="Select specific bill date"
                className="sr-only"
              />
            </button>

            <button
              type="button"
              onClick={() => handleStepDay(1)}
              disabled={!canStepNextDay}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 hover:bg-white hover:text-[#0F172A] transition cursor-pointer disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed shrink-0"
              title="Next Day"
              aria-label="Next Day"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          {/* Quick Range Pills */}
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-0.5 lg:pb-0">
            {(
              [
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7d", label: "7D" },
                { id: "30d", label: "30D" },
                { id: "custom", label: "Custom" },
                { id: "all", label: "All Time" },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectDatePreset(preset.id)}
                className={cn(
                  "px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap border",
                  activePresetId === preset.id
                    ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-[#0F172A]"
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Range Inline Inputs (shown only when Custom selected) */}
        {filters.dateMode === "custom" && (
          <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
            <span className="font-bold text-slate-500">From:</span>
            <input
              type="date"
              value={filters.customFrom}
              max={todayIso}
              onChange={(e) => setFilters((prev) => ({ ...prev, customFrom: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <span className="font-bold text-slate-500">To:</span>
            <input
              type="date"
              value={filters.customTo}
              max={todayIso}
              onChange={(e) => setFilters((prev) => ({ ...prev, customTo: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        )}

        {/* Primary Search, Store & Filters Toggle Row */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search bill #, store, phone, or product..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full h-9 pl-8.5 pr-8 rounded-xl text-xs bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StoreFilterDropdown
              value={filters.storeKey}
              options={filterOptions.stores}
              onChange={(nextKey) => setFilters((prev) => ({ ...prev, storeKey: nextKey }))}
            />

            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={cn(
                "h-9 px-3 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0",
                showAdvanced || secondaryActiveCount > 0
                  ? "bg-blue-50 text-blue-700 border-blue-200"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              )}
            >
              <SlidersHorizontal size={13} />
              <span>Filters</span>
              {secondaryActiveCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-blue-600 text-white tabular-nums">
                  {secondaryActiveCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Expandable Secondary Filter Row */}
        {showAdvanced && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2.5 border-t border-slate-100 animate-in fade-in">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                Product
              </label>
              <select
                value={filters.productKey}
                onChange={(e) => setFilters((prev) => ({ ...prev, productKey: e.target.value }))}
                aria-label="Filter by product"
                className="w-full h-9 px-2.5 rounded-xl text-xs font-bold bg-slate-50 border border-slate-200 text-[#0F172A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value="">All Products</option>
                {filterOptions.products.map((prod) => (
                  <option key={prod.key} value={prod.key}>
                    {prod.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                Payment Status
              </label>
              <select
                value={filters.payment}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, payment: e.target.value as RecentBillsPaymentFilter }))
                }
                aria-label="Filter by payment status"
                className="w-full h-9 px-2.5 rounded-xl text-xs font-bold bg-slate-50 border border-slate-200 text-[#0F172A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value="all">All Statuses</option>
                <option value="due">Pending Due</option>
                <option value="partial">Partial Paid</option>
                <option value="paid">Settled (Paid)</option>
                <option value="credit">Return Credit</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                Bill Type
              </label>
              <select
                value={filters.type}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, type: e.target.value as RecentBillsTypeFilter }))
                }
                aria-label="Filter by bill type"
                className="w-full h-9 px-2.5 rounded-xl text-xs font-bold bg-slate-50 border border-slate-200 text-[#0F172A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value="all">All Bill Types</option>
                <option value="delivery">Delivery Only</option>
                <option value="mixed">Incl. Return</option>
                <option value="return">Return Credit Only</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                Sort By
              </label>
              <select
                value={filters.sortBy}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, sortBy: e.target.value as RecentBillsSortBy }))
                }
                aria-label="Sort bills"
                className="w-full h-9 px-2.5 rounded-xl text-xs font-bold bg-slate-50 border border-slate-200 text-[#0F172A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="amount_desc">Highest Amount (₹)</option>
                <option value="amount_asc">Lowest Amount (₹)</option>
              </select>
            </div>
          </div>
        )}

        {/* Active Filter Chips + Reset */}
        {totalActiveCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
            {filters.storeKey && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                Store: {selectedStoreOption?.label || "Selected"}
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, storeKey: "" }))}
                  className="hover:text-blue-900 cursor-pointer"
                  aria-label="Remove store filter"
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {filters.productKey && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold">
                Product: {selectedProductOption?.label || "Selected"}
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, productKey: "" }))}
                  className="hover:text-indigo-900 cursor-pointer"
                  aria-label="Remove product filter"
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {filters.payment !== "all" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-bold capitalize">
                Status: {filters.payment}
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, payment: "all" }))}
                  className="hover:text-slate-900 cursor-pointer"
                  aria-label="Remove status filter"
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {filters.type !== "all" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold capitalize">
                Type: {filters.type === "mixed" ? "Incl. Return" : filters.type}
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, type: "all" }))}
                  className="hover:text-amber-950 cursor-pointer"
                  aria-label="Remove type filter"
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {filters.sortBy !== "newest" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-bold">
                Sort: {filters.sortBy === "oldest" ? "Oldest" : filters.sortBy === "amount_desc" ? "High ₹" : "Low ₹"}
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, sortBy: "newest" }))}
                  className="hover:text-slate-900 cursor-pointer"
                  aria-label="Reset sort"
                >
                  <X size={11} />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-auto text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
            >
              Reset all
            </button>
          </div>
        )}

        {/* Compact Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-[#64748B]">
          <div className="flex items-center gap-2">
            <span>
              Showing <strong className="text-[#0F172A] tabular-nums">{bills.length}</strong>
              {totalCount > bills.length ? (
                <>
                  {" "}
                  of <strong className="text-[#0F172A] tabular-nums">{totalCount}</strong>
                </>
              ) : null}{" "}
              {totalCount === 1 ? "bill" : "bills"}
            </span>
            {isFetching && !isFetchingNextPage && (
              <Loader2 size={12} className="animate-spin text-blue-600" aria-label="Refreshing" />
            )}
          </div>

          {totalCount > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] font-semibold">
              <span>
                Billed:{" "}
                <strong className="text-[#0F172A] tabular-nums">
                  {summary.totalBilled < 0
                    ? `-₹${Math.abs(summary.totalBilled).toLocaleString("en-IN")}`
                    : `₹${summary.totalBilled.toLocaleString("en-IN")}`}
                </strong>
              </span>
              {summary.unpaidDues > 0 && (
                <span>
                  Due:{" "}
                  <strong className="text-rose-600 tabular-nums">
                    ₹{summary.unpaidDues.toLocaleString("en-IN")}
                  </strong>
                </span>
              )}
              {filters.productKey && (
                <span className="text-indigo-700 font-bold tabular-nums">
                  {selectedProductOption?.label}: {summary.matchedProductDeliveredQty} pcs
                  {summary.matchedProductReturnedQty > 0 ? ` · ↺ ${summary.matchedProductReturnedQty} returned` : ""}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Initial Loading Skeleton */}
      {isLoading ? (
        <RecentBillsSkeleton />
      ) : (
        <>
          {/* MOBILE & TABLET VIEW */}
          <div className="lg:hidden space-y-3">
            {summarizedBills.map(({ slip, summary: s }) => (
              <MobileBillCard
                key={slip.id || slip.invoiceNumber}
                slip={slip}
                summary={s}
                onPrintBill={onPrintBill}
                onDownloadPdf={onDownloadPdf}
                onSendWhatsApp={onSendWhatsApp}
                onViewDetails={onViewDetails}
              />
            ))}

            {summarizedBills.length === 0 && (
              <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center space-y-3">
                <p className="font-extrabold text-sm text-[#0F172A]">
                  No bills found for {dateWindow.label}
                </p>
                <p className="text-xs text-slate-500">
                  {totalActiveCount > 0
                    ? "Try switching to another day or clearing your active filters."
                    : "Record a new bill or check yesterday's bills."}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {filters.dateMode === "day" && filters.selectedDate === todayIso && (
                    <button
                      type="button"
                      onClick={() => handleSelectDatePreset("yesterday")}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    >
                      View Yesterday
                    </button>
                  )}
                  {filters.dateMode !== "7d" && (
                    <button
                      type="button"
                      onClick={() => handleSelectDatePreset("7d")}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    >
                      Last 7 Days
                    </button>
                  )}
                  {totalActiveCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onCreateNewBill}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                  >
                    New Dispatch
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* DESKTOP VIEW */}
          <div className="hidden lg:block bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            {summarizedBills.length > 0 ? (
              <div className="w-full">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                      <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Bill #</th>
                      <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Date &amp; Time</th>
                      <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Store / Client</th>
                      <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Items Summary</th>
                      <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Total Amount</th>
                      <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Status</th>
                      <th className="py-3 px-2 xl:px-3.5 2xl:px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] text-[11.5px] xl:text-xs font-semibold text-[#0F172A]">
                    {summarizedBills.map(({ slip, summary: s }) => (
                      <DesktopBillRow
                        key={slip.id || slip.invoiceNumber}
                        slip={slip}
                        summary={s}
                        onPrintBill={onPrintBill}
                        onDownloadPdf={onDownloadPdf}
                        onSendWhatsApp={onSendWhatsApp}
                        onViewDetails={onViewDetails}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 px-4 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <FileText size={24} />
                </div>
                <h3 className="font-extrabold text-sm text-[#0F172A]">
                  No bills found for {dateWindow.label}
                </h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {totalActiveCount > 0
                    ? "Try switching to another day or clearing your active filters."
                    : "Any bill created from New Dispatch is posted to Client Ledgers and appears here immediately."}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  {filters.dateMode === "day" && filters.selectedDate === todayIso && (
                    <button
                      type="button"
                      onClick={() => handleSelectDatePreset("yesterday")}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    >
                      View Yesterday
                    </button>
                  )}
                  {filters.dateMode !== "7d" && (
                    <button
                      type="button"
                      onClick={() => handleSelectDatePreset("7d")}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    >
                      Last 7 Days
                    </button>
                  )}
                  {totalActiveCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onCreateNewBill}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                  >
                    Create New Dispatch
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Infinite Scroll Sentinel + Fallback Load More */}
          {hasNextPage && (
            <div ref={sentinelRef} className="py-3 flex justify-center">
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isFetchingNextPage ? (
                  <>
                    <Loader2 size={13} className="animate-spin text-blue-600" />
                    <span>Loading more bills...</span>
                  </>
                ) : (
                  <span>Load more bills ({remainingToLoad} remaining)</span>
                )}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
