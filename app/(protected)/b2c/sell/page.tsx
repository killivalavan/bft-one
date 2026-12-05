"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import { useB2CWorkspace, useCreateB2CDeliveryMutation } from "@/lib/hooks/useB2CData";
import { useChannelInventory } from "@/lib/hooks/useChannelInventory";
import { resolveProductInventoryMetrics } from "@/lib/services/channelInventoryEngine";
import {
  computeCustomerKhataMap,
  resolveB2CContainerLabel,
  type B2CPaymentMode,
} from "@/lib/services/b2cEngine";
import { generateB2CDeliveryWhatsApp } from "@/lib/utils/b2cWhatsapp";
import { cn } from "@/lib/utils/cn";
import {
  Plus,
  Minus,
  Search,
  UserCheck,
  RotateCcw,
  CheckCircle2,
  MessageCircle,
  Loader2,
  Package,
  Copy,
  Check,
  X,
} from "lucide-react";

export default function B2CQuickSalePage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";

  const { data: workspace } = useB2CWorkspace(bizId);
  const createDelivery = useCreateB2CDeliveryMutation(bizId);
  const { data: b2cInv } = useChannelInventory(bizId, "b2c");
  const isInventoryOn = Boolean(
    b2cInv?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2c_inventory_enabled") : false)
  );

  const customers = workspace?.customers || [];
  const products = (workspace?.products || []).filter((p) => p.is_active !== false);
  const deliveries = workspace?.deliveries || [];

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("walk-in");
  const [customerSearch, setCustomerSearch] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [emptyReturned, setEmptyReturned] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<B2CPaymentMode>("cash");
  const [completedReceipt, setCompletedReceipt] = useState<{
    customerName: string;
    phone: string;
    total: number;
    message: string;
    waUrl: string;
  } | null>(null);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [submitIntent, setSubmitIntent] = useState<"save" | "whatsapp" | null>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          (c.b2c_meta.flat_no || "").toLowerCase().includes(q) ||
          (c.b2c_meta.area_zone || "").toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [customers, customerSearch]);

  const cartSummary = useMemo(() => {
    const items = products
      .filter((p) => (cart[p.id] || 0) > 0)
      .map((p) => {
        const qty = cart[p.id] || 0;
        return {
          product_id: p.id,
          name: p.name,
          qty,
          rate: p.selling_price,
          amount: qty * p.selling_price,
          is_returnable: Boolean(p.b2c_meta?.is_returnable_container),
        };
      });
    const totalAmount = items.reduce((s, i) => s + i.amount, 0);
    const totalQty = items.reduce((s, i) => s + i.qty, 0);
    const containersDelivered = items
      .filter((i) => i.is_returnable)
      .reduce((s, i) => s + i.qty, 0);
    return { items, totalAmount, totalQty, containersDelivered };
  }, [products, cart]);

  const containerLabel = resolveB2CContainerLabel(products, workspace?.vendorPreset);

  const handleCheckout = async (openWhatsAppSheet = false) => {
    if (createDelivery.isPending) return;
    if (cartSummary.items.length === 0) {
      toast({ title: "Tap an item first", variant: "error" });
      return;
    }
    if (paymentMode === "khata" && !selectedCustomer) {
      toast({
        title: "Select a Customer for Pending",
        description: "Walk-in sales must be paid via Cash or UPI.",
        variant: "error",
      });
      return;
    }

    setSubmitIntent(openWhatsAppSheet ? "whatsapp" : "save");
    try {
      const res = await createDelivery.mutateAsync({
        client_id: selectedCustomer ? selectedCustomer.id : "walk-in",
        client_name: selectedCustomer ? selectedCustomer.name : "Walk-in Customer",
        client_phone: selectedCustomer?.phone || "",
        client_address: selectedCustomer?.address || "",
        area_zone: selectedCustomer?.b2c_meta.area_zone || "",
        flat_no: selectedCustomer?.b2c_meta.flat_no || "",
        items: cartSummary.items,
        containers_delivered: cartSummary.containersDelivered,
        containers_returned: cartSummary.containersDelivered > 0 ? emptyReturned : 0,
        payment_mode: paymentMode,
      });

      const khataMap = computeCustomerKhataMap(deliveries);
      const nextDue =
        (selectedCustomer ? khataMap[selectedCustomer.id] || 0 : 0) +
        Number(res?.delivery?.balance_due || 0);

      const wa = generateB2CDeliveryWhatsApp({
        delivery: res.delivery,
        customer: res.customer || selectedCustomer,
        totalPendingKhata: nextDue,
        business,
        containerLabel,
        receiptTitle: "Sale Receipt",
        isWalkIn: !selectedCustomer,
      });

      const resolvedPhone = res.delivery.client_phone || selectedCustomer?.phone || "";
      setCompletedReceipt({
        customerName: res.delivery.client_name,
        phone: resolvedPhone,
        total: res.delivery.total_amount,
        message: wa.message,
        waUrl: wa.waUrl,
      });
      setCart({});
      setEmptyReturned(0);
      if (openWhatsAppSheet) {
        setCopiedReceipt(false);
        setShareSheetOpen(true);
      }
      toast({
        title: res?.offline ? "Saved Offline (Will Auto-Sync)" : "Sale Recorded",
        description: `${sym}${cartSummary.totalAmount} saved (${paymentMode.toUpperCase()}).`,
        variant: "success",
      });
    } catch (err: unknown) {
      toast({
        title: "Could not save sale",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setSubmitIntent(null);
    }
  };

  const handleCopyReceipt = async () => {
    if (!completedReceipt) return;
    try {
      await navigator.clipboard.writeText(completedReceipt.message);
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2000);
      toast({ title: "Receipt copied to clipboard", variant: "success" });
    } catch {
      toast({ title: "Could not copy automatically", variant: "error" });
    }
  };

  return (
    <div className="space-y-4 pb-52 md:pb-12">
      <div>
        <h1 className="text-lg font-black text-[#0F172A]">Quick Sale</h1>
        <p className="text-xs text-[#64748B]">
          Tap items like a POS register — works for walk-ins or regular households.
        </p>
      </div>

      {/* Receipt Confirmation Banner */}
      {completedReceipt && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-black text-[#0F172A] truncate">
              ✓ Saved {sym}
              {completedReceipt.total} — {completedReceipt.customerName}
            </div>
            <div className="text-[11px] text-[#2563EB] font-semibold">
              Ready to share on WhatsApp
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCopiedReceipt(false);
                setShareSheetOpen(true);
              }}
              className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageCircle size={14} />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => setCompletedReceipt(null)}
              aria-label="Dismiss receipt notice"
              className="h-10 px-2 text-xs font-bold text-slate-600 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Step 1: Pick Customer or Walk-In */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <label htmlFor="b2c-sell-search" className="text-xs font-black text-[#0F172A]">
            1. Customer
          </label>
          <Link href="/b2c/customers?add=1" className="text-[11px] font-extrabold text-[#2563EB]">
            + New Customer
          </Link>
        </div>

        <div className="relative">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="b2c-sell-search"
            name="customerSearch"
            type="text"
            aria-label="Search customer"
            value={customerSearch}
            onChange={(e) => setCustomerSearch(e.target.value)}
            placeholder="Search name, flat no, or phone..."
            className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#E2E8F0] bg-slate-50 text-base sm:text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          <button
            type="button"
            onClick={() => {
              setSelectedCustomerId("walk-in");
              if (paymentMode === "khata") setPaymentMode("cash");
            }}
            className={cn(
              "h-9 px-3 rounded-xl text-xs font-extrabold border whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5",
              selectedCustomerId === "walk-in"
                ? "bg-[#0F172A] text-white border-[#0F172A]"
                : "bg-white text-slate-700 border-[#E2E8F0]"
            )}
          >
            <UserCheck size={13} />
            <span>Walk-in Cash</span>
          </button>

          {filteredCustomers.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCustomerId(c.id)}
              className={cn(
                "h-9 px-3 rounded-xl text-xs font-bold border whitespace-nowrap shrink-0 cursor-pointer max-w-[180px] truncate",
                selectedCustomerId === c.id
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-white text-slate-700 border-[#E2E8F0]"
              )}
            >
              {c.b2c_meta.flat_no ? `${c.b2c_meta.flat_no} · ` : ""}
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Step 2: POS-Style Big Tap Item Cards */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-black text-[#0F172A]">2. Tap Items to Add</span>
          <Link href="/b2c/products" className="text-[11px] font-extrabold text-[#2563EB]">
            Manage Items
          </Link>
        </div>

        {products.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 text-center space-y-2">
            <Package size={24} className="mx-auto text-slate-400" />
            <p className="text-xs font-bold text-slate-700">No items added yet</p>
            <Link
              href="/b2c/products"
              className="inline-flex h-11 px-4 items-center rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold"
            >
              Add Your First Item
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {products.map((prod) => {
              const qty = cart[prod.id] || 0;
              return (
                <div
                  key={prod.id}
                  onClick={() =>
                    setCart((prev) => ({ ...prev, [prod.id]: (prev[prod.id] || 0) + 1 }))
                  }
                  className={cn(
                    "rounded-2xl border p-3 transition-all select-none cursor-pointer flex flex-col justify-between min-h-[116px]",
                    qty > 0
                      ? "bg-[#EFF6FF] border-[#2563EB] ring-2 ring-[#2563EB]/20"
                      : "bg-white border-[#E2E8F0] hover:border-slate-300"
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-xs font-black text-[#0F172A] leading-tight">
                        {prod.name}
                      </span>
                      {prod.b2c_meta?.is_returnable_container && (
                        <RotateCcw size={12} className="text-[#2563EB] shrink-0 mt-0.5" />
                      )}
                    </div>
                    <div className="text-sm font-black text-[#2563EB] mt-1 tabular-nums">
                      {sym}
                      {prod.selling_price}
                      <span className="text-[10px] font-semibold text-slate-400">
                        /{prod.unit}
                      </span>
                    </div>
                    {isInventoryOn && (() => {
                      const metrics = resolveProductInventoryMetrics({
                        inventoryEnabled: true,
                        product: prod,
                        materials: b2cInv?.materials || [],
                        recipes: b2cInv?.recipes || [],
                      });
                      if (metrics.stockStatus !== "low" && metrics.stockStatus !== "out") return null;
                      return (
                        <span
                          className={cn(
                            "mt-1 inline-block px-1.5 py-0.5 rounded text-[9.5px] font-black border",
                            metrics.stockStatus === "out"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-amber-50 text-amber-700 border-amber-200"
                          )}
                        >
                          {metrics.stockStatus === "out" ? "0 stock" : `Low: ${metrics.availableUnits ?? 0}`}
                        </span>
                      );
                    })()}
                  </div>

                  <div
                    className="flex items-center justify-between mt-2.5 pt-2 border-t border-slate-200/70"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {qty > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((p) => ({ ...p, [prod.id]: Math.max(0, qty - 1) }))
                          }
                          aria-label={`Remove one ${prod.name}`}
                          className="w-8 h-8 rounded-lg bg-white border border-blue-300 text-[#2563EB] flex items-center justify-center cursor-pointer"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="text-sm font-black text-[#0F172A] tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCart((p) => ({ ...p, [prod.id]: qty + 1 }))}
                          aria-label={`Add one ${prod.name}`}
                          className="w-8 h-8 rounded-lg bg-[#2563EB] text-white flex items-center justify-center cursor-pointer"
                        >
                          <Plus size={14} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCart((p) => ({ ...p, [prod.id]: 1 }))}
                        className="w-full h-8 rounded-lg bg-slate-100 hover:bg-[#2563EB] hover:text-white text-slate-700 text-xs font-extrabold transition cursor-pointer"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Step 3: Empty Containers Taken Back (auto-shown if cart has returnable items) */}
      {cartSummary.containersDelivered > 0 && selectedCustomer && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-black text-[#1E3A8A]">
              Empty {containerLabel}s Taken Back
            </div>
            <div className="text-[11px] text-[#2563EB]">
              Delivering {cartSummary.containersDelivered} · Currently held:{" "}
              {selectedCustomer.b2c_meta.empty_jars_held}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setEmptyReturned((v) => Math.max(0, v - 1))}
              aria-label="Decrease empty containers returned"
              className="w-10 h-10 rounded-xl bg-white border border-blue-200 text-[#2563EB] flex items-center justify-center cursor-pointer"
            >
              <Minus size={16} />
            </button>
            <span className="w-6 text-center text-base font-black text-[#1E3A8A] tabular-nums">
              {emptyReturned}
            </span>
            <button
              type="button"
              onClick={() => setEmptyReturned((v) => v + 1)}
              aria-label="Increase empty containers returned"
              className="w-10 h-10 rounded-xl bg-[#2563EB] text-white flex items-center justify-center cursor-pointer"
            >
              <Plus size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Sticky Bottom Checkout Bar (Positioned cleanly above mobile bottom bar + center FAB) */}
      {cartSummary.totalQty > 0 && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-4 inset-x-3 md:left-72 md:right-8 z-30 max-w-4xl mx-auto bg-[#0F172A] text-white rounded-2xl p-3 shadow-xl space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs px-1">
            <span className="font-black text-white tabular-nums">
              {cartSummary.totalQty} item{cartSummary.totalQty === 1 ? "" : "s"} · {sym}
              {cartSummary.totalAmount.toLocaleString("en-IN")}
            </span>
            <span className="text-slate-300 font-semibold truncate max-w-[55%]">
              {selectedCustomer
                ? `${selectedCustomer.b2c_meta.flat_no ? `${selectedCustomer.b2c_meta.flat_no} · ` : ""}${selectedCustomer.name}`
                : "Walk-in Cash"}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(["cash", "upi", "khata"] as const).map((pm) => {
              const disabled = pm === "khata" && !selectedCustomer;
              return (
                <button
                  key={pm}
                  type="button"
                  disabled={disabled}
                  onClick={() => setPaymentMode(pm)}
                  className={cn(
                    "h-9 px-1 rounded-xl text-[11px] sm:text-xs font-extrabold uppercase whitespace-nowrap transition cursor-pointer",
                    disabled
                      ? "bg-slate-800/50 text-slate-600 cursor-not-allowed"
                      : paymentMode === pm
                        ? "bg-[#2563EB] text-white"
                        : "bg-slate-800 text-slate-300"
                  )}
                >
                  {pm === "khata" ? "Due/Pending" : pm}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              disabled={createDelivery.isPending}
              onClick={() => handleCheckout(false)}
              className="h-12 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.99] disabled:opacity-60"
            >
              {createDelivery.isPending && submitIntent === "save" ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <>
                  <CheckCircle2 size={17} />
                  <span>Complete Sale</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={createDelivery.isPending}
              onClick={() => handleCheckout(true)}
              className="h-12 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.99] disabled:opacity-60 whitespace-nowrap"
              title="Save sale and share formatted receipt on WhatsApp"
            >
              {createDelivery.isPending && submitIntent === "whatsapp" ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <>
                  <MessageCircle size={17} />
                  <span>WhatsApp</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* WhatsApp Share Receipt Modal / Bottom Sheet */}
      {shareSheetOpen && completedReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShareSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="b2c-wa-share-title"
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 id="b2c-wa-share-title" className="text-base font-black text-[#0F172A]">
                  Share Sale Receipt
                </h2>
                <p className="text-xs font-semibold text-[#64748B] truncate mt-0.5">
                  {completedReceipt.customerName}
                  {completedReceipt.phone ? ` · ${completedReceipt.phone}` : ""} · {sym}
                  {completedReceipt.total.toLocaleString("en-IN")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareSheetOpen(false)}
                aria-label="Close share sheet"
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-3.5 text-xs text-[#0F172A] whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto font-mono">
                {completedReceipt.message}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyReceipt}
                  className="h-12 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#0F172A] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedReceipt ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
                  <span>{copiedReceipt ? "Copied" : "Copy Message"}</span>
                </button>

                <a
                  href={completedReceipt.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle size={16} />
                  <span>Send on WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
      )}
        </div>
      );
}
