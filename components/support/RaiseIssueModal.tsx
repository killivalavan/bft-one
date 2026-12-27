"use client";

import React, { useState, useEffect, useRef } from "react";
import { useTenant } from "@/lib/context/TenantContext";
import { useUser } from "@/lib/hooks/useUser";
import { supabaseClient } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import {
  LifeBuoy, Bug, AlertTriangle, CheckCircle2, Clock, UploadCloud, X,
  Image as ImageIcon, Loader2, Sparkles, Send, ShieldAlert, Plus,
  Search, RefreshCw, MessageSquare, Check, Eye, ExternalLink, ChevronRight, Truck
} from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface RaiseIssueModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: "list" | "create";
  isInline?: boolean;
}

interface SupportTicket {
  id: string;
  ticket_number: string;
  business_id: string;
  created_by_user_id: string | null;
  creator_email: string;
  creator_name: string | null;
  title: string;
  category: string;
  priority: string;
  status: "open" | "in_progress" | "resolved" | "closed";
  description: string;
  attachment_url: string | null;
  resolution_notes: string | null;
  created_at: string;
  updated_at: string;
}

const QUICK_TOPICS = [
  "B2B Quick Dispatch / Delivery issue",
  "Bakery product costing or catalog error",
  "Store notification & advisory issue",
  "POS Thermal Printer error",
  "Daily Sales calculation mismatch",
  "GPS Timesheet clock-in issue",
  "Inventory stock count difference",
  "Staff salary payslip issue",
  "Feature request for store",
];

const CATEGORIES: Record<string, { label: string; icon: any }> = {
  bug: { label: "System Bug / Glitch", icon: Bug },
  b2b_dispatch: { label: "B2B & Wholesale Hub", icon: Truck },
  pos_billing: { label: "POS & Billing", icon: LifeBuoy },
  timesheet_gps: { label: "Timesheet & GPS", icon: ShieldAlert },
  inventory_stock: { label: "Inventory / Stock", icon: LifeBuoy },
  feature_request: { label: "Feature Request", icon: Sparkles },
  other: { label: "General Support", icon: LifeBuoy },
};

const PRIORITIES = [
  { id: "low", label: "Low", color: "bg-zinc-100 text-zinc-700 border-zinc-200" },
  { id: "medium", label: "Medium", color: "bg-sky-50 text-sky-700 border-sky-200" },
  { id: "high", label: "High", color: "bg-amber-50 text-amber-700 border-amber-200" },
  { id: "urgent", label: "Critical", color: "bg-rose-50 text-rose-700 border-rose-200" },
];

