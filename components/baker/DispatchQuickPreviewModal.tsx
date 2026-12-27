"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  X,
  CreditCard,
  ArrowUpRight,
  Copy,
  Check,
  MessageCircle,
  Package,
  RotateCcw,
  Store,
  Calendar,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import {
  formatCafeName,
  capitalizeWords,
  getB2BSlipRemainingDue,
} from "@/lib/utils/bakerUtils";
import {
  summarizeB2BSlip,
  formatDispatchNumber,
  formatSlipDateWithTime,
  generateWhatsAppSlipMessage,
  type WhatsAppSlipParams,
} from "@/lib/utils/b2bSlipWhatsapp";

export interface PreviewSlipRecord {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone?: string;
  totalAmount: number;
  paidAmount?: number;
  balanceDue?: number;
  status: "paid" | "unpaid";
  date: string;
  createdAt?: string;
  title?: string;
  isReturn?: boolean;
  items?: Array<{
    id?: string;
    name?: string;
    qty?: number;
    unit?: string;
    rate?: number;
    amount?: number;
    isReturn?: boolean;
  }>;
}

export interface DispatchQuickPreviewModalProps {
  slip: PreviewSlipRecord | null;
  onClose: () => void;
  business?: WhatsAppSlipParams["business"];
  isAdmin?: boolean;
  onFocusStore?: (storeName: string) => void;
}

