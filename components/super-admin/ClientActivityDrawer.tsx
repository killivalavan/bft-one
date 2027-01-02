"use client";

import { useEffect, useState } from "react";
import { supabaseClient } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils/cn";
import { openWhatsAppDeepLink } from "@/lib/whatsapp/deepLink";
import {
  buildFollowupWhatsAppMessage,
  formatActiveDuration,
  formatRelativeActivityTime,
  type ClientHealthStatus,
  type FollowupChannel,
  type FollowupStatus,
} from "@/lib/services/clientActivityEngine";
import type { ClientActivityReport } from "@/app/api/super-admin/activity/route";
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Laptop,
  Loader2,
  Mail,
  MessageCircle,
  PhoneCall,
  Send,
  Smartphone,
  Tablet,
  TrendingUp,
  Users,
  X,
  XCircle,
} from "lucide-react";

export const HEALTH_STATUS_META: Record<
  ClientHealthStatus,
  { label: string; shortLabel: string; badgeClass: string; dotClass: string }
> = {
  healthy: {
    label: "Actively Using",
    shortLabel: "Active",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  browsing_only: {
    label: "Exploring · No Real Usage",
    shortLabel: "Exploring Only",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
  },
  at_risk: {
    label: "Slipping · Inactive 7d+",
    shortLabel: "At Risk",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    dotClass: "bg-orange-500",
  },
  dormant: {
    label: "Dormant 14d+",
    shortLabel: "Dormant",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
    dotClass: "bg-slate-500",
  },
  never_used: {
    label: "Never Logged In",
    shortLabel: "Never Used",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500",
  },
};

export const FOLLOWUP_STATUS_META: Record<
  FollowupStatus,
  { label: string; badgeClass: string }
> = {
  none: { label: "Not Contacted", badgeClass: "bg-slate-50 text-slate-600 border-slate-200" },
  needs_followup: { label: "Needs Follow-up", badgeClass: "bg-rose-50 text-rose-700 border-rose-200" },
  contacted: { label: "Contacted", badgeClass: "bg-blue-50 text-blue-700 border-blue-200" },
  waiting_reply: { label: "Waiting Reply", badgeClass: "bg-amber-50 text-amber-700 border-amber-200" },
  healthy: { label: "On Track", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  churned: { label: "Churned / Lost", badgeClass: "bg-slate-100 text-slate-600 border-slate-300" },
};

function maskEmail(raw: string): string {
  const trimmed = (raw || "").trim();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0) return trimmed || "—";
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  return `${local.slice(0, local.length <= 2 ? 1 : 2)}•••@${domain}`;
}

interface ClientActivityDrawerProps {
  client: ClientActivityReport | null;
  piiMasked: boolean;
  onClose: () => void;
  onRefresh: () => void;
}

export function ClientActivityDrawer({
  client,
  piiMasked,
  onClose,
  onRefresh,
}: ClientActivityDrawerProps) {
  const { toast } = useToast();

  const [followupStatus, setFollowupStatus] = useState<FollowupStatus>("none");
  const [followupChannel, setFollowupChannel] = useState<FollowupChannel>("call");
  const [notes, setNotes] = useState("");
  const [nextFollowupDate, setNextFollowupDate] = useState("");
  const [savingFollowup, setSavingFollowup] = useState(false);

  // Check-in email preview & send state
  const [showEmailComposer, setShowEmailComposer] = useState(false);
  const [customEmailNote, setCustomEmailNote] = useState("");
  const [emailPreview, setEmailPreview] = useState<{
    recipientEmail: string;
    subject: string;
    html: string;
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  useEffect(() => {
    if (!client) return;
    setFollowupStatus(
      client.followup.status !== "none"
        ? client.followup.status
        : client.needsFollowup
          ? "needs_followup"
          : "none"
    );
    setFollowupChannel(client.followup.lastContactChannel || "call");
    setNotes(client.followup.notes || "");
    setNextFollowupDate(
      client.followup.nextFollowupAt ? client.followup.nextFollowupAt.slice(0, 10) : ""
    );
    setShowEmailComposer(false);
    setCustomEmailNote("");
    setEmailPreview(null);
  }, [client]);

  useEffect(() => {
    if (!client) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [client, onClose]);

  if (!client) return null;

  const healthMeta = HEALTH_STATUS_META[client.healthStatus];
  const maxDailyMins = Math.max(
    5,
    ...client.dailySeries14d.map((d) => d.activeMinutes)
  );
  const maxDailyActions = Math.max(
    1,
    ...client.dailySeries14d.map((d) => d.actions || 0)
  );
  const hasAnyScreenTime14d = client.dailySeries14d.some((d) => d.activeMinutes > 0);

  async function authedPost(payload: Record<string, unknown>) {
    const { data } = await supabaseClient.auth.getSession();
    const token = data?.session?.access_token || "";
    const res = await fetch("/api/super-admin/activity", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, json };
  }

  async function handleSaveFollowup(override?: {
    status?: FollowupStatus;
    channel?: FollowupChannel;
    noteOverride?: string;
  }) {
    if (!client) return;
    setSavingFollowup(true);
    try {
      const { ok, json } = await authedPost({
        action: "save_followup",
        businessId: client.businessId,
        status: override?.status ?? followupStatus,
        channel: override?.channel ?? followupChannel,
        notes: override?.noteOverride ?? notes,
        nextFollowupAt: nextFollowupDate ? `${nextFollowupDate}T09:00:00.000Z` : null,
      });
      if (!ok) {
        throw new Error(json?.error || "Could not save follow-up.");
      }
      toast({
        title: "Follow-up Saved",
        description: `Updated follow-up log for ${client.name}.`,
        variant: "success",
      });
      onRefresh();
    } catch (err: any) {
      toast({
        title: "Save Failed",
        description: err?.message || "Could not update follow-up status.",
        variant: "error",
      });
    } finally {
      setSavingFollowup(false);
    }
  }

  async function handleWhatsAppCheckin() {
    if (!client) return;
    const message = buildFollowupWhatsAppMessage({
      storeName: client.name,
      healthStatus: client.healthStatus,
      primaryMode: client.primaryMode,
      planType: client.planType,
    });
    await openWhatsAppDeepLink({
      phone: client.sanitizedPhone || undefined,
      message,
    });
    await handleSaveFollowup({
      status: "contacted",
      channel: "whatsapp",
      noteOverride: notes || "Sent WhatsApp check-in message",
    });
  }

  async function handleLoadEmailPreview() {
    if (!client) return;
    setShowEmailComposer(true);
    setLoadingPreview(true);
    try {
      const { ok, json } = await authedPost({
        action: "preview_checkin_email",
        businessId: client.businessId,
        healthStatus: client.healthStatus,
        customNote: customEmailNote,
      });
      if (!ok) throw new Error(json?.error || "Could not generate email preview.");
      setEmailPreview({
        recipientEmail: json.recipientEmail,
        subject: json.subject,
        html: json.html,
      });
    } catch (err: any) {
      toast({
        title: "Email Preview Unavailable",
        description: err?.message || "No valid Store Admin email found.",
        variant: "error",
      });
      setShowEmailComposer(false);
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleSendCheckinEmail() {
    if (!client) return;
    setSendingEmail(true);
    try {
      const { ok, json } = await authedPost({
        action: "send_checkin_email",
        businessId: client.businessId,
        healthStatus: client.healthStatus,
        customNote: customEmailNote,
      });
      if (!ok || !json?.ok) {
        throw new Error(json?.error || "Failed to send check-in email.");
      }
      toast({
        title: "Check-in Email Sent",
        description: `Sent to ${piiMasked ? maskEmail(json.recipientEmail) : json.recipientEmail}`,
        variant: "success",
      });
      setShowEmailComposer(false);
      setCustomEmailNote("");
      onRefresh();
    } catch (err: any) {
      toast({
        title: "Send Failed",
        description: err?.message || "Could not send check-in email.",
        variant: "error",
      });
    } finally {
      setSendingEmail(false);
    }
  }

  const DeviceIcon =
    client.lastDeviceType === "mobile"
      ? Smartphone
      : client.lastDeviceType === "tablet"
        ? Tablet
        : Laptop;

  const milestones = [
    { label: "Signed In", done: client.adoptionMilestones.signedIn },
    { label: "Onboarding Tour", done: client.adoptionMilestones.completedOnboarding },
    {
      label: `Catalog (${client.realUsage.productsCount})`,
      done: client.adoptionMilestones.addedCatalog,
    },
    {
      label: `Real ${client.realUsage.primaryActionLabel} (${client.realUsage.actionsTotal})`,
      done: client.adoptionMilestones.recordedFirstTransaction,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Drawer Header */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-extrabold text-[#0F172A] truncate">
                {client.name}
              </h2>
              <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                {client.planType}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-blue-50 text-blue-700 border border-blue-200">
                {client.primaryMode.toUpperCase()}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs text-[#64748B]">
              <span className="font-mono">{client.slug}.countercub.com</span>
              <span>·</span>
              <span>Onboarded {client.daysSinceSignup}d ago</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border",
                  healthMeta.badgeClass
                )}
              >
                <span className={cn("w-1.5 h-1.5 rounded-full", healthMeta.dotClass)} />
                {healthMeta.label}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Close activity monitor"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 flex-1">
          {/* Diagnosis Banner */}
          <div
            className={cn(
              "rounded-xl px-4 py-3 border text-xs font-semibold flex items-start gap-2.5",
              client.needsFollowup
                ? "bg-amber-50/80 border-amber-200 text-amber-900"
                : "bg-emerald-50/80 border-emerald-200 text-emerald-900"
            )}
          >
            {client.needsFollowup ? (
              <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
            )}
            <div className="flex-1">
              <div>{client.reasonSummary}</div>
              <div className="text-[11px] opacity-80 mt-0.5 font-normal">
                Churn Risk Score: <strong>{client.churnRiskScore}/100</strong> · Privacy-safe
                telemetry (zero merchant ₹ financial data exposed)
              </div>
            </div>
          </div>

          {/* 4 Usage Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
              <div className="text-[10px] font-bold uppercase text-[#64748B] flex items-center gap-1">
                <Clock size={11} /> Active Time (7d)
              </div>
              <div className="text-lg font-black font-mono text-[#0F172A] mt-1">
                {formatActiveDuration(client.activeSeconds7d)}
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">
                Today {formatActiveDuration(client.activeSecondsToday)} · 30d{" "}
                {formatActiveDuration(client.activeSeconds30d)}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
              <div className="text-[10px] font-bold uppercase text-[#64748B] flex items-center gap-1">
                <Activity size={11} /> Last Active
              </div>
              <div className="text-lg font-black text-[#0F172A] mt-1">
                {formatRelativeActivityTime(client.lastSeenAt)}
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5 flex items-center gap-1 truncate">
                <DeviceIcon size={10} />
                <span>
                  {client.activeDays30d} active {client.activeDays30d === 1 ? "day" : "days"} / 30d
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
              <div className="text-[10px] font-bold uppercase text-[#64748B] flex items-center gap-1">
                <TrendingUp size={11} /> Real {client.realUsage.primaryActionLabel}
              </div>
              <div className="text-lg font-black font-mono text-[#0F172A] mt-1">
                {client.realUsage.actions7d}{" "}
                <span className="text-[11px] font-semibold text-[#64748B]">(7d)</span>
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">
                30d: {client.realUsage.actions30d} · All-time: {client.realUsage.actionsTotal}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
              <div className="text-[10px] font-bold uppercase text-[#64748B] flex items-center gap-1">
                <Users size={11} /> Setup Depth
              </div>
              <div className="text-lg font-black font-mono text-[#0F172A] mt-1">
                {client.adoptionScore}/4
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">
                {client.realUsage.productsCount} items · {client.realUsage.customersCount} clients
              </div>
            </div>
          </div>

          {/* 4-Step Adoption Checklist */}
          <div className="rounded-xl border border-[#E2E8F0] p-4 space-y-2.5">
            <div className="text-xs font-extrabold text-[#0F172A] uppercase tracking-wider">
              Adoption Funnel (Where Did They Stop?)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {milestones.map((m, idx) => (
                <div
                  key={m.label}
                  className={cn(
                    "rounded-lg border px-2.5 py-2 text-xs font-semibold flex items-center gap-1.5",
                    m.done
                      ? "bg-emerald-50/70 border-emerald-200 text-emerald-800"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  )}
                >
                  {m.done ? (
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle size={14} className="text-slate-400 shrink-0" />
                  )}
                  <span className="truncate">
                    {idx + 1}. {m.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 14-Day Daily Activity Bar Chart (Live Screen Time + Historical Real Actions) */}
          <div className="rounded-xl border border-[#E2E8F0] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-[#0F172A] uppercase tracking-wider">
                Daily Activity (Last 14 Days)
              </div>
              <div className="flex items-center gap-3 text-[10.5px] font-semibold text-[#64748B]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-xs bg-[#2563EB]" />
                  Screen time
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-xs bg-emerald-500" />
                  Real {client.realUsage.primaryActionLabel}
                </span>
                <span className="font-mono">{client.sessions30d} sessions</span>
              </div>
            </div>
            <div className="h-28 flex items-end gap-1.5 pt-2">
              {client.dailySeries14d.map((pt) => {
                const timePct =
                  pt.activeMinutes > 0
                    ? Math.max(12, Math.round((pt.activeMinutes / maxDailyMins) * 100))
                    : 0;
                const actionPct =
                  (pt.actions || 0) > 0
                    ? Math.max(14, Math.round(((pt.actions || 0) / maxDailyActions) * 100))
                    : 0;
                const dayLabel = pt.date.slice(8, 10);
                return (
                  <div
                    key={pt.date}
                    className="flex-1 flex flex-col items-center gap-1 group"
                    title={`${pt.date}: ${pt.activeMinutes}m active · ${pt.actions || 0} real actions · ${pt.sessions} session(s)`}
                  >
                    <div className="w-full h-20 flex items-end justify-center gap-0.5">
                      {timePct > 0 || (actionPct === 0 && hasAnyScreenTime14d) ? (
                        <div
                          className={cn(
                            "flex-1 max-w-[11px] rounded-t-sm transition-all",
                            timePct > 0
                              ? "bg-[#2563EB] group-hover:bg-[#1D4ED8]"
                              : "bg-slate-200"
                          )}
                          style={{ height: `${Math.max(4, timePct)}%` }}
                        />
                      ) : null}
                      {actionPct > 0 ? (
                        <div
                          className="flex-1 max-w-[11px] rounded-t-sm bg-emerald-500 group-hover:bg-emerald-600 transition-all"
                          style={{ height: `${actionPct}%` }}
                        />
                      ) : timePct === 0 && !hasAnyScreenTime14d ? (
                        <div
                          className="w-full max-w-[16px] rounded-t-sm bg-slate-200"
                          style={{ height: "4%" }}
                        />
                      ) : null}
                    </div>
                    <span className="text-[9px] font-mono text-[#64748B]">{dayLabel}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Feature / Page Breakdown */}
          <div className="rounded-xl border border-[#E2E8F0] p-4 space-y-3">
            <div className="text-xs font-extrabold text-[#0F172A] uppercase tracking-wider">
              How They Use CounterCub (Last 30 Days)
            </div>
            {client.featureBreakdown30d.length === 0 ? (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2">
                    <div className="text-[10px] font-bold uppercase text-[#64748B]">Catalog</div>
                    <div className="font-mono font-extrabold text-[#0F172A] mt-0.5">
                      {client.realUsage.productsCount} items
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2">
                    <div className="text-[10px] font-bold uppercase text-[#64748B]">Clients</div>
                    <div className="font-mono font-extrabold text-[#0F172A] mt-0.5">
                      {client.realUsage.customersCount} saved
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2">
                    <div className="text-[10px] font-bold uppercase text-[#64748B]">
                      30d {client.realUsage.primaryActionLabel}
                    </div>
                    <div className="font-mono font-extrabold text-[#0F172A] mt-0.5">
                      {client.realUsage.actions30d} logged
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-[#64748B]">
                  Live per-page screen-time tracking started today (excludes Super Admin Support Access) and will populate automatically as the client uses their store.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {client.featureBreakdown30d.slice(0, 6).map((f) => (
                  <div key={f.featureKey} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0F172A]">{f.label}</span>
                      <span className="font-mono text-[#64748B]">
                        {formatActiveDuration(f.seconds)} · {f.views} views ({f.percentage}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2563EB]"
                        style={{ width: `${Math.max(4, f.percentage)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Team Member Activity */}
          <div className="rounded-xl border border-[#E2E8F0] p-4 space-y-2.5">
            <div className="text-xs font-extrabold text-[#0F172A] uppercase tracking-wider">
              Workspace Users ({client.teamActivity.length})
            </div>
            <div className="divide-y divide-slate-100">
              {client.teamActivity.map((member) => (
                <div
                  key={member.userId}
                  className="py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[#0F172A] truncate">
                      {piiMasked ? maskEmail(member.email) : member.email}
                    </div>
                    <div className="text-[10px] text-[#64748B] capitalize">
                      {member.role.replace("_", " ")} · Last seen{" "}
                      {formatRelativeActivityTime(member.lastSeenAt)}
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div className="font-bold text-[#0F172A]">
                      {formatActiveDuration(member.activeSeconds7d)}
                    </div>
                    <div className="text-[10px] text-[#64748B]">7d active</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Follow-up CRM & 1-Click Outreach */}
          <div className="rounded-xl border border-blue-200 bg-[#EFF6FF]/40 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-[#1E3A8A] uppercase tracking-wider">
                  Follow-up Tracker &amp; Outreach
                </div>
                <p className="text-[11px] text-[#475569]">
                  {client.followup.lastContactedAt
                    ? `Last contacted ${formatRelativeActivityTime(client.followup.lastContactedAt)} via ${client.followup.lastContactChannel || "note"}`
                    : "Not contacted yet"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  type="button"
                  onClick={handleWhatsAppCheckin}
                  className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  title={
                    client.sanitizedPhone
                      ? `Open WhatsApp to ${client.sanitizedPhone}`
                      : "Open WhatsApp with pre-filled check-in message"
                  }
                >
                  <MessageCircle size={13} />
                  <span>WhatsApp</span>
                </Button>
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={handleLoadEmailPreview}
                  disabled={loadingPreview}
                  className="h-8 px-3 bg-white border-blue-200 text-[#1E40AF] hover:bg-blue-50 text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {loadingPreview ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />}
                  <span>Check-in Email</span>
                </Button>
              </div>
            </div>

            {showEmailComposer && (
              <div className="rounded-xl bg-white border border-blue-200 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#0F172A]">
                    Check-in Email Preview
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowEmailComposer(false)}
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                {emailPreview && (
                  <>
                    <div className="text-[11px] text-[#475569] space-y-0.5">
                      <div>
                        <strong>To:</strong>{" "}
                        <span className="font-mono">
                          {piiMasked
                            ? maskEmail(emailPreview.recipientEmail)
                            : emailPreview.recipientEmail}
                        </span>
                      </div>
                      <div>
                        <strong>Subject:</strong> {emailPreview.subject}
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={customEmailNote}
                      onChange={(e) => setCustomEmailNote(e.target.value)}
                      placeholder="Optional personal note to include in the check-in email..."
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        type="button"
                        onClick={handleSendCheckinEmail}
                        disabled={sendingEmail}
                        className="h-8 px-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {sendingEmail ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Send size={13} />
                        )}
                        <span>{sendingEmail ? "Sending..." : "Send Check-in Email"}</span>
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#475569] mb-1">
                  Follow-up Status
                </label>
                <select
                  value={followupStatus}
                  onChange={(e) => setFollowupStatus(e.target.value as FollowupStatus)}
                  className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
                >
                  <option value="needs_followup">Needs Follow-up</option>
                  <option value="contacted">Contacted</option>
                  <option value="waiting_reply">Waiting Reply</option>
                  <option value="healthy">On Track / Healthy</option>
                  <option value="churned">Churned / Lost</option>
                  <option value="none">None</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#475569] mb-1">
                  Channel
                </label>
                <select
                  value={followupChannel}
                  onChange={(e) => setFollowupChannel(e.target.value as FollowupChannel)}
                  className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
                >
                  <option value="call">Phone Call</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                  <option value="note">Internal Note</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#475569] mb-1">
                  Next Reminder
                </label>
                <div className="relative">
                  <Calendar
                    size={12}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="date"
                    value={nextFollowupDate}
                    onChange={(e) => setNextFollowupDate(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-xs text-[#0F172A]"
                  />
                </div>
              </div>
            </div>

            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Log follow-up notes (e.g., Spoke with owner, sending menu import help tomorrow)..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />

            <div className="flex justify-end">
              <Button
                size="sm"
                type="button"
                onClick={() => handleSaveFollowup()}
                disabled={savingFollowup}
                className="h-8 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingFollowup ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <PhoneCall size={13} />
                )}
                <span>{savingFollowup ? "Saving..." : "Save Follow-up Log"}</span>
              </Button>
            </div>

            {client.followup.history.length > 0 && (
              <div className="pt-2 border-t border-blue-100 space-y-1.5">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">
                  Recent Follow-up History
                </div>
                {client.followup.history.slice(0, 5).map((h, i) => (
                  <div
                    key={`${h.at}-${i}`}
                    className="text-[11px] text-[#334155] flex items-start justify-between gap-2 bg-white/80 rounded-lg px-2.5 py-1.5 border border-blue-100/70"
                  >
                    <div className="min-w-0">
                      <span className="font-bold uppercase text-[10px] text-[#1E40AF] mr-1.5">
                        [{h.channel}]
                      </span>
                      <span>{h.note}</span>
                    </div>
                    <span className="text-[10px] font-mono text-[#64748B] shrink-0">
                      {formatRelativeActivityTime(h.at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
