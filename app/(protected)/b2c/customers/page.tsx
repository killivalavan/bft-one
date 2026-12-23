"use client";

import React, { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import {
  useB2CWorkspace,
  useSaveB2CCustomerMutation,
  useDeleteB2CCustomerMutation,
  useRecordB2CPaymentMutation,
} from "@/lib/hooks/useB2CData";
import {
  computeCustomerKhataMap,
  resolveB2CContainerLabel,
  type B2CCustomer,
  type B2CScheduleType,
} from "@/lib/services/b2cEngine";
import { generateB2CKhataReminderWhatsApp } from "@/lib/utils/b2cWhatsapp";
import { toLocalDateIso } from "@/lib/services/b2cAnalytics";
import { cn } from "@/lib/utils/cn";
import {
  Plus,
  Search,
  Phone,
  MessageCircle,
  Wallet,
  RotateCcw,
  PauseCircle,
  PlayCircle,
  Edit3,
  Trash2,
  MapPin,
  FileDown,
  X,
  Loader2,
  Star,
} from "lucide-react";
import {
  CustomerHistoryAndLoyaltyModal,
  type CustomerModalTarget,
} from "@/components/customers/CustomerHistoryAndLoyaltyModal";
import { SmartImportTriggerButton } from "@/components/smart-import/SmartImportTriggerButton";

type FilterTab = "all" | "dues" | "cans" | "daily" | "paused";

export default function B2CCustomersPage() {
  const { business } = useTenant();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";

  const { data: workspace } = useB2CWorkspace(bizId);
  const saveCustomer = useSaveB2CCustomerMutation(bizId);
  const deleteCustomer = useDeleteB2CCustomerMutation(bizId);
  const recordPayment = useRecordB2CPaymentMutation(bizId);

  const customers = workspace?.customers || [];
  const products = (workspace?.products || []).filter((p) => p.is_active !== false);
  const deliveries = workspace?.deliveries || [];

  const khataMap = useMemo(() => computeCustomerKhataMap(deliveries), [deliveries]);
  const containerLabel = resolveB2CContainerLabel(products, workspace?.vendorPreset);

  const filterCounts = useMemo(() => {
    const list = workspace?.customers || [];
    let dues = 0;
    let cans = 0;
    let daily = 0;
    let paused = 0;
    for (const c of list) {
      if ((khataMap[c.id] || 0) > 0) dues++;
      if ((c.b2c_meta.empty_jars_held || 0) > 0) cans++;
      if (c.b2c_meta.schedule_type !== "on_demand") daily++;
      if (c.b2c_meta.is_paused) paused++;
    }
    return { dues, cans, daily, paused };
  }, [workspace?.customers, khataMap]);

  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");

  // Add / Edit Customer Sheet
  const [isFormOpen, setIsFormOpen] = useState(() => searchParams?.get("add") === "1");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [flatNo, setFlatNo] = useState("");
  const [areaZone, setAreaZone] = useState("");
  const [address, setAddress] = useState("");
  const [scheduleType, setScheduleType] = useState<B2CScheduleType>("daily");
  const [defaultProductId, setDefaultProductId] = useState<string>("");
  const [defaultQty, setDefaultQty] = useState<string>("1");
  const [emptyJarsHeld, setEmptyJarsHeld] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);

  // Collect Payment / Advance Top-Up Sheet
  const [paymentTarget, setPaymentTarget] = useState<B2CCustomer | null>(null);
  const [historyTarget, setHistoryTarget] = useState<CustomerModalTarget | null>(null);
  const [payType, setPayType] = useState<"khata_collection" | "wallet_topup">("khata_collection");
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("UPI");

  const openAddSheet = () => {
    setEditingId(null);
    setName("");
    setPhone("");
    setFlatNo("");
    setAreaZone("");
    setAddress("");
    setScheduleType("daily");
    setDefaultProductId(products[0]?.id || "");
    setDefaultQty("1");
    setEmptyJarsHeld("");
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditSheet = (c: B2CCustomer) => {
    const phoneDigits = (c.phone || "").replace(/\D/g, "");
    setEditingId(c.id);
    setName(c.name);
    setPhone(
      phoneDigits.length > 10 && phoneDigits.startsWith("91")
        ? phoneDigits.slice(2, 12)
        : phoneDigits.slice(0, 10)
    );
    setFlatNo(c.b2c_meta.flat_no || "");
    setAreaZone(c.b2c_meta.area_zone || "");
    setAddress(c.address || "");
    setScheduleType(c.b2c_meta.schedule_type);
    setDefaultProductId(c.b2c_meta.default_items[0]?.product_id || products[0]?.id || "");
    setDefaultQty(String(c.b2c_meta.default_items[0]?.qty || 1));
    setEmptyJarsHeld(
      c.b2c_meta.empty_jars_held > 0 ? String(c.b2c_meta.empty_jars_held) : ""
    );
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setFormError("Customer name must be 2 to 80 characters.");
      return;
    }

    const cleanPhone = phone.replace(/\D/g, "");
      if (cleanPhone.length !== 10) {
        setFormError("Enter a valid 10-digit WhatsApp / phone number.");
        return;
      }

      const matchedProd = products.find((p) => p.id === defaultProductId) || products[0];
      const existing = editingId ? customers.find((c) => c.id === editingId) : null;

      try {
        await saveCustomer.mutateAsync({
          id: editingId || undefined,
          name: trimmedName,
          phone: cleanPhone,
          address: address.trim(),
          b2c_meta: {
            flat_no: flatNo.trim().slice(0, 30),
            area_zone: (areaZone.trim() || "General Area").slice(0, 60),
            empty_jars_held: Math.max(0, Number(emptyJarsHeld) || 0),
            security_deposit_paid: existing?.b2c_meta.security_deposit_paid || 0,
            wallet_balance: existing?.b2c_meta.wallet_balance || 0,
            schedule_type: scheduleType,
            default_items: matchedProd
              ? [
                {
                  product_id: matchedProd.id,
                  name: matchedProd.name,
                  qty: Math.max(1, Number(defaultQty) || 1),
                  rate: matchedProd.selling_price,
                },
              ]
              : existing?.b2c_meta.default_items || [],
            is_paused: existing?.b2c_meta.is_paused || false,
            paused_until: existing?.b2c_meta.paused_until || null,
            anchor_date: existing?.b2c_meta.anchor_date || toLocalDateIso(),
          },
        });
        toast({
          title: editingId ? "Customer Updated" : "Customer Added",
          variant: "success",
        });
        setIsFormOpen(false);
      } catch (err: any) {
        setFormError(err?.message || "Could not save customer.");
        toast({ title: "Save failed", description: err?.message, variant: "error" });
      }
    };

    const handleTogglePause = async (c: B2CCustomer) => {
      const nextPaused = !c.b2c_meta.is_paused;
      try {
        await saveCustomer.mutateAsync({
          ...c,
          b2c_meta: { ...c.b2c_meta, is_paused: nextPaused, paused_until: null },
        });
        toast({
          title: nextPaused ? `Paused ${c.name}` : `Resumed ${c.name}`,
          description: nextPaused
            ? "Skipped from Today's Drops until resumed."
            : "Back on Today's Delivery Route.",
          variant: "info",
        });
      } catch (err: any) {
        toast({ title: "Update failed", description: err?.message, variant: "error" });
      }
    };

    const handleRecordPayment = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!paymentTarget) return;
      const amt = Number(payAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        toast({ title: "Enter a valid amount", variant: "error" });
        return;
      }

      try {
        await recordPayment.mutateAsync({
          client_id: paymentTarget.id,
          client_name: paymentTarget.name,
          amount: amt,
          payment_method: payMethod,
          type: payType,
        });
        toast({
          title: payType === "wallet_topup" ? "Advance Added" : "Payment Collected",
          description: `${sym}${amt} recorded for ${paymentTarget.name}.`,
          variant: "success",
        });
        setPaymentTarget(null);
        setPayAmount("");
      } catch (err: any) {
        toast({ title: "Payment failed", description: err?.message, variant: "error" });
      }
    };

    const handleDownloadPassbook = async (c: B2CCustomer) => {
      try {
        const { generateCombinedLedgerPdf } = await import("@/lib/utils/combinedLedgerPdf");
        const custDeliveries = deliveries.filter((d) => d.client_id === c.id);
        const totalBilled = custDeliveries.reduce((s, d) => s + d.total_amount, 0);
        const pendingDue = khataMap[c.id] || 0;
        const transactions = custDeliveries.flatMap((d) =>
          (d.items.length > 0
            ? d.items
            : [{ name: "Daily Delivery", qty: 1, rate: d.total_amount, amount: d.total_amount }]
          ).map((it) => ({
            date: d.date,
            slipNumber: d.slip_number,
            isReturn: false,
            productName: it.name,
            qty: it.qty,
            rate: it.rate,
            amount: it.amount,
          }))
        );
        const totalDeliveredQty = transactions.reduce((s, t) => s + t.qty, 0);

        await generateCombinedLedgerPdf({
          businessName: business?.name || "CounterCub Delivery",
          businessAddress: business?.address || "",
          businessPhone: business?.phone || "",
          upiId: business?.upi_id || "",
          mode: "client",
          entityName: `${c.name}${c.b2c_meta.flat_no ? ` (${c.b2c_meta.flat_no})` : ""}`,
          phone: c.phone || "",
          address: `${c.b2c_meta.area_zone || ""} ${c.address || ""}`.trim(),
          periodLabel: "All Records",
          exportDate: new Date().toISOString().slice(0, 10),
          totalDeliveredSlips: custDeliveries.length,
          totalDeliveredQty,
          totalDeliveryValue: totalBilled,
          totalReturnedSlips: 0,
          totalReturnedQty: 0,
          totalReturnValue: 0,
          netPeriodValue: totalBilled,
          outstandingBalance: pendingDue,
          transactions,
        });
      } catch (err: any) {
        toast({ title: "PDF export failed", description: err?.message, variant: "error" });
      }
    };

    const filteredCustomers = useMemo(() => {
      const q = search.trim().toLowerCase();
      return customers
        .filter((c) => {
          if (filterTab === "dues" && (khataMap[c.id] || 0) <= 0) return false;
          if (filterTab === "cans" && (c.b2c_meta.empty_jars_held || 0) <= 0) return false;
          if (filterTab === "daily" && c.b2c_meta.schedule_type === "on_demand") return false;
          if (filterTab === "paused" && !c.b2c_meta.is_paused) return false;
          if (q) {
            return (
              c.name.toLowerCase().includes(q) ||
              c.phone.includes(q) ||
              (c.b2c_meta.flat_no || "").toLowerCase().includes(q) ||
              (c.b2c_meta.area_zone || "").toLowerCase().includes(q)
            );
          }
          return true;
        })
        .sort((a, b) => (khataMap[b.id] || 0) - (khataMap[a.id] || 0));
    }, [customers, filterTab, search, khataMap]);

    return (
      <div className="space-y-4 pb-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h1 className="text-lg font-black text-[#0F172A] tracking-tight leading-tight">
              Customers &amp; Dues
            </h1>
            <p className="text-xs text-[#64748B] mt-0.5">
              Manage households, pending dues &amp; empty {containerLabel.toLowerCase()}s.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <SmartImportTriggerButton
              segment="customers"
              channel="b2c"
              label="Import"
              variant="compact"
              className="h-10 px-3"
            />
            <button
              type="button"
              onClick={openAddSheet}
              className="h-10 px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer shrink-0"
            >
              <Plus size={15} aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* Search + Filter Pills */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="b2c-cust-search"
              name="customerSearch"
              type="text"
              aria-label="Search customers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, flat, area, or phone..."
              className="w-full h-11 pl-10 pr-9 rounded-xl border border-[#E2E8F0] bg-white text-base sm:text-sm font-medium text-[#0F172A] placeholder:text-[13px] placeholder:font-normal placeholder:text-slate-400 shadow-2xs focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="-mx-3 px-3 sm:mx-0 sm:px-0 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {[
              { id: "all", label: `All (${customers.length})` },
              {
                id: "dues",
                label: `Pending Dues${filterCounts.dues > 0 ? ` (${filterCounts.dues})` : ""}`,
              },
              {
                id: "cans",
                label: `Holding ${containerLabel}s${filterCounts.cans > 0 ? ` (${filterCounts.cans})` : ""}`,
              },
              {
                id: "daily",
                label: `Regular Plan${filterCounts.daily > 0 ? ` (${filterCounts.daily})` : ""}`,
              },
              {
                id: "paused",
                label: `Paused${filterCounts.paused > 0 ? ` (${filterCounts.paused})` : ""}`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id as FilterTab)}
                className={cn(
                  "h-9 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap border transition cursor-pointer shrink-0",
                  filterTab === tab.id
                    ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                    : "bg-white text-[#64748B] border-[#E2E8F0] hover:border-slate-300 hover:text-[#0F172A]"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Customer Cards */}
        {filteredCustomers.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#E2E8F0] p-8 text-center space-y-2">
            <p className="text-sm font-black text-[#0F172A]">No customers found</p>
            <p className="text-xs text-[#64748B]">
              Tap &ldquo;+ Add&rdquo; to register your first household.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {filteredCustomers.map((c) => {
              const due = khataMap[c.id] || 0;
              const wallet = c.b2c_meta.wallet_balance || 0;
              const jars = c.b2c_meta.empty_jars_held || 0;
              const wa = generateB2CKhataReminderWhatsApp({
                customer: c,
                pendingKhata: due,
                business,
                containerLabel,
              });

              return (
                <div
                  key={c.id}
                  className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-2xs space-y-3 transition-colors"
                >
                  {/* Band 1: Clean Identity Header */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {c.b2c_meta.flat_no && (
                          <span className="px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] text-[11px] font-extrabold leading-tight shrink-0">
                            {c.b2c_meta.flat_no}
                          </span>
                        )}
                        <h3 className="text-[15px] font-extrabold text-[#0F172A] truncate">
                          {c.name}
                        </h3>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-[#64748B] min-w-0">
                        <MapPin size={12} className="text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">{c.b2c_meta.area_zone || "General Area"}</span>
                        {c.phone && (
                          <>
                            <span className="text-slate-300 shrink-0">·</span>
                            <span className="text-[11px] font-medium text-slate-500 shrink-0 tabular-nums">
                              {c.phone}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {c.b2c_meta.is_paused ? (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-extrabold uppercase tracking-wide">
                          Paused
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[#64748B] text-[10px] font-bold uppercase tracking-wide">
                          {c.b2c_meta.schedule_type.replace("_", " ")}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Band 2: Unified Single Divided Ledger Strip */}
                  <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] grid grid-cols-3 divide-x divide-[#E2E8F0] py-2.5">
                    <div className="px-3 min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] truncate">
                        Pending Due
                      </div>
                      <div
                        className={cn(
                          "text-sm font-black tabular-nums mt-0.5 truncate",
                          due > 0 ? "text-rose-600" : "text-[#0F172A]"
                        )}
                      >
                        {sym}
                        {Math.round(due).toLocaleString("en-IN")}
                      </div>
                    </div>

                    <div className="px-3 min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] truncate">
                        Advance
                      </div>
                      <div
                        className={cn(
                          "text-sm font-black tabular-nums mt-0.5 truncate",
                          wallet > 0 ? "text-emerald-600" : "text-[#0F172A]"
                        )}
                      >
                        {sym}
                        {Math.round(wallet).toLocaleString("en-IN")}
                      </div>
                    </div>

                    <div className="px-3 min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] truncate">
                        Empty {containerLabel}s
                      </div>
                      <div
                        className={cn(
                          "text-sm font-black tabular-nums mt-0.5 inline-flex items-center gap-1",
                          jars > 0 ? "text-[#2563EB]" : "text-[#0F172A]"
                        )}
                      >
                        <RotateCcw size={12} className="shrink-0" aria-hidden="true" />
                        <span>{jars}</span>
                      </div>
                    </div>
                  </div>

                  {/* Band 3: Primary Action Row + Quiet Utility Footer */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentTarget(c);
                        setPayType(due > 0 ? "khata_collection" : "wallet_topup");
                        setPayAmount(due > 0 ? String(Math.round(due)) : "500");
                      }}
                      className="flex-1 min-w-0 h-10 px-2.5 sm:px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-2xs transition cursor-pointer"
                    >
                      <Wallet size={14} className="shrink-0" aria-hidden="true" />
                      <span>{due > 0 ? "Collect" : "Add Advance"}</span>
                    </button>

                    {c.phone ? (
                      <a
                        href={`tel:${c.phone}`}
                        className="h-10 px-2.5 sm:px-3 rounded-xl border bg-white border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 active:scale-[0.99] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
                      >
                        <Phone size={14} className="shrink-0" aria-hidden="true" />
                        <span>Call</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="h-10 px-2.5 sm:px-3 rounded-xl border bg-slate-50 border-slate-200/70 text-slate-400 cursor-not-allowed text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Phone size={14} className="shrink-0" aria-hidden="true" />
                        <span>No Ph</span>
                      </button>
                    )}

                    <a
                      href={wa.waUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="h-10 px-2.5 sm:px-3 rounded-xl bg-[#EFF6FF] hover:bg-blue-100/80 active:scale-[0.99] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
                    >
                      <MessageCircle size={14} className="shrink-0" aria-hidden="true" />
                      <span>Remind</span>
                    </a>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setHistoryTarget({
                            id: c.id,
                            name: c.name,
                            phone: c.phone || "",
                          })
                        }
                        className="h-8 px-2.5 rounded-lg text-[11px] font-bold text-[#2563EB] hover:bg-blue-50 inline-flex items-center gap-1 whitespace-nowrap transition cursor-pointer"
                      >
                        <Star size={12} className="fill-[#2563EB] shrink-0" aria-hidden="true" />
                        <span>History &amp; Pts</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadPassbook(c)}
                        className="h-8 px-2.5 rounded-lg text-[11px] font-bold text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 active:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                      >
                        <FileDown size={13} className="text-[#2563EB] shrink-0" aria-hidden="true" />
                        <span>PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTogglePause(c)}
                        className={cn(
                          "h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer",
                          c.b2c_meta.is_paused
                            ? "text-[#1D4ED8] bg-[#EFF6FF] hover:bg-blue-100"
                            : "text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100"
                        )}
                      >
                        {c.b2c_meta.is_paused ? (
                          <PlayCircle size={13} className="shrink-0" aria-hidden="true" />
                        ) : (
                          <PauseCircle size={13} className="shrink-0" aria-hidden="true" />
                        )}
                        <span>{c.b2c_meta.is_paused ? "Resume" : "Pause"}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditSheet(c)}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-[#0F172A] hover:bg-slate-100 active:bg-slate-100 flex items-center justify-center transition cursor-pointer"
                        aria-label={`Edit ${c.name}`}
                      >
                        <Edit3 size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Delete ${c.name}?`)) {
                            deleteCustomer.mutate(c.id);
                          }
                        }}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 active:bg-rose-50 flex items-center justify-center transition cursor-pointer"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Add / Edit Customer Bottom Sheet */}
        {isFormOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <form
              onSubmit={handleSaveCustomer}
              className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto space-y-3.5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-black text-[#0F172A]">
                  {editingId ? "Edit Customer" : "Add Household Customer"}
                </h2>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  aria-label="Close customer modal"
                  className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="b2c-cust-name" className="text-xs font-bold text-slate-700 block mb-1">
                    Customer Name *
                  </label>
                  <input
                    id="b2c-cust-name"
                    name="customerName"
                    required
                    minLength={2}
                    maxLength={80}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g., Priya Sharma"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="b2c-cust-phone" className="text-xs font-bold text-slate-700 block mb-1">
                      WhatsApp / Phone *
                    </label>
                    <input
                      id="b2c-cust-phone"
                      name="customerPhone"
                      type="tel"
                      inputMode="numeric"
                      required
                      maxLength={10}
                      pattern="[0-9]{10}"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value.replace(/\D/g, "").slice(0, 10));
                        if (formError) setFormError(null);
                      }}
                      placeholder="10-digit number"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label htmlFor="b2c-cust-flat" className="text-xs font-bold text-slate-700 block mb-1">
                      Flat / Door No.
                    </label>
                    <input
                      id="b2c-cust-flat"
                      name="flatNo"
                      maxLength={30}
                      value={flatNo}
                      onChange={(e) => setFlatNo(e.target.value)}
                      placeholder="e.g., B-402"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="b2c-cust-area" className="text-xs font-bold text-slate-700 block mb-1">
                    Apartment / Street / Area Zone
                  </label>
                  <input
                    id="b2c-cust-area"
                    name="areaZone"
                    maxLength={60}
                    value={areaZone}
                    onChange={(e) => setAreaZone(e.target.value)}
                    placeholder="e.g., Prestige Tower B / MG Road"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="b2c-cust-schedule" className="text-xs font-bold text-slate-700 block mb-1">
                      Delivery Plan
                    </label>
                    <select
                      id="b2c-cust-schedule"
                      name="scheduleType"
                      value={scheduleType}
                      onChange={(e) => setScheduleType(e.target.value as B2CScheduleType)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-xs font-bold bg-white focus:outline-none focus:border-[#2563EB]"
                    >
                      <option value="daily">Daily</option>
                      <option value="weekdays">Mon–Fri (Weekdays)</option>
                      <option value="alternate">Alternate Days</option>
                      <option value="on_demand">On-Demand Only</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="b2c-cust-jars" className="text-xs font-bold text-slate-700 block mb-1">
                      Empty {containerLabel}s Held
                    </label>
                    <input
                      id="b2c-cust-jars"
                      name="emptyJarsHeld"
                      type="text"
                      inputMode="numeric"
                      maxLength={3}
                      placeholder="0"
                      value={emptyJarsHeld}
                      onChange={(e) =>
                        setEmptyJarsHeld(e.target.value.replace(/\D/g, "").slice(0, 3))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-bold focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                {products.length > 0 && scheduleType !== "on_demand" && (
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label htmlFor="b2c-cust-item" className="text-xs font-bold text-slate-700 block mb-1">
                        Regular Item
                      </label>
                      <select
                        id="b2c-cust-item"
                        name="defaultProduct"
                        value={defaultProductId}
                        onChange={(e) => setDefaultProductId(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-xs font-bold bg-white focus:outline-none focus:border-[#2563EB]"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({sym}
                            {p.selling_price})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="b2c-cust-qty" className="text-xs font-bold text-slate-700 block mb-1">
                        Qty/Drop
                      </label>
                      <input
                        id="b2c-cust-qty"
                        name="defaultQty"
                        type="text"
                        inputMode="numeric"
                        maxLength={3}
                        placeholder="1"
                        value={defaultQty}
                        onChange={(e) =>
                          setDefaultQty(e.target.value.replace(/\D/g, "").slice(0, 3))
                        }
                        className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-bold focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {formError && (
                <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={saveCustomer.isPending}
                className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {saveCustomer.isPending ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <span>{editingId ? "Save Changes" : "Save Customer"}</span>
                )}
              </button>
            </form>
          </div>
        )}

        {/* Collect Payment / Advance Top-Up Sheet */}
        {paymentTarget && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <form
              onSubmit={handleRecordPayment}
              className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-black text-[#0F172A]">{paymentTarget.name}</h2>
                  <p className="text-xs text-[#64748B]">
                    Pending Due: {sym}
                    {Math.round(khataMap[paymentTarget.id] || 0)} · Advance: {sym}
                    {Math.round(paymentTarget.b2c_meta.wallet_balance)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPaymentTarget(null)}
                  aria-label="Close payment modal"
                  className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setPayType("khata_collection")}
                  className={cn(
                    "h-10 rounded-lg text-xs font-extrabold cursor-pointer",
                    payType === "khata_collection"
                      ? "bg-white text-[#0F172A] shadow-2xs"
                      : "text-slate-500"
                  )}
                >
                  Clear Pending Due
                </button>
                <button
                  type="button"
                  onClick={() => setPayType("wallet_topup")}
                  className={cn(
                    "h-10 rounded-lg text-xs font-extrabold cursor-pointer",
                    payType === "wallet_topup"
                      ? "bg-white text-[#2563EB] shadow-2xs"
                      : "text-slate-500"
                  )}
                >
                  Add Advance Wallet
                </button>
              </div>

              <div>
                <label htmlFor="b2c-pay-amount" className="text-xs font-bold text-slate-700 block mb-1">
                  Amount ({sym})
                </label>
                <input
                  id="b2c-pay-amount"
                  name="paymentAmount"
                  type="number"
                  min={1}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl border border-slate-200 text-lg font-black focus:outline-none focus:border-[#2563EB]"
                />
                <div className="flex gap-1.5 mt-2">
                  {[200, 500, 1000].map((quick) => (
                    <button
                      key={quick}
                      type="button"
                      onClick={() => setPayAmount(String(quick))}
                      className="h-8 px-3 rounded-lg bg-slate-100 text-xs font-extrabold text-slate-700 cursor-pointer"
                    >
                      +{sym}
                      {quick}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {["UPI", "Cash"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPayMethod(m)}
                    className={cn(
                      "h-11 rounded-xl border text-xs font-extrabold transition cursor-pointer",
                      payMethod === m
                        ? "bg-[#2563EB] text-white border-[#2563EB]"
                        : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={recordPayment.isPending}
                className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {recordPayment.isPending ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <span>
                    Save {sym}
                    {payAmount || "0"} ({payMethod})
                  </span>
                )}
              </button>
            </form>
          </div>
        )}

        {historyTarget && (
          <CustomerHistoryAndLoyaltyModal
            bizId={bizId}
            channel="b2c"
            target={historyTarget}
            currencySymbol={sym}
            businessName={business?.name || "CounterCub Delivery"}
            onClose={() => setHistoryTarget(null)}
          />
        )}
      </div>
    );
  }
