"use client";

import React, { useMemo, useState } from "react";
import { format } from "date-fns";
import { cn } from "@/lib/utils/cn";
import { useToast } from "@/components/ui/Toast";
import {
  useCustomerDetail,
  useCustomerDirectoryMutations,
} from "@/lib/hooks/useCustomerDirectory";
import type {
  CustomerOrderHistoryItem,
  LoyaltyChannel,
} from "@/lib/services/customerLoyaltyEngine";
import {
  X,
  Phone,
  MessageCircle,
  Star,
  Calendar,
  Clock,
  Receipt,
  Plus,
  Minus,
  Loader2,
  Search,
  Award,
  Sparkles,
  ExternalLink,
  Hash,
} from "lucide-react";

function formatDateTime(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "—", time: "" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: String(iso).slice(0, 10), time: "" };
  return {
    date: format(d, "dd MMM yyyy"),
    time: format(d, "hh:mm:ss a"),
  };
}

export interface CustomerModalTarget {
  id?: string;
  name: string;
  phone: string;
  notes?: string;
  tags?: string[];
  points_balance?: number;
  visit_count?: number;
  total_spend?: number;
  avg_bill?: number;
  top_items?: Array<{ name: string; qty: number }>;
}

export function CustomerHistoryAndLoyaltyModal({
  bizId,
  channel,
  target,
  currencySymbol = "₹",
  businessName = "CounterCub",
  onClose,
}: {
  bizId: string;
  channel: LoyaltyChannel;
  target: CustomerModalTarget;
  currencySymbol?: string;
  businessName?: string;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const { data, isLoading } = useCustomerDetail({
    bizId,
    channel,
    customerId: target.id,
    phone: target.phone,
    name: target.name,
    enabled: true,
  });
  const { adjustPoints } = useCustomerDirectoryMutations(bizId, channel);

  const [activeTab, setActiveTab] = useState<"history" | "points">("history");
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "7d" | "30d">("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [nowMs] = useState(() => Date.now());

  // Quick Points Form
  const [showPointsForm, setShowPointsForm] = useState<"add" | "redeem" | null>(null);
  const [ptsAmount, setPtsAmount] = useState("");
  const [ptsNote, setPtsNote] = useState("");

  const history = useMemo(() => data?.history || [], [data?.history]);
  const ledger = useMemo(() => data?.ledger || [], [data?.ledger]);
  const liveBalance =
    data?.customer?.points_balance ?? target.points_balance ?? 0;

  const stats = useMemo(() => {
    const visits = history.length || target.visit_count || 0;
    const spend =
      history.length > 0
        ? Math.round(history.reduce((s, h) => s + (h.total || 0), 0) * 100) / 100
        : target.total_spend || 0;
    const avg = visits > 0 ? Math.round((spend / visits) * 100) / 100 : target.avg_bill || 0;

    const itemCounts = new Map<string, number>();
    for (const ord of history) {
      for (const it of ord.items) {
        itemCounts.set(it.name, (itemCounts.get(it.name) || 0) + it.qty);
      }
    }
    const topItems =
      itemCounts.size > 0
        ? Array.from(itemCounts.entries())
            .map(([name, qty]) => ({ name, qty }))
            .sort((a, b) => b.qty - a.qty)
            .slice(0, 3)
        : target.top_items || [];

    return { visits, spend, avg, topItems };
  }, [history, target]);

  const filteredHistory = useMemo(() => {
    const todayStr = format(new Date(nowMs), "yyyy-MM-dd");
    const q = orderSearch.trim().toLowerCase();

    return history.filter((ord) => {
      if (dateFilter !== "all") {
        const ts = Date.parse(ord.created_at);
        if (dateFilter === "today") {
          const ordDay = !Number.isNaN(ts) ? format(new Date(ts), "yyyy-MM-dd") : "";
          if (ordDay !== todayStr) return false;
        } else if (dateFilter === "7d" && nowMs - ts > 7 * 86400000) {
          return false;
        } else if (dateFilter === "30d" && nowMs - ts > 30 * 86400000) {
          return false;
        }
      }
      if (q) {
        const matchCode = ord.order_code.toLowerCase().includes(q);
        const matchMode = ord.payment_mode.toLowerCase().includes(q);
        const matchItem = ord.items.some((it) => it.name.toLowerCase().includes(q));
        return matchCode || matchMode || matchItem;
      }
      return true;
    });
  }, [history, dateFilter, orderSearch, nowMs]);

  const handlePointsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.floor(Number(ptsAmount) || 0);
    if (qty <= 0) {
      toast({ title: "Enter valid points", variant: "error" });
      return;
    }
    const delta = showPointsForm === "redeem" ? -qty : qty;
    try {
      await adjustPoints.mutateAsync({
        customer_id: data?.customer?.id || target.id,
        phone: target.phone,
        name: target.name,
        points_delta: delta,
        note: ptsNote.trim() || (delta > 0 ? "Bonus points awarded" : "Points redeemed"),
      });
      toast({
        title: delta > 0 ? `+${qty} Points Awarded` : `${qty} Points Redeemed`,
        description: `Updated loyalty balance for ${target.name}.`,
        variant: "success",
      });
      setPtsAmount("");
      setPtsNote("");
      setShowPointsForm(null);
    } catch (err: unknown) {
      toast({
        title: "Points Update Failed",
        description: err instanceof Error ? err.message : "Could not update points",
        variant: "error",
      });
    }
  };

  const shareOrderWhatsApp = (ord: CustomerOrderHistoryItem) => {
    const dt = formatDateTime(ord.created_at);
    const itemsText = ord.items
      .map((it) => `• ${it.qty}x ${it.name} — ${currencySymbol}${it.line_total}`)
      .join("\n");
    const msg = `🧾 *${businessName.toUpperCase()}*
Bill: *#${ord.order_code}*
Date: ${dt.date} ${dt.time}
Customer: ${target.name}
${itemsText ? `\n${itemsText}\n` : ""}
Total Paid: *${currencySymbol}${ord.total}* (${ord.payment_mode})${
      ord.points_earned ? `\n⭐ Points Earned: +${ord.points_earned} pts` : ""
    }
⭐ Current Loyalty Balance: *${liveBalance} pts*`;

    const cleanPhone = (target.phone || "").replace(/[^0-9]/g, "");
    const formatted = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const url = formatted
      ? `https://wa.me/${formatted}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const cleanPhone = (target.phone || "").replace(/[^0-9]/g, "");
  const waHref = cleanPhone
    ? `https://wa.me/${cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone}`
    : "";

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#2563EB] text-white font-black text-base flex items-center justify-center shrink-0 shadow-xs">
              {(target.name || "C")[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-[#0F172A] truncate">
                  {target.name}
                </h2>
                {stats.visits >= 3 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-black inline-flex items-center gap-1">
                    <Sparkles size={10} /> VIP Regular
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-500 font-semibold mt-0.5 flex-wrap">
                {target.phone ? (
                  <span className="inline-flex items-center gap-1 text-slate-700">
                    <Phone size={12} className="text-[#2563EB]" /> {target.phone}
                  </span>
                ) : (
                  <span>No mobile saved</span>
                )}
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline"
                  >
                    <MessageCircle size={12} /> WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer profile"
            className="w-8 h-8 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* 4 KPI Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">
                Total Visits
              </span>
              <span className="text-lg font-black text-[#0F172A] tabular-nums">
                {stats.visits}
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">
                Lifetime Spend
              </span>
              <span className="text-lg font-black text-[#0F172A] tabular-nums">
                {currencySymbol}
                {stats.spend.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">
                Avg Bill
              </span>
              <span className="text-lg font-black text-[#0F172A] tabular-nums">
                {currencySymbol}
                {stats.avg.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200">
              <span className="text-[10px] font-bold text-[#2563EB] uppercase flex items-center gap-1">
                <Star size={10} className="fill-[#2563EB]" /> Loyalty Points
              </span>
              <span className="text-lg font-black text-[#2563EB] tabular-nums">
                {liveBalance} pts
              </span>
            </div>
          </div>

          {/* Quick Loyalty Points Action Strip */}
          <div className="p-3 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs">
              <Award size={16} className="text-[#2563EB] shrink-0" />
              <span className="font-bold text-slate-700">
                Give bonus points or redeem rewards for {target.name}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowPointsForm(showPointsForm === "add" ? null : "add")}
                className="px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={13} /> Give Points
              </button>
              <button
                type="button"
                disabled={liveBalance <= 0}
                onClick={() => setShowPointsForm(showPointsForm === "redeem" ? null : "redeem")}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Minus size={13} /> Redeem
              </button>
            </div>
          </div>

          {showPointsForm && (
            <form
              onSubmit={handlePointsSubmit}
              className="p-3.5 rounded-2xl bg-blue-50/50 border border-blue-200 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs font-extrabold text-[#0F172A]">
                <span>
                  {showPointsForm === "add"
                    ? "Award Bonus Points"
                    : `Redeem Points (Max ${liveBalance} pts)`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPointsForm(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="number"
                  required
                  min={1}
                  max={showPointsForm === "redeem" ? Math.max(1, liveBalance) : 100000}
                  value={ptsAmount}
                  onChange={(e) => setPtsAmount(e.target.value)}
                  placeholder="Points (e.g. 25)"
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-black focus:outline-none focus:border-[#2563EB]"
                />
                <input
                  type="text"
                  value={ptsNote}
                  onChange={(e) => setPtsNote(e.target.value)}
                  placeholder={
                    showPointsForm === "add"
                      ? "Reason (e.g. Birthday, Regular bonus)"
                      : "Reason (e.g. Free Tea redeemed)"
                  }
                  className="sm:col-span-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={adjustPoints.isPending}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {adjustPoints.isPending && <Loader2 size={13} className="animate-spin" />}
                  <span>
                    {showPointsForm === "add" ? "Confirm Award" : "Confirm Redeem"}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Top Ordered Items */}
          {stats.topItems.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Favorites:
              </span>
              {stats.topItems.map((it) => (
                <span
                  key={it.name}
                  className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px]"
                >
                  {it.name} ×{it.qty}
                </span>
              ))}
            </div>
          )}

          {/* Sub-Tabs */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors inline-flex items-center gap-1.5",
                activeTab === "history"
                  ? "bg-[#2563EB] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              )}
            >
              <Receipt size={13} /> Purchase History ({history.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("points")}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors inline-flex items-center gap-1.5",
                activeTab === "points"
                  ? "bg-[#2563EB] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              )}
            >
              <Star size={13} /> Points Ledger ({ledger.length})
            </button>
          </div>

          {isLoading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 size={22} className="animate-spin text-[#2563EB]" />
              <span className="text-xs font-semibold">Loading customer timeline...</span>
            </div>
          ) : activeTab === "history" ? (
            <div className="space-y-3">
              {/* Filter Bar */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search size={13} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search bill # or item..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium focus:bg-white focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "today", label: "Today" },
                      { id: "7d", label: "7d" },
                      { id: "30d", label: "30d" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setDateFilter(f.id)}
                      className={cn(
                        "px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer border",
                        dateFilter === f.id
                          ? "bg-blue-50 text-[#2563EB] border-blue-200"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-200/80">
                  No orders found for this filter.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredHistory.map((ord) => {
                    const dt = formatDateTime(ord.created_at);
                    return (
                      <div
                        key={ord.id}
                        className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2 flex-wrap">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              {ord.token_number && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-black">
                                  Token #{String(ord.token_number).padStart(2, "0")}
                                </span>
                              )}
                              <span className="text-xs font-black text-[#0F172A]">
                                #{ord.order_code}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] border border-blue-200 text-[10px] font-black">
                                {ord.payment_mode}
                              </span>
                              {ord.table_number && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold inline-flex items-center gap-0.5">
                                  <Hash size={10} /> Table {ord.table_number}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5 text-[11px] text-slate-500 font-semibold">
                              <span className="inline-flex items-center gap-1">
                                <Calendar size={11} /> {dt.date}
                              </span>
                              {dt.time && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock size={11} /> {dt.time}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right">
                            <span className="text-sm font-black text-[#0F172A] tabular-nums block">
                              {currencySymbol}
                              {ord.total}
                            </span>
                            <div className="flex items-center justify-end gap-1 mt-0.5">
                              {(ord.points_earned ?? 0) > 0 && (
                                <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                  +{ord.points_earned} pts
                                </span>
                              )}
                              {(ord.points_redeemed ?? 0) > 0 && (
                                <span className="text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                  -{ord.points_redeemed} pts
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Itemized Breakdown */}
                        {ord.items.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
                            {ord.items.map((it, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between text-slate-600"
                              >
                                <span>
                                  <strong className="text-slate-900">{it.qty}×</strong> {it.name}
                                </span>
                                <span className="font-bold text-slate-800 tabular-nums">
                                  {currencySymbol}
                                  {it.line_total}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="pt-2 border-t border-dashed border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                          <div className="flex items-center gap-2 flex-wrap">
                            {ord.tax > 0 && <span>GST: {currencySymbol}{ord.tax}</span>}
                            {ord.discount > 0 && (
                              <span className="text-emerald-700 font-bold">
                                Discount: -{currencySymbol}{ord.discount}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => shareOrderWhatsApp(ord)}
                            className="text-emerald-700 hover:underline font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <MessageCircle size={12} /> Share Bill <ExternalLink size={10} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Points Ledger Tab */
            <div className="space-y-2">
              {ledger.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-200/80">
                  No loyalty points activity yet. Award bonus points above or earn automatically on new bills.
                </div>
              ) : (
                ledger.map((row) => {
                  const dt = formatDateTime(row.created_at);
                  const isPositive = row.points_delta >= 0;
                  return (
                    <div
                      key={row.id}
                      className="p-3 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[10px] font-black uppercase border",
                              isPositive
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-amber-50 text-amber-700 border-amber-200"
                            )}
                          >
                            {row.entry_type}
                          </span>
                          <span className="font-bold text-[#0F172A] truncate">
                            {row.note || "Loyalty activity"}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium">
                          {dt.date} • {dt.time}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={cn(
                            "text-sm font-black tabular-nums block",
                            isPositive ? "text-emerald-600" : "text-amber-700"
                          )}
                        >
                          {isPositive ? `+${row.points_delta}` : row.points_delta} pts
                        </span>
                        <span className="text-[10.5px] text-slate-400 font-semibold">
                          Bal: {row.balance_after} pts
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
