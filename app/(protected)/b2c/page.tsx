"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useTenant } from "@/lib/context/TenantContext";
import { useIsStoreAdmin } from "@/lib/hooks/useIsStoreAdmin";
import { useToast } from "@/components/ui/Toast";
import {
  useB2CWorkspace,
  useCreateB2CDeliveryMutation,
} from "@/lib/hooks/useB2CData";
import {
  buildDailyRunSheet,
  computeCustomerKhataMap,
  resolveB2CContainerLabel,
  type B2CCustomer,
  type B2CPaymentMode,
} from "@/lib/services/b2cEngine";
import { generateB2CDeliveryWhatsApp } from "@/lib/utils/b2cWhatsapp";
import { toLocalDateIso } from "@/lib/services/b2cAnalytics";
import { cn } from "@/lib/utils/cn";
import {
  CheckCircle2,
  Phone,
  MessageCircle,
  Plus,
  Minus,
  MapPin,
  RotateCcw,
  Users,
  Wallet,
  Loader2,
  ArrowRight,
} from "lucide-react";

export default function B2CTodayPage() {
  const { business } = useTenant();
  const { isAdmin } = useIsStoreAdmin();
  const { toast } = useToast();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";

  const { data: workspace, isLoading } = useB2CWorkspace(bizId);
  const createDelivery = useCreateB2CDeliveryMutation(bizId);

  const todayIso = toLocalDateIso();
  const [selectedArea, setSelectedArea] = useState<string>("all");
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [emptyReturnedMap, setEmptyReturnedMap] = useState<Record<string, number>>({});
  const [payModeMap, setPayModeMap] = useState<Record<string, B2CPaymentMode>>({});
  const [deliveringId, setDeliveringId] = useState<string | null>(null);
  const [lastCompletedToast, setLastCompletedToast] = useState<{
    customerName: string;
    waUrl: string;
  } | null>(null);

  const customers = workspace?.customers || [];
  const products = workspace?.products || [];
  const deliveries = workspace?.deliveries || [];

  const hasReturnableItems = useMemo(
    () => products.some((p) => p.b2c_meta?.is_returnable_container),
    [products]
  );

  const containerLabel = useMemo(
    () => resolveB2CContainerLabel(products, workspace?.vendorPreset),
    [products, workspace?.vendorPreset]
  );

  const khataMap = useMemo(() => computeCustomerKhataMap(deliveries), [deliveries]);

  const runSheet = useMemo(
    () => buildDailyRunSheet(customers, deliveries, todayIso),
    [customers, deliveries, todayIso]
  );

  const areas = useMemo(() => {
    const set = new Set<string>();
    runSheet.forEach((r) => {
      if (r.customer.b2c_meta.area_zone) set.add(r.customer.b2c_meta.area_zone);
    });
    return Array.from(set).sort();
  }, [runSheet]);

  const filteredSheet = useMemo(() => {
    if (selectedArea === "all") return runSheet;
    return runSheet.filter((r) => r.customer.b2c_meta.area_zone === selectedArea);
  }, [runSheet, selectedArea]);

  const todaySummary = useMemo(() => {
    let cashUpiToday = 0;
    for (const d of deliveries) {
      if (d.date === todayIso) {
        if (d.b2c_meta.payment_mode === "cash" || d.b2c_meta.payment_mode === "upi") {
          cashUpiToday += d.paid_amount;
        }
      }
    }
    const doneCount = runSheet.filter((r) => r.deliveredToday).length;
    const totalJarsOut = customers.reduce((sum, c) => sum + (c.b2c_meta.empty_jars_held || 0), 0);
    return {
      cashUpiToday,
      doneCount,
      totalScheduled: runSheet.length,
      totalJarsOut,
    };
  }, [deliveries, todayIso, runSheet, customers]);

  const handleQuickDeliver = async (customer: B2CCustomer) => {
    const primaryDefault = customer.b2c_meta.default_items[0];
    const fallbackProd = products[0];
    const itemName = primaryDefault?.name || fallbackProd?.name || "Daily Supply";
    const itemRate = primaryDefault?.rate ?? fallbackProd?.selling_price ?? 40;
    const itemProduct = products.find(
      (p) => p.id === primaryDefault?.product_id || p.name === itemName
    );
    const isReturnable = Boolean(itemProduct?.b2c_meta?.is_returnable_container);
    const qty = qtyOverrides[customer.id] ?? primaryDefault?.qty ?? 1;
    const returned = emptyReturnedMap[customer.id] ?? (isReturnable ? qty : 0);
    const payMode: B2CPaymentMode =
      payModeMap[customer.id] ||
      (customer.b2c_meta.wallet_balance > 0 ? "wallet" : "khata");

    setDeliveringId(customer.id);
    try {
      const res = await createDelivery.mutateAsync({
        client_id: customer.id,
        client_name: customer.name,
        client_phone: customer.phone,
        client_address: customer.address,
        area_zone: customer.b2c_meta.area_zone,
        flat_no: customer.b2c_meta.flat_no,
        date: todayIso,
        items: [
          {
            product_id: itemProduct?.id || primaryDefault?.product_id,
            name: itemName,
            qty,
            rate: itemRate,
            amount: qty * itemRate,
            is_returnable: isReturnable,
          },
        ],
        containers_delivered: isReturnable ? qty : 0,
        containers_returned: isReturnable ? returned : 0,
        payment_mode: payMode,
      });

      const nextPending =
        (khataMap[customer.id] || 0) + Number(res?.delivery?.balance_due || 0);
      const wa = generateB2CDeliveryWhatsApp({
        delivery: res.delivery,
        customer: res.customer || customer,
        totalPendingKhata: nextPending,
        business,
        containerLabel,
      });

      setLastCompletedToast({ customerName: customer.name, waUrl: wa.waUrl });
      toast({
        title: res?.offline
          ? `Delivered Offline · ${customer.name}`
          : `Delivered to ${customer.name}`,
        description: res?.offline
          ? `${qty} × ${itemName} saved locally (will auto-sync).`
          : `${qty} × ${itemName} logged.`,
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Delivery Save Failed",
        description: err?.message || "Please try again.",
        variant: "error",
      });
    } finally {
      setDeliveringId(null);
    }
  };

  if (isLoading && !workspace) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
        <p className="text-xs font-semibold text-slate-500">Loading today&apos;s drops...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      {/* 1. Top Big-Number Summary Strip */}
      <div className={cn("grid gap-2 sm:gap-3", isAdmin ? "grid-cols-3" : "grid-cols-2")}>
        {isAdmin && (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] px-3 py-2.5 sm:p-3.5 shadow-2xs min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-tight sm:tracking-wide text-[#64748B] truncate">
            <span className="sm:hidden">Cash / UPI</span>
            <span className="hidden sm:inline">Today Cash/UPI</span>
          </div>
          <div className="text-base xs:text-lg sm:text-xl font-black text-emerald-600 tabular-nums leading-tight mt-1 truncate">
            {sym}
            {Math.round(todaySummary.cashUpiToday).toLocaleString("en-IN")}
          </div>
        </div>
        )}

        <div className="bg-white rounded-2xl border border-[#E2E8F0] px-3 py-2.5 sm:p-3.5 shadow-2xs min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-tight sm:tracking-wide text-[#64748B] truncate">
            Drops Done
          </div>
          <div className="text-base xs:text-lg sm:text-xl font-black text-[#0F172A] tabular-nums leading-tight mt-1 truncate">
            {todaySummary.doneCount}
            <span className="text-xs font-bold text-slate-400">
              /{todaySummary.totalScheduled}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E8F0] px-3 py-2.5 sm:p-3.5 shadow-2xs min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-tight sm:tracking-wide text-[#64748B] truncate">
            {hasReturnableItems ? `Empty ${containerLabel}s` : "Customers"}
          </div>
          <div className="text-base xs:text-lg sm:text-xl font-black text-[#2563EB] tabular-nums leading-tight mt-1 truncate">
            {hasReturnableItems ? todaySummary.totalJarsOut : customers.length}
          </div>
        </div>
      </div>

      {/* Instant WhatsApp Share Bar after 1-Tap Drop */}
      {lastCompletedToast && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 text-xs font-bold text-[#0F172A] truncate">
            ✓ Delivered to {lastCompletedToast.customerName}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={lastCompletedToast.waUrl}
              target="_blank"
              rel="noreferrer"
              className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs"
            >
              <MessageCircle size={14} className="shrink-0" aria-hidden="true" />
              <span>Send WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => setLastCompletedToast(null)}
              aria-label="Dismiss notification"
              className="h-9 px-2 text-xs font-bold text-slate-600 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* 2. Area / Building Filter Chips */}
      {areas.length > 0 && (
        <div className="-mx-3 px-3 sm:mx-0 sm:px-0 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedArea("all")}
            className={cn(
              "h-9 px-3.5 rounded-full text-xs font-extrabold whitespace-nowrap border transition cursor-pointer shrink-0",
              selectedArea === "all"
                ? "bg-[#0F172A] text-white border-[#0F172A]"
                : "bg-white text-slate-600 border-[#E2E8F0]"
            )}
          >
            All Areas ({runSheet.length})
          </button>
          {areas.map((area) => (
            <button
              key={area}
              type="button"
              onClick={() => setSelectedArea(area)}
              className={cn(
                "h-9 px-3.5 rounded-full text-xs font-bold whitespace-nowrap border transition cursor-pointer shrink-0 inline-flex items-center gap-1.5",
                selectedArea === area
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-white text-slate-700 border-[#E2E8F0]"
              )}
            >
              <MapPin size={12} className="shrink-0" aria-hidden="true" />
              <span className="max-w-[180px] sm:max-w-[240px] truncate">{area}</span>
            </button>
          ))}
        </div>
      )}

      {/* 4. Today's Delivery Run-Sheet Cards */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <h2 className="text-sm font-black text-[#0F172A]">Today&apos;s Delivery Route</h2>
        <Link
          href="/b2c/sell"
          className="min-h-[36px] px-2.5 -mr-1.5 rounded-xl hover:bg-blue-50 active:bg-blue-100 text-xs font-extrabold text-[#2563EB] inline-flex items-center gap-1 transition-colors shrink-0"
        >
          <span>+ Walk-in Sale</span>
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>

      {filteredSheet.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#E2E8F0] p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
            <Users size={22} />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-black text-[#0F172A]">No daily drops scheduled yet</h3>
            <p className="text-xs text-[#64748B] max-w-xs mx-auto">
              Add your regular customers with a Daily or Weekday plan, or tap Quick Sale for walk-in orders.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href="/b2c/customers?add=1"
              className="h-11 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Plus size={15} />
              <span>Add Customer</span>
            </Link>
            <Link
              href="/b2c/sell"
              className="h-11 px-4 rounded-xl bg-slate-100 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 border border-slate-200"
            >
              <span>Quick Sale</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filteredSheet.map(({ customer, deliveredToday }) => {
            const defaultItem = customer.b2c_meta.default_items[0];
            const fallbackProd = products[0];
            const itemName = defaultItem?.name || fallbackProd?.name || "Daily Item";
            const itemRate = defaultItem?.rate ?? fallbackProd?.selling_price ?? 40;
            const matchedProd = products.find(
              (p) => p.id === defaultItem?.product_id || p.name === itemName
            );
            const isReturnable = Boolean(matchedProd?.b2c_meta?.is_returnable_container);
            const qty = qtyOverrides[customer.id] ?? defaultItem?.qty ?? 1;
            const returned = emptyReturnedMap[customer.id] ?? (isReturnable ? qty : 0);
            const payMode =
              payModeMap[customer.id] ||
              (customer.b2c_meta.wallet_balance > 0 ? "wallet" : "khata");
            const pendingDue = khataMap[customer.id] || 0;
            const isSaving = deliveringId === customer.id;

            return (
              <div
                key={customer.id}
                className={cn(
                  "@container rounded-2xl border p-3.5 transition-all space-y-3",
                  deliveredToday
                    ? "bg-blue-50/40 border-blue-200"
                    : "bg-white border-[#E2E8F0] shadow-2xs"
                )}
              >
                {/* Top Row: Flat + Name + Plan Badge + Quick Call */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {customer.b2c_meta.flat_no && (
                        <span className="px-2 py-0.5 rounded-lg bg-[#0F172A] text-white text-[11px] font-black shrink-0">
                          {customer.b2c_meta.flat_no}
                        </span>
                      )}
                      <h3 className="text-[15px] sm:text-sm font-black text-[#0F172A] truncate max-w-[180px] xs:max-w-[220px] sm:max-w-none">
                        {customer.name}
                      </h3>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase shrink-0">
                        {customer.b2c_meta.schedule_type.replace("_", " ")}
                      </span>
                      {deliveredToday && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold shrink-0 whitespace-nowrap">
                          ✓ Done Today
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-x-2.5 gap-y-1 text-[11px] text-[#64748B] flex-wrap">
                      <span className="inline-flex items-center gap-1 min-w-0 max-w-full">
                        <MapPin size={11} className="shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{customer.b2c_meta.area_zone || "General Area"}</span>
                      </span>
                      {pendingDue > 0 && (
                        <span className="font-extrabold text-rose-600 whitespace-nowrap">
                          Due: {sym}
                          {Math.round(pendingDue)}
                        </span>
                      )}
                      {customer.b2c_meta.wallet_balance > 0 && (
                        <span className="font-extrabold text-emerald-700 inline-flex items-center gap-0.5 whitespace-nowrap">
                          <Wallet size={11} className="shrink-0" aria-hidden="true" />
                          Adv: {sym}
                          {Math.round(customer.b2c_meta.wallet_balance)}
                        </span>
                      )}
                      {customer.b2c_meta.empty_jars_held > 0 && (
                        <span className="font-extrabold text-[#2563EB] inline-flex items-center gap-0.5 whitespace-nowrap">
                          <RotateCcw size={11} className="shrink-0" aria-hidden="true" />
                          {customer.b2c_meta.empty_jars_held} {containerLabel}s
                        </span>
                      )}
                    </div>
                  </div>

                  {customer.phone && (
                    <a
                      href={`tel:${customer.phone}`}
                      aria-label={`Call ${customer.name}`}
                      className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 flex items-center justify-center shrink-0 transition"
                    >
                      <Phone size={17} aria-hidden="true" />
                    </a>
                  )}
                </div>

                {/* Unified Item Stepper & Optional Empty Return Surface (aligned steppers on all widths) */}
                {!deliveredToday && (
                  <div className="space-y-2.5">
                    <div className="rounded-xl border border-slate-200/90 overflow-hidden divide-y divide-slate-200/80">
                      <div className="bg-slate-50/80 px-3 py-2.5 flex items-center justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-extrabold text-[#0F172A] truncate">
                            {itemName}
                          </div>
                          <div className="text-xs font-black text-[#2563EB] tabular-nums">
                            {sym}
                            {(qty * itemRate).toLocaleString("en-IN")}
                            {qty > 1 && (
                              <span className="ml-1 text-[10.5px] font-semibold text-slate-400">
                                ({qty} × {sym}
                                {itemRate})
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setQtyOverrides((p) => ({ ...p, [customer.id]: Math.max(1, qty - 1) }))
                            }
                            className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 active:scale-95 shadow-2xs transition cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus size={15} aria-hidden="true" />
                          </button>
                          <span className="w-7 text-center text-sm font-black text-[#0F172A] tabular-nums select-none">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setQtyOverrides((p) => ({ ...p, [customer.id]: qty + 1 }))
                            }
                            className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 active:scale-95 shadow-2xs transition cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            <Plus size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {isReturnable && (
                        <div className="bg-blue-50/55 px-3 py-2 flex items-center justify-between gap-2.5">
                          <div className="min-w-0 flex-1 inline-flex items-center gap-1.5">
                            <RotateCcw size={13} className="text-[#2563EB] shrink-0" aria-hidden="true" />
                            <span className="text-xs font-extrabold text-[#1E3A8A] truncate">
                              Empty {containerLabel}s Back
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setEmptyReturnedMap((p) => ({
                                  ...p,
                                  [customer.id]: Math.max(0, returned - 1),
                                }))
                              }
                              className="w-9 h-9 rounded-lg bg-white border border-blue-200 flex items-center justify-center text-[#2563EB] active:scale-95 shadow-2xs transition cursor-pointer"
                              aria-label="Decrease empty returned"
                            >
                              <Minus size={15} aria-hidden="true" />
                            </button>
                            <span className="w-7 text-center text-sm font-black tabular-nums text-[#1E3A8A] select-none">
                              {returned}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEmptyReturnedMap((p) => ({
                                  ...p,
                                  [customer.id]: returned + 1,
                                }))
                              }
                              className="w-9 h-9 rounded-lg bg-white border border-blue-200 flex items-center justify-center text-[#2563EB] active:scale-95 shadow-2xs transition cursor-pointer"
                              aria-label="Increase empty returned"
                            >
                              <Plus size={15} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Payment Mode Selector + Royal Blue Mark Delivered CTA */}
                    <div className="flex flex-col @md:flex-row @md:items-center gap-2">
                      <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl w-full @md:w-auto @md:shrink-0">
                        {(["khata", "cash", "upi"] as const).map((pm) => (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => setPayModeMap((p) => ({ ...p, [customer.id]: pm }))}
                            className={cn(
                              "px-2.5 h-9 rounded-lg text-[11px] font-extrabold uppercase tracking-wide whitespace-nowrap transition cursor-pointer",
                              payMode === pm || (payMode === "wallet" && pm === "khata")
                                ? "bg-white text-[#0F172A] shadow-2xs"
                                : "text-slate-500"
                            )}
                          >
                            {pm === "khata"
                              ? customer.b2c_meta.wallet_balance > 0
                                ? "Adv"
                                : "Pending"
                              : pm}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleQuickDeliver(customer)}
                        className="w-full @md:flex-1 h-11 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] disabled:opacity-60 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-xs transition cursor-pointer"
                      >
                        {isSaving ? (
                          <Loader2 size={16} className="animate-spin shrink-0" />
                        ) : (
                          <>
                            <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
                            <span>Mark Delivered</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