export default function DispatchQuickPreviewModal({
  slip,
  onClose,
  business,
  isAdmin = false,
  onFocusStore,
}: DispatchQuickPreviewModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const [copiedNote, setCopiedNote] = useState(false);

  useEffect(() => {
    if (!slip) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [slip, onClose]);

  const slipDetails = useMemo(() => {
    if (!slip) return null;
    const summary = summarizeB2BSlip(slip);
    const remainingDue = getB2BSlipRemainingDue(slip);
    const absTotal = Math.abs(Number(slip.totalAmount || summary.netTotal || 0));
    const isPartiallyPaid =
      slip.status !== "paid" && remainingDue > 0 && remainingDue < absTotal;
    const paidSoFar =
      slip.status === "paid"
        ? absTotal
        : Math.max(0, Math.round((absTotal - Math.max(0, remainingDue)) * 100) / 100);

    const normalizedItems = summary.allItems.map((it) => ({
      name: capitalizeWords(it.name || "Item"),
      qty: it.qty,
      rate: it.rate,
      amount: it.amount,
      isReturn: it.isReturn,
    }));

    const waPayload = generateWhatsAppSlipMessage({
      slip: {
        invoiceNumber: slip.invoiceNumber,
        date: slip.date,
        customerName: slip.customerName,
        customerPhone: slip.customerPhone,
        totalAmount: slip.totalAmount,
        paidAmount: slip.paidAmount,
        balanceDue: slip.balanceDue,
        status: slip.status,
        isReturn: slip.isReturn,
        title: slip.title,
        items: normalizedItems,
      },
      business,
    });

    return {
      summary,
      remainingDue,
      absTotal,
      isPartiallyPaid,
      paidSoFar,
      waPayload,
    };
  }, [slip, business]);

  const handleCopyMessage = async () => {
    if (!slipDetails?.waPayload.message) return;
    try {
      await navigator.clipboard.writeText(slipDetails.waPayload.message);
      setCopiedNote(true);
      window.setTimeout(() => setCopiedNote(false), 1800);
    } catch {}
  };

  return (
    <AnimatePresence>
      {slip && slipDetails && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-slip-modal-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs"
          />

          {/* Modal / Bottom Sheet Card */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: 28, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 20, scale: 0.97 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: "spring", stiffness: 380, damping: 30 }
            }
            className="relative z-10 w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
          >
            {/* Top Accent Strip */}
            <div
              className={cn(
                "h-1.5 w-full",
                slip.status === "paid"
                  ? "bg-gradient-to-r from-emerald-500 to-teal-500"
                  : slipDetails.isPartiallyPaid
                  ? "bg-gradient-to-r from-amber-500 to-orange-500"
                  : "bg-gradient-to-r from-blue-600 to-indigo-600"
              )}
            />

            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-black px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                    {formatDispatchNumber(slip.invoiceNumber)}
                  </span>
                  <span
                    className={cn(
                      "text-[10.5px] font-extrabold px-2 py-0.5 rounded-full border",
                      slip.status === "paid"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : slipDetails.isPartiallyPaid
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : "bg-rose-50 text-rose-700 border-rose-200"
                    )}
                  >
                    {slip.status === "paid"
                      ? "Settled"
                      : slipDetails.isPartiallyPaid
                      ? `₹${Math.round(slipDetails.remainingDue).toLocaleString("en-IN")} Remaining`
                      : "Pending Payment"}
                  </span>
                </div>

                <h3
                  id="quick-slip-modal-title"
                  className="text-base sm:text-lg font-black text-slate-900 tracking-tight mt-1.5 flex items-center gap-1.5 truncate"
                >
                  <Store size={16} className="text-slate-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">{formatCafeName(slip.customerName)}</span>
                </h3>

                <div className="flex items-center gap-3 text-[11px] text-slate-500 font-medium mt-0.5 flex-wrap">
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={11} className="text-slate-400" aria-hidden="true" />
                    {formatSlipDateWithTime(slip) || slip.date}
                  </span>
                  {onFocusStore && (
                    <button
                      type="button"
                      onClick={() => {
                        onFocusStore(formatCafeName(slip.customerName));
                        onClose();
                      }}
                      className="text-blue-600 hover:underline font-bold cursor-pointer"
                    >
                      Filter hub to this store →
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close slip preview"
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            {/* Body: Line Items & Financial Breakdown */}
            <div className="px-4 sm:px-5 py-4 overflow-y-auto space-y-4 flex-1">
              {/* Delivered Items */}
              {slipDetails.summary.deliveredItems.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Package size={12} className="text-blue-600" aria-hidden="true" />
                      Delivered Items ({slipDetails.summary.deliveredQty} pcs)
                    </span>
                    <span>Amount</span>
                  </div>
                  <div className="rounded-2xl border border-slate-200/90 divide-y divide-slate-100 bg-slate-50/50">
                    {slipDetails.summary.deliveredItems.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-extrabold text-slate-900 truncate">
                            {capitalizeWords(item.name)}
                          </p>
                          <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                            {item.qty} {item.unit || "pcs"} × ₹{item.rate.toLocaleString("en-IN")}
                          </p>
                        </div>
                        <span className="font-black text-slate-900 tabular-nums shrink-0">
                          ₹{Math.abs(item.amount).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Returned Items (if mixed or return credit note) */}
              {slipDetails.summary.returnedItems.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-rose-600">
                    <span className="inline-flex items-center gap-1.5">
                      <RotateCcw size={12} aria-hidden="true" />
                      Returned / Deducted ({slipDetails.summary.returnedQty} pcs)
                    </span>
                    <span>Credit</span>
                  </div>
                  <div className="rounded-2xl border border-rose-200/80 divide-y divide-rose-100 bg-rose-50/30">
                    {slipDetails.summary.returnedItems.map((item, idx) => (
                      <div
                        key={`ret-${item.name}-${idx}`}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-extrabold text-slate-900 truncate">
                            {capitalizeWords(item.name)}
                          </p>
                          <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                            {item.qty} {item.unit || "pcs"} × ₹{item.rate.toLocaleString("en-IN")}
                          </p>
                        </div>
                        <span className="font-black text-rose-600 tabular-nums shrink-0">
                          -₹{Math.abs(item.amount).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Summary Totals Box */}
              <div className="rounded-2xl bg-slate-900 text-white p-3.5 sm:p-4 space-y-1.5 text-xs">
                {slipDetails.summary.isMixed && (
                  <>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Gross Delivered</span>
                      <span className="font-bold tabular-nums">
                        ₹{slipDetails.summary.grossDelivered.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-rose-300">
                      <span>Less Returns</span>
                      <span className="font-bold tabular-nums">
                        -₹{slipDetails.summary.returnDeduction.toLocaleString("en-IN")}
                      </span>
                    </div>
                  </>
                )}

                <div className="flex items-center justify-between text-sm font-black pt-0.5">
                  <span>Slip Total</span>
                  <span className="tabular-nums text-base">
                    ₹{slip.totalAmount.toLocaleString("en-IN")}
                  </span>
                </div>

                {slipDetails.paidSoFar > 0 && slipDetails.remainingDue > 0 && (
                  <div className="flex items-center justify-between text-emerald-300 text-[11px] pt-1 border-t border-slate-800">
                    <span>Paid So Far</span>
                    <span className="font-bold tabular-nums">
                      ₹{slipDetails.paidSoFar.toLocaleString("en-IN")}
                    </span>
                  </div>
                )}

                {slipDetails.remainingDue > 0 && (
                  <div className="flex items-center justify-between text-rose-300 text-xs font-extrabold pt-1 border-t border-slate-800">
                    <span>Balance Due</span>
                    <span className="tabular-nums">
                      ₹{Math.round(slipDetails.remainingDue).toLocaleString("en-IN")}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Action Footer */}
            <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 sm:flex-initial">
                <a
                  href={slipDetails.waPayload.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 sm:flex-initial h-9 px-3.5 rounded-xl text-xs font-extrabold bg-[#16A34A] hover:bg-emerald-700 text-white transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-2xs active:scale-95"
                >
                  <MessageCircle size={14} className="shrink-0" aria-hidden="true" />
                  <span>WhatsApp Slip</span>
                </a>

                <button
                  type="button"
                  onClick={handleCopyMessage}
                  title="Copy formatted WhatsApp note"
                  className="h-9 px-2.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-all inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedNote ? (
                    <>
                      <Check size={13} className="text-emerald-600" aria-hidden="true" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} className="text-slate-500" aria-hidden="true" />
                      <span className="hidden xs:inline">Copy</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                {isAdmin && slipDetails.remainingDue > 0 && (
                  <Link
                    href={`/b2b/payments?store=${encodeURIComponent(formatCafeName(slip.customerName))}`}
                    onClick={onClose}
                    className="flex-1 sm:flex-initial h-9 px-3.5 rounded-xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 text-white transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-2xs active:scale-95"
                  >
                    <CreditCard size={13.5} className="shrink-0" aria-hidden="true" />
                    <span>Collect ₹{Math.round(slipDetails.remainingDue).toLocaleString("en-IN")}</span>
                  </Link>
                )}

                <Link
                  href="/b2b/dispatch?tab=history"
                  onClick={onClose}
                  className="h-9 px-3 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-all inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <span>Full History</span>
                  <ArrowUpRight size={13} className="text-slate-400 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
