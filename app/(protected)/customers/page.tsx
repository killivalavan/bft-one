"use client";

import React, { useMemo, useState } from "react";
import { format } from "date-fns";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import { sanitizeCsvCell } from "@/lib/utils/csv";
import { cn } from "@/lib/utils/cn";
import {
  useCustomerDirectory,
  useCustomerDirectoryMutations,
} from "@/lib/hooks/useCustomerDirectory";
import {
  DEFAULT_LOYALTY_CONFIG,
  sanitizeMobileInput,
  validateIndianMobile,
  type EnrichedCustomerSummary,
  type LoyaltyConfig,
} from "@/lib/services/customerLoyaltyEngine";
import {
  CustomerHistoryAndLoyaltyModal,
  type CustomerModalTarget,
} from "@/components/customers/CustomerHistoryAndLoyaltyModal";
import { SmartImportTriggerButton } from "@/components/smart-import/SmartImportTriggerButton";
import {
  Users,
  Plus,
  Search,
  Star,
  Phone,
  MessageCircle,
  Eye,
  Edit3,
  Download,
  Settings2,
  Sparkles,
  Calendar,
  Clock,
  X,
  Loader2,
  TrendingUp,
  Award,
} from "lucide-react";

type FilterMode = "all" | "vip" | "points" | "walkin" | "recent" | "inactive";
type SortMode = "recent" | "spend" | "visits" | "points";

function formatShortDateTime(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "Never", time: "" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: "—", time: "" };
  return {
    date: format(d, "dd MMM yyyy"),
    time: format(d, "hh:mm a"),
  };
}

