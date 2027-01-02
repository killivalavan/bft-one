"use client";

import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/Card";
import { cn } from "@/lib/utils/cn";
import {
  formatActiveDuration,
  formatRelativeActivityTime,
} from "@/lib/services/clientActivityEngine";
import type { ClientActivityReport } from "@/app/api/super-admin/activity/route";
import {
  FOLLOWUP_STATUS_META,
  HEALTH_STATUS_META,
} from "@/components/super-admin/ClientActivityDrawer";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  PhoneCall,
  RefreshCw,
  Search,
} from "lucide-react";

type QueueFilter =
  | "needs_followup"
  | "free_risk"
  | "never_used"
  | "browsing_only"
  | "dormant_risk"
  | "healthy"
  | "contacted"
  | "all";

interface ActivityMonitorPanelProps {
  clients: ClientActivityReport[];
  summary: {
    totalActiveStores: number;
    healthyCount: number;
    freeAtRiskCount: number;
    needsFollowupCount: number;
    neverUsedCount: number;
    browsingOnlyCount: number;
    dormantOrRiskCount: number;
    totalActiveSeconds7d: number;
    contactedThisWeekCount: number;
  } | null;
  telemetryMigrationReady: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onSelectClient: (client: ClientActivityReport) => void;
}

export function ActivityMonitorPanel({
  clients,
  summary,
  telemetryMigrationReady,
  isRefreshing,
  onRefresh,
  onSelectClient,
}: ActivityMonitorPanelProps) {
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("needs_followup");
  const [search, setSearch] = useState("");

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients
      .filter((c) => {
        if (!c.isActive) return false;
        if (queueFilter === "needs_followup" && !c.needsFollowup) return false;
        if (
          queueFilter === "free_risk" &&
          !(c.planType.toLowerCase() === "free" && c.needsFollowup)
        ) {
          return false;
        }
        if (queueFilter === "never_used" && c.healthStatus !== "never_used") return false;
        if (queueFilter === "browsing_only" && c.healthStatus !== "browsing_only") return false;
        if (
          queueFilter === "dormant_risk" &&
          c.healthStatus !== "at_risk" &&
          c.healthStatus !== "dormant"
        ) {
          return false;
        }
        if (queueFilter === "healthy" && c.healthStatus !== "healthy") return false;
        if (
          queueFilter === "contacted" &&
          c.followup.status !== "contacted" &&
          c.followup.status !== "waiting_reply"
        ) {
          return false;
        }
        if (q) {
          return (
            c.name.toLowerCase().includes(q) ||
            c.slug.toLowerCase().includes(q) ||
            c.reasonSummary.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.churnRiskScore - a.churnRiskScore || a.activeSeconds7d - b.activeSeconds7d);
  }, [clients, queueFilter, search]);

  return (
    <div className="space-y-4">
      {!telemetryMigrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Historical Mode Active:</strong> Showing real usage counts &amp; sign-in recency now. Run{" "}
            <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
              supabase/migrations/202612300001_client_activity_monitor.up.sql
            </code>{" "}
            in Supabase SQL Editor to enable live screen-time tracking, 14-day trends, and persistent follow-up notes.
          </div>
        </div>
      )}

      {/* 4 Summary KPIs */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Card className="border border-[#E2E8F0] bg-white rounded-xl shadow-2xs">
          <CardContent className="p-3.5 flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Actively Using (7d)
              </div>
              <div className="text-xl font-black font-mono text-[#0F172A] mt-1">
                {summary?.healthyCount ?? 0}
                <span className="text-xs font-semibold text-[#64748B]">
                  {" "}
                  / {summary?.totalActiveStores ?? 0}
                </span>
              </div>
              <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                Real bills / dispatches logged
              </div>
            </div>
            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200">
              <CheckCircle2 size={17} />
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => setQueueFilter("free_risk")}
          className="border border-rose-200 bg-rose-50/40 rounded-xl shadow-2xs cursor-pointer hover:border-rose-300 transition-colors"
        >
          <CardContent className="p-3.5 flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
                Free Plan At Risk
              </div>
              <div className="text-xl font-black font-mono text-rose-900 mt-1">
                {summary?.freeAtRiskCount ?? 0}
              </div>
              <div className="text-[11px] text-rose-700 font-semibold mt-0.5">
                {summary?.neverUsedCount ?? 0} never logged in · {summary?.browsingOnlyCount ?? 0} exploring
              </div>
            </div>
            <div className="p-2 rounded-lg bg-rose-100 text-rose-600 border border-rose-200">
              <AlertTriangle size={17} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[#E2E8F0] bg-white rounded-xl shadow-2xs">
          <CardContent className="p-3.5 flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Client Screen Time (7d)
              </div>
              <div className="text-xl font-black font-mono text-[#0F172A] mt-1">
                {formatActiveDuration(summary?.totalActiveSeconds7d ?? 0)}
              </div>
              <div className="text-[11px] text-[#64748B] font-medium mt-0.5">
                True engaged time (excludes idle)
              </div>
            </div>
            <div className="p-2 rounded-lg bg-blue-50 text-blue-600 border border-blue-200">
              <Clock size={17} />
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => setQueueFilter("contacted")}
          className="border border-[#E2E8F0] bg-white rounded-xl shadow-2xs cursor-pointer hover:border-blue-200 transition-colors"
        >
          <CardContent className="p-3.5 flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Follow-up Queue
              </div>
              <div className="text-xl font-black font-mono text-[#0F172A] mt-1">
                {summary?.needsFollowupCount ?? 0}
                <span className="text-xs font-semibold text-[#64748B]"> need check-in</span>
              </div>
              <div className="text-[11px] text-[#2563EB] font-semibold mt-0.5">
                {summary?.contactedThisWeekCount ?? 0} contacted in last 7d
              </div>
            </div>
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200">
              <PhoneCall size={17} />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Queue Card */}
      <Card className="border border-[#E2E8F0] bg-white rounded-xl shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Activity size={16} className="text-[#2563EB]" />
              <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A]">
                Client Usage &amp; Retention Queue
              </h2>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#EFF6FF] text-[#1E3A8A] border border-[#DBEAFE]">
                {filteredClients.length} stores
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-60">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search store or status..."
                  className="w-full h-8.5 pl-8 pr-3 text-xs border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB]"
                />
              </div>
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="h-8.5 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={13} className={cn(isRefreshing && "animate-spin text-blue-600")} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "needs_followup", label: `Needs Follow-up (${summary?.needsFollowupCount ?? 0})` },
                { id: "free_risk", label: `Free Plan Risk (${summary?.freeAtRiskCount ?? 0})` },
                { id: "never_used", label: `Never Used (${summary?.neverUsedCount ?? 0})` },
                { id: "browsing_only", label: `Exploring Only (${summary?.browsingOnlyCount ?? 0})` },
                { id: "dormant_risk", label: `Slipping / Dormant (${summary?.dormantOrRiskCount ?? 0})` },
                { id: "healthy", label: `Actively Using (${summary?.healthyCount ?? 0})` },
                { id: "contacted", label: "Contacted" },
                { id: "all", label: "All Active" },
              ] as { id: QueueFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setQueueFilter(f.id)}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer",
                  queueFilter === f.id
                    ? "bg-[#2563EB] text-white border-[#2563EB]"
                    : "bg-slate-50 text-[#475569] border-[#E2E8F0] hover:bg-slate-100"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredClients.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-1.5">
            <p className="text-sm font-bold text-[#0F172A]">No stores in this queue</p>
            <p className="text-xs text-[#64748B]">
              Try switching filters to view other workspaces.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#475569] text-[10.5px] uppercase tracking-wider font-bold border-b border-[#E2E8F0]">
                  <th className="py-3 px-4">Client Workspace</th>
                  <th className="py-3 px-3">Health &amp; Signal</th>
                  <th className="py-3 px-3">Time Spent</th>
                  <th className="py-3 px-3">Real Usage</th>
                  <th className="py-3 px-3">Follow-up</th>
                  <th className="py-3 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-xs">
                {filteredClients.map((c) => {
                  const healthMeta = HEALTH_STATUS_META[c.healthStatus];
                  const fuMeta = FOLLOWUP_STATUS_META[c.followup.status];
                  const topFeature = c.featureBreakdown30d[0];
                  return (
                    <tr
                      key={c.businessId}
                      onClick={() => onSelectClient(c)}
                      className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                          <span>{c.name}</span>
                          <span
                            className={cn(
                              "px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase border",
                              c.planType.toLowerCase() === "free"
                                ? "bg-slate-100 text-slate-600 border-slate-200"
                                : "bg-blue-50 text-blue-700 border-blue-200"
                            )}
                          >
                            {c.planType}
                          </span>
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                            {c.primaryMode}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#64748B] mt-0.5 max-w-xs truncate">
                          {c.reasonSummary}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-bold border",
                            healthMeta.badgeClass
                          )}
                        >
                          <span className={cn("w-1.5 h-1.5 rounded-full", healthMeta.dotClass)} />
                          {healthMeta.shortLabel}
                        </span>
                        <div className="text-[10px] text-[#64748B] mt-1">
                          Last seen: {formatRelativeActivityTime(c.lastSeenAt)}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap font-mono">
                        <div className="font-bold text-[#0F172A]">
                          {formatActiveDuration(c.activeSeconds7d)}{" "}
                          <span className="text-[10px] font-sans font-normal text-[#64748B]">(7d)</span>
                        </div>
                        <div className="text-[10px] font-sans text-[#64748B] mt-0.5">
                          {topFeature ? `Top: ${topFeature.label}` : `30d: ${formatActiveDuration(c.activeSeconds30d)}`}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-bold text-[#0F172A]">
                          {c.realUsage.actions7d} {c.realUsage.primaryActionLabel}{" "}
                          <span className="text-[10px] font-normal text-[#64748B]">(7d)</span>
                        </div>
                        <div className="text-[10px] text-[#64748B] mt-0.5">
                          {c.realUsage.productsCount} items · {c.realUsage.actionsTotal} total
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border",
                            fuMeta.badgeClass
                          )}
                        >
                          {fuMeta.label}
                        </span>
                        {c.followup.lastContactedAt && (
                          <div className="text-[10px] text-[#64748B] mt-0.5">
                            {formatRelativeActivityTime(c.followup.lastContactedAt)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB]">
                          <span>Monitor</span>
                          <ChevronRight size={14} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