export default function RaiseIssueModal({ isOpen, onClose, initialTab = "list", isInline = false }: RaiseIssueModalProps) {
  const { business } = useTenant();
  const { user } = useUser();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<"list" | "create">(initialTab);
  
  // List State
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "in_progress" | "resolved" | "closed">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  // Create Form State
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("bug");
  const [priority, setPriority] = useState("medium");
  const [description, setDescription] = useState("");
  const [screenshotBase64, setScreenshotBase64] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState<{ ticketNumber: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      fetchTickets();
    }
  }, [isOpen, initialTab]);

  async function fetchTickets() {
    setLoadingTickets(true);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;
      const res = await fetch("/api/support/tickets", {
        headers: {
          Authorization: `Bearer ${token || ""}`,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.tickets) {
        setTickets(data.tickets);
      }
    } catch (e) {
      console.error("Failed to load tickets", e);
    } finally {
      setLoadingTickets(false);
    }
  }

  if (!isOpen) return null;

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({ title: "Please select an image file (PNG, JPG, WebP)", variant: "error" });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "Image size must be less than 5MB", variant: "error" });
      return;
    }

    setScreenshotName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setScreenshotBase64(reader.result as string);
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      toast({ title: "Please provide both title and description", variant: "error" });
      return;
    }

    setIsSubmitting(true);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;

      const res = await fetch("/api/support/tickets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token || ""}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          category,
          priority,
          description: description.trim(),
          attachmentUrl: screenshotBase64,
          creatorName: user?.email?.split("@")[0] || "Store Admin",
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Failed to submit ticket.");
      }

      const generatedTicket = data.ticketNumber || data.ticket?.ticket_number || "SP-TICKET";
      setSubmittedTicket({ ticketNumber: generatedTicket });

      toast({
        title: "Issue Reported Successfully",
        description: `Ticket ${generatedTicket} logged with CounterCub support team.`,
        variant: "success",
      });

      // Refresh tickets list
      fetchTickets();
    } catch (err: any) {
      toast({
        title: "Submission Failed",
        description: err.message,
        variant: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleResetForm() {
    setTitle("");
    setCategory("bug");
    setPriority("medium");
    setDescription("");
    setScreenshotBase64(null);
    setScreenshotName("");
    setSubmittedTicket(null);
  }

  function handleCloseModal() {
    handleResetForm();
    onClose();
  }

  const filteredTickets = tickets.filter((t) => {
    const matchesStatus = statusFilter === "all" || t.status === statusFilter;
    const matchesSearch =
      t.ticket_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const openTicketsCount = tickets.filter((t) => t.status === "open" || t.status === "in_progress").length;
  const resolvedTicketsCount = tickets.filter((t) => t.status === "resolved").length;

  return (
    <>
      <div className={cn(
        isInline
          ? "w-full space-y-4"
          : "fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
      )}>
        {/* Inline KPI Strip — Matches Payment Tracking & Users & Roles standard */}
        {isInline && (
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3 sm:p-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
              <div className="min-w-0">
                <p className="text-[10.5px] sm:text-[11px] font-semibold text-slate-500 truncate">
                  <span className="sm:hidden">Total</span>
                  <span className="hidden sm:inline">Total Raised</span>
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5 leading-tight">{tickets.length}</p>
              </div>
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                <MessageSquare size={16} />
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3 sm:p-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
              <div className="min-w-0">
                <p className="text-[10.5px] sm:text-[11px] font-semibold text-slate-500 truncate">
                  <span className="sm:hidden">Open</span>
                  <span className="hidden sm:inline">Open / In Progress</span>
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-amber-600 tabular-nums mt-0.5 leading-tight">{openTicketsCount}</p>
              </div>
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                <Clock size={16} />
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3 sm:p-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
              <div className="min-w-0">
                <p className="text-[10.5px] sm:text-[11px] font-semibold text-slate-500 truncate">Resolved</p>
                <p className="text-xl sm:text-2xl font-extrabold text-emerald-600 tabular-nums mt-0.5 leading-tight">{resolvedTicketsCount}</p>
              </div>
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 size={16} />
              </div>
            </div>
          </div>
        )}

        <div className={cn(
          "bg-white w-full border border-slate-200/80 overflow-hidden flex flex-col",
          isInline
            ? "rounded-2xl shadow-xs"
            : "rounded-2xl max-w-2xl shadow-2xl animate-in zoom-in-95 duration-200 my-6 max-h-[90vh]"
        )}>
          
          {/* Header / Toolbar */}
          {!isInline ? (
            <div className="p-5 border-b border-slate-100 bg-white shrink-0 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                    <LifeBuoy size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                      CounterCub Support Hub
                    </h2>
                    <p className="text-xs text-slate-500">
                      Store: <span className="font-semibold text-slate-700">{business?.name || "Your Store"}</span>
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleCloseModal}
                  aria-label="Close support hub"
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/70">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("list");
                      setSubmittedTicket(null);
                    }}
                    className={cn(
                      "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                      activeTab === "list"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Clock size={14} />
                    <span>Raised Issues</span>
                    {tickets.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-700">
                        {tickets.length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("create");
                      setSubmittedTicket(null);
                    }}
                    className={cn(
                      "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                      activeTab === "create"
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Plus size={14} />
                    <span>Raise New Issue</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-b border-slate-100 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {/* Segmented Tab Switcher */}
              <div className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/70 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("list");
                    setSubmittedTicket(null);
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
                    activeTab === "list"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <Clock size={14} className="shrink-0" />
                  <span>Raised Tickets</span>
                  <span className={cn(
                    "px-1.5 py-0.2 rounded-full text-[10px] font-extrabold",
                    activeTab === "list" ? "bg-blue-50 text-blue-700" : "bg-slate-200/80 text-slate-600"
                  )}>
                    {tickets.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("create");
                    setSubmittedTicket(null);
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
                    activeTab === "create"
                      ? "bg-white text-blue-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <Plus size={14} className="shrink-0" />
                  <span>Raise New Issue</span>
                </button>
              </div>

              {/* Right Contextual Action (desktop only for list view to avoid duplicate mobile CTA) */}
              {activeTab === "list" ? (
                <Button
                  type="button"
                  onClick={() => {
                    setActiveTab("create");
                    setSubmittedTicket(null);
                  }}
                  className="hidden sm:inline-flex bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl h-9 px-4 shadow-xs gap-1.5 shrink-0"
                >
                  <Plus size={15} />
                  <span>Raise New Issue</span>
                </Button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("list");
                    setSubmittedTicket(null);
                  }}
                  className="hidden sm:inline-flex text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer shrink-0"
                >
                  ← Back to Raised Tickets
                </button>
              )}
            </div>
          )}

          {/* Body */}
          <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">

            {/* ========================================================================= */}
            {/* TAB 1: LIST OF RAISED ISSUES & LIVE RESOLUTION STATUS                      */}
            {/* ========================================================================= */}
            {activeTab === "list" && (
              <div className="space-y-4">
                
                {/* Search & Filter Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      placeholder="Search tickets by ID, title, or keyword..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-9 h-9.5 text-xs bg-slate-50 border-slate-200 focus:bg-white rounded-xl"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0 no-scrollbar">
                    {(["all", "open", "in_progress", "resolved"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={cn(
                          "px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-bold capitalize transition-all shrink-0 cursor-pointer whitespace-nowrap",
                          statusFilter === st
                            ? "bg-blue-600 text-white shadow-xs"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        )}
                      >
                        {st === "all" ? "All" : st.replace("_", " ")}
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={fetchTickets}
                      disabled={loadingTickets}
                      className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer shrink-0 ml-auto sm:ml-0"
                      title="Refresh tickets"
                    >
                      <RefreshCw size={13} className={cn(loadingTickets && "animate-spin")} />
                    </button>
                  </div>
                </div>

                {/* Modal-only Compact KPI Summary */}
                {!isInline && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-center">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Raised</p>
                      <p className="text-lg font-black text-slate-900 mt-0.5 tabular-nums">{tickets.length}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/70 text-center">
                      <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Open / Active</p>
                      <p className="text-lg font-black text-amber-800 mt-0.5 tabular-nums">{openTicketsCount}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/70 text-center">
                      <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Resolved</p>
                      <p className="text-lg font-black text-emerald-800 mt-0.5 tabular-nums">{resolvedTicketsCount}</p>
                    </div>
                  </div>
                )}

                {/* Ticket Cards List */}
                {loadingTickets ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                    <Loader2 className="animate-spin text-blue-600" size={22} />
                    <span>Loading your reported issues...</span>
                  </div>
                ) : filteredTickets.length === 0 ? (
                  <div className="py-10 text-center rounded-2xl bg-slate-50/70 border border-slate-200/70 p-6 space-y-3">
                    <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                      <CheckCircle2 size={22} />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-sm font-bold text-slate-900">
                        {searchQuery || statusFilter !== "all" ? "No matching tickets found" : "No open issues"}
                      </h4>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        {searchQuery || statusFilter !== "all"
                          ? "Try adjusting your search query or status filter."
                          : "Everything is running smoothly. Raise a ticket anytime if you spot a bug or need help."}
                      </p>
                    </div>
                    {!searchQuery && statusFilter === "all" && (
                      <Button
                        type="button"
                        onClick={() => setActiveTab("create")}
                        className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl h-9 px-4 shadow-xs"
                      >
                        <Plus size={14} className="mr-1.5" />
                        Raise New Issue
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredTickets.map((ticket) => {
                      const CategoryInfo = CATEGORIES[ticket.category] || { label: ticket.category, icon: LifeBuoy };
                      const CategoryIcon = CategoryInfo.icon;

                      return (
                        <div
                          key={ticket.id}
                          className={cn(
                            "rounded-xl border p-4 transition-all space-y-3",
                            ticket.status === "resolved"
                              ? "bg-emerald-50/20 border-emerald-200/80"
                              : ticket.status === "in_progress"
                              ? "bg-blue-50/20 border-blue-200/80"
                              : "bg-white border-slate-200/90"
                          )}
                        >
                          {/* Ticket Header Row */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                                  #{ticket.ticket_number}
                                </span>

                                <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                                  <CategoryIcon size={12} className="text-slate-400" />
                                  <span>{CategoryInfo.label}</span>
                                </span>

                                <span className="text-slate-300">•</span>

                                <span className="text-[11px] text-slate-400 font-medium">
                                  {new Date(ticket.created_at).toLocaleDateString("en-IN", {
                                    day: "numeric",
                                    month: "short",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </span>
                              </div>

                              <h3 className="text-sm font-bold text-slate-900 leading-snug">
                                {ticket.title}
                              </h3>
                            </div>

                            {/* Status Badge */}
                            <div className="shrink-0">
                              {ticket.status === "resolved" && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <CheckCircle2 size={12} className="text-emerald-600" />
                                  <span>Resolved</span>
                                </span>
                              )}
                              {ticket.status === "in_progress" && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                  <Clock size={12} className="text-blue-600" />
                                  <span>In Progress</span>
                                </span>
                              )}
                              {ticket.status === "open" && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <AlertTriangle size={12} className="text-amber-600" />
                                  <span>Open</span>
                                </span>
                              )}
                              {ticket.status === "closed" && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                                  <span>Closed</span>
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Description */}
                          <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap bg-slate-50/80 p-3 rounded-xl border border-slate-100">
                            {ticket.description}
                          </p>

                          {/* Screenshot Attachment Link */}
                          {ticket.attachment_url && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedImage(ticket.attachment_url)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-700 text-xs font-semibold border border-slate-200 transition-colors cursor-pointer"
                              >
                                <ImageIcon size={13} />
                                <span>View Attached Screenshot</span>
                              </button>
                            </div>
                          )}

                          {/* COUNTERCUB RESOLUTION NOTE (Highlighted if present) */}
                          {ticket.resolution_notes && (
                            <div className="rounded-xl bg-emerald-50 border border-emerald-200/90 p-3.5 space-y-1.5">
                              <div className="flex items-center gap-1.5 text-emerald-900 font-bold text-xs">
                                <Sparkles size={14} className="text-emerald-600" />
                                <span>CounterCub Engineer Resolution</span>
                              </div>
                              <p className="text-xs text-emerald-800 leading-relaxed whitespace-pre-wrap font-medium">
                                {ticket.resolution_notes}
                              </p>
                            </div>
                          )}

                        </div>
                      );
                    })}
                  </div>
                )}

              </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 2: RAISE NEW ISSUE FORM                                              */}
            {/* ========================================================================= */}
            {activeTab === "create" && (
              <>
                {submittedTicket ? (
                  /* Success Screen */
                  <div className="text-center py-8 space-y-4 animate-in fade-in duration-300">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                      <CheckCircle2 size={30} />
                    </div>

                    <div className="space-y-1.5">
                      <span className="inline-block px-3 py-1 rounded-full text-xs font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Ticket #{submittedTicket.ticketNumber}
                      </span>
                      <h2 className="text-xl font-extrabold text-slate-900">
                        Issue Reported to CounterCub
                      </h2>
                      <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                        Your report has been logged with CounterCub engineering. Track live progress under <strong>Raised Tickets</strong>.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
                      <Button
                        type="button"
                        onClick={() => {
                          handleResetForm();
                          setActiveTab("list");
                        }}
                        className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 h-9.5 rounded-xl shadow-xs text-xs w-full sm:w-auto"
                      >
                        <Clock size={14} className="mr-1.5" />
                        View Raised Tickets
                      </Button>
                      
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleResetForm}
                        className="text-xs font-bold rounded-xl h-9.5 w-full sm:w-auto"
                      >
                        <Plus size={14} className="mr-1.5" />
                        Raise Another Issue
                      </Button>
                    </div>
                  </div>
                ) : (
                  /* Form — 2-column balanced layout on desktop when inline */
                  <form
                    onSubmit={handleSubmit}
                    className={cn(
                      isInline ? "grid grid-cols-1 lg:grid-cols-12 gap-5" : "space-y-4"
                    )}
                  >
                    <div className={cn("space-y-4", isInline && "lg:col-span-8")}>
                      {/* Title */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Issue Title *</label>
                        <Input
                          placeholder="e.g. Dispatch PDF or payment calculation issue"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          required
                          className="h-10 bg-slate-50 border-slate-200 focus:bg-white text-xs rounded-xl"
                        />
                      </div>

                      {/* Category & Priority Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700">Category</label>
                          <select
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-slate-800"
                          >
                            {Object.entries(CATEGORIES).map(([key, cat]) => (
                              <option key={key} value={key}>
                                {cat.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700">Priority</label>
                          <div className="grid grid-cols-4 gap-1.5">
                            {PRIORITIES.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setPriority(p.id)}
                                className={cn(
                                  "py-2 rounded-xl text-[11px] font-bold border transition-all text-center cursor-pointer",
                                  priority === p.id
                                    ? `${p.color} ring-2 ring-blue-500/40 shadow-2xs`
                                    : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100"
                                )}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Detailed Description */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Description &amp; Steps to Reproduce *</label>
                        <textarea
                          rows={4}
                          placeholder="Explain what happened, which page you were on, and any helpful details..."
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          required
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-slate-900"
                        />
                      </div>

                      {/* Screenshot Attachment */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                          <span>Attach Screenshot (Optional)</span>
                          <span className="text-[11px] text-slate-400 font-normal">Max 5MB (PNG/JPG/WebP)</span>
                        </label>

                        {screenshotBase64 ? (
                          <div className="relative rounded-xl border border-blue-200 p-2.5 bg-blue-50/40 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 overflow-hidden">
                              <img
                                src={screenshotBase64}
                                alt="Screenshot preview"
                                className="w-11 h-11 object-cover rounded-lg border border-blue-200 shrink-0"
                              />
                              <div className="truncate text-xs">
                                <p className="font-bold text-slate-800 truncate">{screenshotName || "screenshot.png"}</p>
                                <p className="text-[10px] text-emerald-600 font-semibold">Ready to upload</p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setScreenshotBase64(null);
                                setScreenshotName("");
                                if (fileInputRef.current) fileInputRef.current.value = "";
                              }}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-100 transition-colors cursor-pointer"
                              title="Remove attachment"
                            >
                              <X size={15} />
                            </button>
                          </div>
                        ) : (
                          <div
                            onClick={() => fileInputRef.current?.click()}
                            className="border border-dashed border-slate-300 hover:border-blue-400 hover:bg-blue-50/30 rounded-xl p-4 text-center cursor-pointer transition-all space-y-1"
                          >
                            <UploadCloud size={18} className="mx-auto text-slate-400" />
                            <p className="text-xs font-semibold text-slate-700">Click to attach a screenshot</p>
                            <p className="text-[11px] text-slate-400">PNG, JPG, or WebP up to 5MB</p>
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/*"
                              onChange={handleFileSelect}
                              className="hidden"
                            />
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setActiveTab("list")}
                          className="rounded-xl text-xs h-9.5"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          disabled={isSubmitting}
                          className="bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl px-5 h-9.5 shadow-xs flex items-center gap-2 text-xs"
                        >
                          {isSubmitting ? (
                            <Loader2 className="animate-spin" size={15} />
                          ) : (
                            <>
                              <Send size={13} />
                              <span>Submit Ticket</span>
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* Quick Suggestions Panel */}
                    <div className={cn(isInline ? "lg:col-span-4 space-y-3" : "space-y-2")}>
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                          Quick Topics
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {QUICK_TOPICS.map((topic) => (
                            <button
                              key={topic}
                              type="button"
                              onClick={() => setTitle(topic)}
                              className={cn(
                                "text-[11px] px-2.5 py-1.5 rounded-lg border transition-all text-left font-medium cursor-pointer",
                                title === topic
                                  ? "bg-blue-50 border-blue-300 text-blue-700 font-bold"
                                  : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                              )}
                            >
                              {topic}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </form>
                )}
              </>
            )}

          </div>

        </div>
      </div>

      {/* FULL ZOOM IMAGE MODAL */}
      {selectedImage && (
        <div
          className="fixed inset-0 z-60 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setSelectedImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] bg-zinc-900 rounded-2xl overflow-hidden shadow-2xl p-2 border border-zinc-700">
            <button
              onClick={() => setSelectedImage(null)}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 text-white hover:bg-black flex items-center justify-center text-sm font-bold z-10 transition-colors"
            >
              ✕
            </button>
            <img
              src={selectedImage}
              alt="Full screenshot inspection"
              className="max-h-[85vh] max-w-full object-contain rounded-xl mx-auto"
            />
          </div>
        </div>
      )}
    </>
  );
}