export default function PosCustomersDirectoryPage() {
  const { business } = useTenant();
  const { toast } = useToast();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";

  const { data, isLoading } = useCustomerDirectory(bizId, "pos");
  const { upsertCustomer, saveLoyaltySettings } = useCustomerDirectoryMutations(
    bizId,
    "pos"
  );

  const customers = useMemo(() => data?.customers || [], [data?.customers]);
  const loyaltyConfig = data?.loyaltyConfig || DEFAULT_LOYALTY_CONFIG;

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [nowMs] = useState(() => Date.now());

  // Modals
  const [selectedHistoryTarget, setSelectedHistoryTarget] =
    useState<CustomerModalTarget | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<EnrichedCustomerSummary | null>(
    null
  );
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formNotes, setFormNotes] = useState("");

  // Loyalty Rules Modal
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState<LoyaltyConfig>(DEFAULT_LOYALTY_CONFIG);

  const kpis = useMemo(() => {
    const total = customers.length;
    const vipCount = customers.filter((c) => c.visit_count >= 3).length;
    const walkinCount = customers.filter((c) => Boolean(c.is_derived_only && !c.phone)).length;
    const totalPoints = customers.reduce((s, c) => s + (c.points_balance || 0), 0);
    const topCustomer =
      customers.length > 0
        ? [...customers].sort((a, b) => b.total_spend - a.total_spend)[0]
        : null;
    return { total, vipCount, walkinCount, totalPoints, topCustomer };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (filterMode === "vip" && c.visit_count < 3) return false;
      if (filterMode === "points" && (c.points_balance || 0) <= 0) return false;
      if (filterMode === "walkin" && !(c.is_derived_only && !c.phone)) return false;
      if (filterMode === "recent") {
        const ts = c.last_visit_at ? Date.parse(c.last_visit_at) : 0;
        if (!ts || nowMs - ts > 7 * 86400000) return false;
      }
      if (filterMode === "inactive") {
        const ts = c.last_visit_at ? Date.parse(c.last_visit_at) : 0;
        if (!ts || nowMs - ts <= 30 * 86400000) return false;
      }
      if (q) {
        return (
          c.name.toLowerCase().includes(q) ||
          (c.phone || "").toLowerCase().includes(q) ||
          (c.notes || "").toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === "spend") return b.total_spend - a.total_spend;
      if (sortMode === "visits") return b.visit_count - a.visit_count;
      if (sortMode === "points") return (b.points_balance || 0) - (a.points_balance || 0);
      return (b.last_visit_at || b.updated_at || "").localeCompare(
        a.last_visit_at || a.updated_at || ""
      );
    });
  }, [customers, search, filterMode, sortMode, nowMs]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormName("");
    setFormPhone("");
    setFormEmail("");
    setFormNotes("");
    setIsFormOpen(true);
  };

  const openEditModal = (c: EnrichedCustomerSummary) => {
    setEditingCustomer(c);
    setFormName(c.name);
    setFormPhone(c.phone);
    setFormEmail(c.email || "");
    setFormNotes(c.notes || "");
    setIsFormOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const phoneCheck = validateIndianMobile(formPhone, { required: true });
    if (!phoneCheck.valid) {
      toast({
        title: "Invalid Mobile Number",
        description: phoneCheck.error || "Enter a valid 10-digit mobile number.",
        variant: "error",
      });
      return;
    }
    try {
      await upsertCustomer.mutateAsync({
        id:
          editingCustomer && !editingCustomer.id.startsWith("derived:")
            ? editingCustomer.id
            : undefined,
        name: formName.trim(),
        phone: phoneCheck.normalized,
        email: formEmail.trim(),
        notes: formNotes.trim(),
        backfill_name:
          editingCustomer?.is_derived_only && !editingCustomer.phone
            ? editingCustomer.name
            : undefined,
      });
      toast({
        title: editingCustomer ? "Customer Updated" : "Customer Added",
        variant: "success",
      });
      setIsFormOpen(false);
    } catch (err: unknown) {
      toast({
        title: "Save Failed",
        description: err instanceof Error ? err.message : "Could not save customer",
        variant: "error",
      });
    }
  };

  const openSettingsModal = () => {
    setCfgDraft({ ...loyaltyConfig });
    setIsSettingsOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveLoyaltySettings.mutateAsync(cfgDraft);
      toast({
        title: "Loyalty Rules Saved",
        description: cfgDraft.enabled
          ? `Earn 1 pt per ${sym}${cfgDraft.rupees_per_point}, Redeem 1 pt = ${sym}${cfgDraft.rupee_value_per_point}`
          : "Loyalty program paused.",
        variant: "success",
      });
      setIsSettingsOpen(false);
    } catch (err: unknown) {
      toast({
        title: "Save Failed",
        description: err instanceof Error ? err.message : "Could not update rules",
        variant: "error",
      });
    }
  };

  const handleExportCsv = () => {
    const header = [
      "Customer Name",
      "Mobile",
      "Visits",
      `Lifetime Spend (${sym})`,
      `Avg Bill (${sym})`,
      "Loyalty Points",
      "Last Visit Date & Time",
      "Top Items",
      "Notes",
    ];
    const rows = filteredCustomers.map((c) => {
      const dt = formatShortDateTime(c.last_visit_at);
      return [
        c.name,
        c.phone,
        c.visit_count,
        c.total_spend,
        c.avg_bill,
        c.points_balance,
        dt.time ? `${dt.date} ${dt.time}` : dt.date,
        c.top_items.map((it) => `${it.name} (${it.qty})`).join("; "),
        c.notes,
      ]
        .map((v) => sanitizeCsvCell(v))
        .join(",");
    });
    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `customers-loyalty-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-5 pb-10">
      {/* Sticky Header */}
      <div className="sticky top-14 md:top-0 z-20 w-full bg-[#F8FAFC] pt-1.5 sm:pt-2 md:pt-3 pb-2.5">
        <div className="w-full px-3.5 sm:px-5 py-3 sm:py-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-white rounded-3xl border border-[#E2E8F0] shadow-xs">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-200 flex items-center justify-center shrink-0">
              <Users size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-xl font-extrabold text-[#0F172A] tracking-tight">
                  Customers &amp; Loyalty
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                  {customers.length} Customers
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#64748B] hidden sm:block mt-0.5">
                {loyaltyConfig.enabled
                  ? `Auto-earn 1 pt / ${sym}${loyaltyConfig.rupees_per_point} • Redeem 1 pt = ${sym}${loyaltyConfig.rupee_value_per_point}`
                  : "Track customer visits, itemized purchase history & loyalty points"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={openSettingsModal}
              className="h-9 sm:h-10 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Settings2 size={14} className="text-[#2563EB]" />
              <span>Loyalty Rules</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredCustomers.length === 0}
              className="h-9 sm:h-10 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
            >
              <Download size={14} />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            <SmartImportTriggerButton
              segment="customers"
              channel="pos"
              label="Import"
              className="h-9 sm:h-10"
            />
            <button
              type="button"
              onClick={openAddModal}
              className="h-9 sm:h-10 px-3.5 sm:px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95"
            >
              <Plus size={15} />
              <span>Add Customer</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between gap-2">
          <div>
            <p className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">
              Total Customers
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-[#0F172A] mt-0.5 tabular-nums">
              {kpis.total}
            </h3>
            <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
              Auto-captured from POS
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
            <Users size={18} />
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between gap-2">
          <div>
            <p className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">
              Repeat / VIP (3+)
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-emerald-600 mt-0.5 tabular-nums">
              {kpis.vipCount}
            </h3>
            <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
              {kpis.total > 0 ? Math.round((kpis.vipCount / kpis.total) * 100) : 0}% repeat rate
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <TrendingUp size={18} />
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between gap-2">
          <div>
            <p className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">
              Active Points
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-[#2563EB] mt-0.5 tabular-nums">
              {kpis.totalPoints.toLocaleString("en-IN")} pts
            </h3>
            <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
              Worth {sym}
              {(kpis.totalPoints * loyaltyConfig.rupee_value_per_point).toLocaleString("en-IN")}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
            <Star size={18} />
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">
              Top Customer
            </p>
            <h3
              className="text-sm sm:text-base font-black text-[#0F172A] mt-0.5 truncate"
              title={kpis.topCustomer?.name}
            >
              {kpis.topCustomer?.name || "None yet"}
            </h3>
            <p className="text-[11px] text-emerald-600 font-bold mt-0.5 tabular-nums">
              {sym}
              {(kpis.topCustomer?.total_spend || 0).toLocaleString("en-IN")} •{" "}
              {kpis.topCustomer?.visit_count || 0} visits
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Award size={18} />
          </div>
        </div>
      </div>

      {/* Search, Filter & Sort Controls */}
      <div className="bg-white rounded-3xl border border-[#E2E8F0] p-3.5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, mobile number, or notes..."
              className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB] font-medium"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-500">Sort:</span>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-50 border border-slate-200 focus:outline-none focus:border-[#2563EB]"
            >
              <option value="recent">Most Recent Visit</option>
              <option value="spend">Highest Spend</option>
              <option value="visits">Most Visits</option>
              <option value="points">Highest Points</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: "all", label: `All (${customers.length})` },
              { id: "vip", label: `VIP / Repeat (${kpis.vipCount})` },
              { id: "points", label: "Has Points" },
              { id: "walkin", label: `Walk-ins (${kpis.walkinCount})` },
              { id: "recent", label: "Last 7 Days" },
              { id: "inactive", label: "Inactive 30d+" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors",
                filterMode === tab.id
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Vertical Cards (< md) */}
      <div className="md:hidden space-y-3">
        {isLoading ? (
          <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center text-xs text-slate-500">
            Loading customer directory...
          </div>
        ) : filteredCustomers.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center space-y-2">
            <p className="font-extrabold text-sm text-[#0F172A]">No customers found</p>
            <p className="text-xs text-slate-500">
              Add a customer here or enter a mobile number during POS Billing.
            </p>
          </div>
        ) : (
          filteredCustomers.map((c) => {
            const dt = formatShortDateTime(c.last_visit_at);
            return (
              <div
                key={c.id}
                className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-200 font-black text-sm flex items-center justify-center shrink-0">
                      {c.name[0]?.toUpperCase() || "C"}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-extrabold text-sm text-[#0F172A] truncate">
                          {c.name}
                        </h4>
                        {c.visit_count >= 3 && (
                          <Sparkles size={12} className="text-amber-500 shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 font-semibold flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Phone size={10} /> {c.phone || "No mobile"}
                        </span>
                        {c.is_derived_only && !c.phone && (
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold cursor-pointer"
                          >
                            + Add Phone
                          </button>
                        )}
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-200 text-[11px] font-black inline-flex items-center gap-1 shrink-0">
                    <Star size={11} className="fill-[#2563EB]" /> {c.points_balance} pts
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-center">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Visits
                    </span>
                    <span className="text-xs font-black text-[#0F172A]">{c.visit_count}</span>
                  </div>
                  <div className="border-l border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Spend
                    </span>
                    <span className="text-xs font-black text-[#0F172A]">
                      {sym}
                      {c.total_spend}
                    </span>
                  </div>
                  <div className="border-l border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Last Visit
                    </span>
                    <span className="text-[10.5px] font-bold text-slate-700 block">
                      {dt.date}
                    </span>
                    {dt.time && (
                      <span className="text-[9.5px] text-slate-400 block">{dt.time}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedHistoryTarget(c)}
                    className="flex-1 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye size={13} /> History &amp; Points
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(c)}
                    className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                    aria-label={`Edit ${c.name}`}
                  >
                    <Edit3 size={13} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="hidden md:block bg-white rounded-3xl border border-[#E2E8F0] shadow-xs overflow-hidden">
        <div className="table-scroll-container">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] font-extrabold text-[#64748B] uppercase tracking-wider">
                <th className="py-3 px-4 min-w-[180px]">Customer</th>
                <th className="py-3 px-3 text-center whitespace-nowrap">Visits</th>
                <th className="py-3 px-3 whitespace-nowrap">Lifetime Spend</th>
                <th className="py-3 px-3 whitespace-nowrap">Avg Bill</th>
                <th className="py-3 px-3 whitespace-nowrap">Loyalty Points</th>
                <th className="py-3 px-3 whitespace-nowrap">Last Visit (Date &amp; Time)</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-xs font-semibold text-[#0F172A]">
              {filteredCustomers.map((c) => {
                const dt = formatShortDateTime(c.last_visit_at);
                const cleanPhone = (c.phone || "").replace(/[^0-9]/g, "");
                const waUrl = cleanPhone
                  ? `https://wa.me/${cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone}`
                  : "";
                return (
                  <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#2563EB] border border-blue-200 font-black text-xs flex items-center justify-center shrink-0">
                          {c.name[0]?.toUpperCase() || "C"}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-extrabold text-sm text-[#0F172A] truncate max-w-[180px]">
                              {c.name}
                            </p>
                            {c.visit_count >= 3 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[9.5px] font-black">
                                VIP
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-[11px] text-slate-500 font-medium">
                              {c.phone || "Walk-in · No Phone"}
                            </p>
                            {c.is_derived_only && !c.phone && (
                              <button
                                type="button"
                                onClick={() => openEditModal(c)}
                                className="px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold cursor-pointer"
                              >
                                + Add Phone
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-center font-black tabular-nums">
                      {c.visit_count}
                    </td>
                    <td className="py-3.5 px-3 font-black text-[#0F172A] tabular-nums whitespace-nowrap">
                      {sym}
                      {c.total_spend.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                      {sym}
                      {c.avg_bill.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedHistoryTarget(c)}
                        className="px-2.5 py-1 rounded-full bg-blue-50 hover:bg-blue-100 text-[#2563EB] border border-blue-200 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Star size={11} className="fill-[#2563EB]" />
                        <span>{c.points_balance} pts</span>
                      </button>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="text-xs font-bold text-slate-700 flex items-center gap-1">
                        <Calendar size={11} className="text-slate-400" />
                        <span>{dt.date}</span>
                      </div>
                      {dt.time && (
                        <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <Clock size={10} />
                          <span>{dt.time}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedHistoryTarget(c)}
                          className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-[#2563EB] text-[#2563EB] hover:text-white border border-blue-200 text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Eye size={13} /> History
                        </button>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="WhatsApp Customer"
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50"
                          >
                            <MessageCircle size={14} />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          title="Edit Customer"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 cursor-pointer"
                        >
                          <Edit3 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!isLoading && filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    <p className="font-bold text-sm text-[#0F172A]">No customers yet.</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Customers appear automatically when you add a mobile number on POS Billing, or click &ldquo;Add Customer&rdquo;.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Customer Modal */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsFormOpen(false)}
        >
          <form
            onSubmit={handleSaveCustomer}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl border border-slate-200"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#0F172A]">
                {editingCustomer ? "Edit Customer" : "Add Customer"}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Killivalavan"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Mobile / WhatsApp Number *
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={formPhone}
                  onChange={(e) => setFormPhone(sanitizeMobileInput(e.target.value))}
                  placeholder="10-digit mobile number (e.g. 9876543210)"
                  className={cn(
                    "w-full px-3.5 py-2.5 rounded-xl border text-sm font-semibold focus:outline-none focus:ring-2",
                    formPhone.trim() && !validateIndianMobile(formPhone, { required: true }).valid
                      ? "border-rose-400 focus:ring-rose-500/30 text-rose-700"
                      : "border-slate-200 focus:ring-[#2563EB]"
                  )}
                />
                {formPhone.trim() &&
                  !validateIndianMobile(formPhone, { required: true }).valid && (
                    <p className="text-[11px] font-semibold text-rose-600 mt-1">
                      {validateIndianMobile(formPhone, { required: true }).error}
                    </p>
                  )}
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Notes / Preferences (Optional)
                </label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="e.g. Less sugar chai, regular evening visitor"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={upsertCustomer.isPending}
                className="flex-1 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {upsertCustomer.isPending && <Loader2 size={14} className="animate-spin" />}
                <span>Save Customer</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Loyalty Rules Settings Modal */}
      {isSettingsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsSettingsOpen(false)}
        >
          <form
            onSubmit={handleSaveSettings}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl border border-slate-200"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-[#0F172A]">Loyalty Points Rules</h3>
                <p className="text-xs text-slate-500">
                  Control how customers earn and redeem points
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
                <span className="font-extrabold text-[#0F172A]">Enable Loyalty Points</span>
                <input
                  type="checkbox"
                  checked={cfgDraft.enabled}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB]"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
                <span className="font-extrabold text-[#0F172A]">
                  Auto-Earn Points on POS Bills
                </span>
                <input
                  type="checkbox"
                  checked={cfgDraft.auto_earn}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, auto_earn: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Spend ({sym}) per 1 Point
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={cfgDraft.rupees_per_point}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        rupees_per_point: Math.max(1, Number(e.target.value) || 10),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    1 Point Value ({sym})
                  </label>
                  <input
                    type="number"
                    min={0.1}
                    step="0.5"
                    value={cfgDraft.rupee_value_per_point}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        rupee_value_per_point: Math.max(0.1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Minimum Points to Redeem
                </label>
                <input
                  type="number"
                  min={0}
                  value={cfgDraft.min_redeem_points}
                  onChange={(e) =>
                    setCfgDraft({
                      ...cfgDraft,
                      min_redeem_points: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saveLoyaltySettings.isPending}
                className="flex-1 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {saveLoyaltySettings.isPending && <Loader2 size={14} className="animate-spin" />}
                <span>Save Rules</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Purchase History & Points Modal */}
      {selectedHistoryTarget && (
        <CustomerHistoryAndLoyaltyModal
          bizId={bizId}
          channel="pos"
          target={selectedHistoryTarget}
          currencySymbol={sym}
          businessName={business?.name || "CounterCub"}
          onClose={() => setSelectedHistoryTarget(null)}
        />
      )}
    </div>
  );
}
