"use client";

import React, { useEffect, useState } from "react";
import { supabaseClient } from "@/lib/supabaseClient";
import { Card, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils/cn";
import type {
  EffectiveEntitlements,
  SubscriptionPlan,
  SubscriptionRequest,
} from "@/lib/subscription/plans";
import {
  CreditCard,
  Package,
  Users,
  ShieldCheck,
  Sparkles,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Infinity as InfinityIcon,
  Loader2,
  ArrowUpRight,
  Calendar,
  CalendarClock,
  Headphones,
  FileText,
  X,
  Check,
} from "lucide-react";

export function MySubscriptionView() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [entitlements, setEntitlements] = useState<EffectiveEntitlements | null>(null);
  const [availablePlans, setAvailablePlans] = useState<SubscriptionPlan[]>([]);
  const [requests, setRequests] = useState<SubscriptionRequest[]>([]);

  // Renewal / Upgrade request modal
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [durationMonths, setDurationMonths] = useState<1 | 3 | 6 | 12>(1);
  const [requestNote, setRequestNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function loadSubscription() {
    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabaseClient.auth.getSession();
      const token = session?.access_token;
      const res = await fetch("/api/subscription/me", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load subscription");
      setEntitlements(data.entitlements || null);
      setAvailablePlans(data.availablePlans || []);
      setRequests(data.requests || []);
      if (data.availablePlans?.length > 0) {
        const paid = data.availablePlans.find((p: SubscriptionPlan) => p.plan_key !== "free");
        setSelectedPlanId(paid?.id || data.availablePlans[0].id);
      }
    } catch (err: any) {
      toast({
        title: "Could not load subscription",
        description: err.message,
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSubscription();
  }, []);

  useEffect(() => {
    if (!showRequestModal) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowRequestModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showRequestModal]);

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlanId) return;
    setSubmitting(true);
    try {
      const {
        data: { session },
      } = await supabaseClient.auth.getSession();
      const token = session?.access_token;
      const res = await fetch("/api/subscription/me", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          requestedPlanId: selectedPlanId,
          requestedDurationMonths: durationMonths,
          requestNote: requestNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to submit request");

      toast({
        title: "Subscription Request Submitted",
        description: "Super Admin will review and activate your requested plan.",
        variant: "success",
      });
      setShowRequestModal(false);
      setRequestNote("");
      await loadSubscription();
    } catch (err: any) {
      toast({ title: "Request Failed", description: err.message, variant: "error" });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-sm text-[#64748B]">
        <Loader2 className="animate-spin text-[#2563EB]" size={20} />
        <span>Loading subscription details...</span>
      </div>
    );
  }

  if (!entitlements) {
    return (
      <Card className="border-[#E2E8F0]">
        <CardContent className="p-6 text-sm text-[#64748B]">
          Subscription details are currently unavailable.
        </CardContent>
      </Card>
    );
  }

  const productPct =
    entitlements.maxActiveProducts === null
      ? 0
      : entitlements.maxActiveProducts === 0
        ? 100
        : Math.min(
            100,
            Math.round((entitlements.usage.activeProducts / entitlements.maxActiveProducts) * 100)
          );

  const seatPct =
    entitlements.maxEmployeeSeats === 0
      ? entitlements.usage.employeeLogins > 0
        ? 100
        : 0
      : Math.min(
          100,
          Math.round((entitlements.usage.employeeLogins / entitlements.maxEmployeeSeats) * 100)
        );

  const isFreeOrFallback =
    entitlements.planKey === "free" || entitlements.isExpiredFallback;

  const heroStatusClass =
    entitlements.derivedStatus === "active"
      ? "bg-emerald-400/15 text-emerald-300 border-emerald-400/30"
      : entitlements.derivedStatus === "expiring_soon"
        ? "bg-amber-400/15 text-amber-200 border-amber-400/30"
        : entitlements.derivedStatus === "expired" || entitlements.derivedStatus === "suspended"
          ? "bg-rose-400/15 text-rose-200 border-rose-400/30"
          : "bg-white/10 text-slate-200 border-white/20";

  const statusDotClass =
    entitlements.derivedStatus === "active"
      ? "bg-emerald-400"
      : entitlements.derivedStatus === "expiring_soon"
        ? "bg-amber-400"
        : entitlements.derivedStatus === "expired" || entitlements.derivedStatus === "suspended"
          ? "bg-rose-400"
          : "bg-slate-300";

  const paidPlans = availablePlans.filter((p) => p.plan_key !== "free");

  return (
    <div className="space-y-5">
      {/* Expired Fallback Warning */}
      {entitlements.isExpiredFallback && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle size={18} aria-hidden="true" />
            </div>
            <div className="text-xs text-rose-900 space-y-0.5">
              <div className="font-extrabold text-sm">
                Your {entitlements.planName} subscription has expired
              </div>
              <p className="leading-relaxed">
                Your account is currently subject to Free plan limits (max 5 active products, 0 new employee logins). All existing data, sales, and records are safely preserved.
              </p>
            </div>
          </div>
          <Button
            onClick={() => setShowRequestModal(true)}
            className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl px-4 h-10 shrink-0 cursor-pointer"
          >
            Renew Plan
          </Button>
        </div>
      )}

      {/* Hero Plan Overview Card */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_6px_24px_rgba(15,23,42,0.05)] overflow-hidden">
        {/* Signature CounterCub Navy-to-Royal Header */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#0B132B] via-[#111D42] to-[#1E3A8A] px-5 sm:px-6 py-5 sm:py-6 text-white">
          <div className="absolute -top-20 -right-12 w-64 h-64 rounded-full bg-blue-500/20 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-12 w-56 h-56 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />

          <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold uppercase tracking-wider bg-white/10 border border-white/15 text-blue-100">
                  Current Plan
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold uppercase tracking-wider border",
                    heroStatusClass
                  )}
                >
                  <span className={cn("w-1.5 h-1.5 rounded-full", statusDotClass)} />
                  {entitlements.derivedStatus.replace("_", " ")}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-white">
                  {entitlements.planName} Plan
                </h2>
                <div className="flex items-baseline gap-1 text-blue-100">
                  <span className="text-lg sm:text-xl font-extrabold text-white tabular-nums">
                    ₹{Number(entitlements.monthlyPrice).toLocaleString("en-IN")}
                  </span>
                  <span className="text-xs text-blue-200/90 font-medium">/month</span>
                </div>
              </div>

              <p className="text-xs text-slate-300 flex items-center gap-1.5">
                <Sparkles
                  size={13}
                  className={
                    entitlements.supportLevel === "priority" ? "text-amber-300" : "text-blue-300"
                  }
                  aria-hidden="true"
                />
                <span className="capitalize font-medium text-blue-100">
                  {entitlements.supportLevel} Support
                </span>
                <span className="text-slate-400">included with your workspace</span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowRequestModal(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white hover:bg-blue-50 active:scale-[0.98] text-[#0F172A] font-extrabold text-xs rounded-xl px-5 h-11 sm:h-10 shadow-md shadow-slate-950/20 transition-all cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowUpRight size={15} className="text-[#2563EB] shrink-0" aria-hidden="true" />
              <span>Renew / Upgrade Plan</span>
            </button>
          </div>
        </div>

        {/* Structured 4-column Metadata Strip (Mobile-responsive grid) */}
        <div className="p-3.5 sm:p-5 grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 bg-white">
          <div className="p-3 sm:p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-100 flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
              <Calendar size={15} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#64748B]">Activation Date</div>
              <div className="text-sm font-extrabold text-[#0F172A] mt-0.5 tabular-nums truncate">
                {entitlements.startDate
                  ? new Date(entitlements.startDate).toLocaleDateString("en-IN")
                  : "—"}
              </div>
            </div>
          </div>

          <div className="p-3 sm:p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-100 flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
              <CalendarClock size={15} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#64748B]">Expiry Date</div>
              <div className="text-sm font-extrabold text-[#0F172A] mt-0.5 truncate">
                {entitlements.expiryDate
                  ? new Date(entitlements.expiryDate).toLocaleDateString("en-IN")
                  : "No Expiry (Free)"}
              </div>
            </div>
          </div>

          <div className="p-3 sm:p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-100 flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
              <Clock size={15} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#64748B]">Days Remaining</div>
              <div className="text-sm font-extrabold text-[#0F172A] mt-0.5 tabular-nums truncate">
                {entitlements.daysRemaining === null
                  ? "Unlimited"
                  : entitlements.daysRemaining <= 0
                    ? "Expired"
                    : `${entitlements.daysRemaining} days`}
              </div>
            </div>
          </div>

          <div className="p-3 sm:p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-100 flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
              <Headphones size={15} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#64748B]">Support Level</div>
              <div className="text-sm font-extrabold text-[#0F172A] mt-0.5 capitalize truncate">
                {entitlements.supportLevel}
              </div>
            </div>
          </div>
        </div>

        {/* Free Plan Entitlements Strip */}
        {isFreeOrFallback && (
          <div className="px-4 sm:px-5 py-3 bg-[#F8FAFC] border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-extrabold text-[#1E3A8A] inline-flex items-center gap-1.5 mr-1">
              <ShieldCheck size={15} className="text-[#2563EB]" aria-hidden="true" />
              Free Plan Entitlements
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#334155]">
              1 Store Admin login included
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#334155]">
              0 Employee login seats
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#334155]">
              Up to 5 active products
            </span>
          </div>
        )}
      </section>

      {/* Usage & Capacity Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="border-[#E2E8F0] shadow-2xs rounded-2xl bg-white overflow-hidden">
          <CardContent className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
                  <Package size={17} aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#0F172A]">Active Products</h3>
                  <p className="text-[11px] text-[#64748B]">Catalog capacity across modes</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-base font-black text-[#0F172A] tabular-nums flex items-center justify-end gap-1">
                  <span>{entitlements.usage.activeProducts}</span>
                  <span className="text-slate-400 font-semibold">/</span>
                  {entitlements.maxActiveProducts === null ? (
                    <span className="inline-flex items-center gap-1 text-[#2563EB] text-xs font-extrabold">
                      <InfinityIcon size={14} /> Unlimited
                    </span>
                  ) : (
                    <span className="text-slate-500 font-bold">{entitlements.maxActiveProducts}</span>
                  )}
                </div>
                {entitlements.maxActiveProducts !== null && (
                  <span className="text-[10.5px] font-bold text-[#64748B] tabular-nums">
                    {productPct}% used
                  </span>
                )}
              </div>
            </div>

            {entitlements.maxActiveProducts !== null ? (
              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-300",
                    productPct >= 100
                      ? "bg-rose-500"
                      : productPct >= 80
                        ? "bg-amber-500"
                        : "bg-[#2563EB]"
                  )}
                  style={{ width: `${productPct}%` }}
                />
              </div>
            ) : (
              <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200/80 text-xs text-emerald-700 font-semibold">
                Unlimited active product capacity enabled on your plan.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px] text-[#64748B]">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-slate-100 font-semibold text-[#334155]">
                  POS: {entitlements.usage.posProducts}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 font-semibold text-[#334155]">
                  B2B: {entitlements.usage.b2bProducts}
                </span>
              </div>
              <span>Archived items excluded</span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#E2E8F0] shadow-2xs rounded-2xl bg-white overflow-hidden">
          <CardContent className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
                  <Users size={17} aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#0F172A]">Employee Login Seats</h3>
                  <p className="text-[11px] text-[#64748B]">Staff accounts with workspace access</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-base font-black text-[#0F172A] tabular-nums flex items-center justify-end gap-1">
                  <span>{entitlements.usage.employeeLogins}</span>
                  <span className="text-slate-400 font-semibold">/</span>
                  <span className="text-slate-500 font-bold">{entitlements.maxEmployeeSeats}</span>
                </div>
                <span className="text-[10.5px] font-bold text-[#64748B] tabular-nums">
                  {seatPct}% used
                </span>
              </div>
            </div>

            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-300",
                  seatPct >= 100
                    ? "bg-rose-500"
                    : seatPct >= 80
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                )}
                style={{ width: `${seatPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px] text-[#64748B]">
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/70 font-semibold text-emerald-700">
                Store Admin logins: {entitlements.usage.adminLogins} (Included)
              </span>
              <span>Admin logins don&apos;t use staff seats</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Subscription Renewal / Upgrade Requests */}
      <Card className="border-[#E2E8F0] shadow-2xs rounded-2xl bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#0F172A] flex items-center justify-center shrink-0">
              <FileText size={16} aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-[#0F172A]">
                  Renewal &amp; Upgrade Requests
                </h3>
                {requests.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-[#475569]">
                    {requests.length}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748B]">
                Requests are reviewed and activated by CounterCub Super Admin.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowRequestModal(true)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] h-10 sm:h-9 px-4 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowUpRight size={14} className="text-[#2563EB] shrink-0" aria-hidden="true" />
            <span>New Request</span>
          </button>
        </div>

        <CardContent className="p-4 sm:p-5">
          {requests.length === 0 ? (
            <div className="py-8 px-4 rounded-xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1] flex flex-col items-center justify-center text-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-white border border-[#E2E8F0] text-[#64748B] flex items-center justify-center shadow-2xs">
                <CreditCard size={18} aria-hidden="true" />
              </div>
              <div className="text-sm font-bold text-[#0F172A]">
                No subscription requests yet
              </div>
              <p className="text-xs text-[#64748B] max-w-sm">
                Need more active products, employee login seats, or priority support? Submit an upgrade request anytime.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="md:hidden space-y-2.5">
                {requests.map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#0F172A]">
                          {r.requested_plan?.plan_name || "Plan"}
                        </div>
                        <div className="text-[11px] font-semibold text-[#64748B]">
                          ₹{r.requested_plan?.monthly_price ?? 0}/mo • {r.requested_duration_months}{" "}
                          {r.requested_duration_months === 1 ? "Month" : "Months"}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border shrink-0",
                          r.request_status === "approved"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : r.request_status === "rejected"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-amber-50 text-amber-700 border-amber-200"
                        )}
                      >
                        {r.request_status === "pending" && <Clock size={10} />}
                        {r.request_status === "approved" && <CheckCircle2 size={10} />}
                        {r.request_status === "rejected" && <XCircle size={10} />}
                        {r.request_status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#64748B] pt-1.5 border-t border-slate-200/70">
                      <span>Submitted</span>
                      <span className="tabular-nums font-medium">
                        {new Date(r.created_at).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {r.admin_note && (
                      <div className="text-[11px] text-[#475569] bg-white rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                        <span className="font-bold text-[#0F172A]">Note:</span> {r.admin_note}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block rounded-xl border border-[#E2E8F0] overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] uppercase text-[10.5px] font-bold tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Requested Plan</th>
                      <th className="py-3 px-4">Duration</th>
                      <th className="py-3 px-4">Submitted</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Admin Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {requests.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 font-bold text-[#0F172A]">
                          {r.requested_plan?.plan_name || "Plan"}{" "}
                          <span className="text-[#64748B] font-semibold">
                            (₹{r.requested_plan?.monthly_price ?? 0}/mo)
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#334155]">
                          {r.requested_duration_months}{" "}
                          {r.requested_duration_months === 1 ? "Month" : "Months"}
                        </td>
                        <td className="py-3 px-4 text-[#64748B] tabular-nums">
                          {new Date(r.created_at).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border",
                              r.request_status === "approved"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : r.request_status === "rejected"
                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                            )}
                          >
                            {r.request_status === "pending" && <Clock size={10} />}
                            {r.request_status === "approved" && <CheckCircle2 size={10} />}
                            {r.request_status === "rejected" && <XCircle size={10} />}
                            {r.request_status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[#64748B]">
                          {r.admin_note || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Request Modal */}
      {showRequestModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm overscroll-contain flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitRequest}
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl border border-[#E2E8F0] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150"
          >
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                  <CreditCard size={16} aria-hidden="true" />
                </div>
                <h3 className="text-sm font-extrabold text-[#0F172A] truncate">
                  Request Plan Renewal / Upgrade
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRequestModal(false)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
              <div className="space-y-2">
                <label className="text-xs font-extrabold text-[#0F172A]">Select Plan</label>
                <div className="space-y-2">
                  {paidPlans.map((p) => {
                    const isSelected = selectedPlanId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedPlanId(p.id)}
                        className={cn(
                          "w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3",
                          isSelected
                            ? "bg-[#EFF6FF]/70 border-[#2563EB] ring-1 ring-[#2563EB]/20"
                            : "bg-white border-[#E2E8F0] hover:border-slate-300"
                        )}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#0F172A] flex items-center gap-1.5">
                            <span>{p.plan_name}</span>
                            {isSelected && (
                              <span className="w-4 h-4 rounded-full bg-[#2563EB] text-white inline-flex items-center justify-center shrink-0">
                                <Check size={10} />
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#64748B] mt-0.5">
                            {p.max_active_products === null ? "Unlimited" : p.max_active_products}{" "}
                            products • {p.max_employee_seats} employee seats
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-black text-[#0F172A] tabular-nums">
                            ₹{Number(p.monthly_price).toLocaleString("en-IN")}
                          </div>
                          <div className="text-[10px] text-[#64748B] font-semibold">/month</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-extrabold text-[#0F172A]">Billing Duration</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {([1, 3, 6, 12] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDurationMonths(m)}
                      className={cn(
                        "py-2.5 sm:py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer",
                        durationMonths === m
                          ? "bg-[#2563EB] border-[#2563EB] text-white shadow-2xs"
                          : "bg-white border-[#E2E8F0] text-[#334155] hover:bg-slate-50"
                      )}
                    >
                      {m} {m === 1 ? "Mo" : "Mos"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-[#0F172A]">Note (optional)</label>
                <Input
                  placeholder="Any billing or contact note for Super Admin..."
                  value={requestNote}
                  onChange={(e) => setRequestNote(e.target.value)}
                  className="h-10 text-xs"
                />
              </div>
            </div>

            <div className="px-5 sm:px-6 py-4 bg-[#F8FAFC] border-t border-slate-100 flex flex-col-reverse sm:flex-row justify-end gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowRequestModal(false)}
                className="w-full sm:w-auto rounded-xl text-xs font-bold h-10 sm:h-9 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting || !selectedPlanId}
                className="w-full sm:w-auto bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs px-5 h-10 sm:h-9 cursor-pointer"
              >
                {submitting ? <Loader2 className="animate-spin" size={14} /> : "Submit Request"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

