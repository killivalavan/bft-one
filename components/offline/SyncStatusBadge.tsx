"use client";

import React, { useState } from "react";
import { useOfflineSync } from "@/lib/offline/useOfflineSync";
import { cn } from "@/lib/utils/cn";
import { RefreshCw, Wifi, WifiOff, AlertTriangle, CheckCircle2 } from "lucide-react";
import { SyncDetailsModal } from "./SyncDetailsModal";

interface SyncStatusBadgeProps {
  className?: string;
  showText?: boolean;
  variant?: "default" | "compact";
}

export function SyncStatusBadge({ className, showText = true, variant = "default" }: SyncStatusBadgeProps) {
  const { isOnline, syncState, pendingCount, failedCount, triggerSync } = useOfflineSync();
  const [modalOpen, setModalOpen] = useState(false);

  const isCompact = variant === "compact";

  // Status computation
  let bgClass = isCompact
    ? "bg-slate-50 text-[#334155] border-[#E2E8F0] hover:bg-slate-100 active:bg-slate-200/70"
    : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/80";
  let icon = isCompact ? (
    <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20 shrink-0" aria-hidden="true" />
  ) : (
    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
  );
  let label = isCompact ? "Synced" : "Active";
  let detail = isCompact ? "" : "Synced";

  if (!isOnline) {
    bgClass = "bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100";
    icon = <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
    label = "Offline";
    detail = pendingCount > 0 ? `${pendingCount} pending` : "Local Mode";
  } else if (syncState === "syncing") {
    bgClass = "bg-blue-50 text-blue-800 border-blue-300 hover:bg-blue-100";
    icon = <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />;
    label = isCompact ? "Syncing" : "Syncing...";
    detail = pendingCount > 0 ? `${pendingCount} items` : "";
  } else if (syncState === "error" || failedCount > 0) {
    bgClass = "bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100";
    icon = <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />;
    label = "Sync Issue";
    detail = `${failedCount} failed`;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        className={cn(
          isCompact
            ? "relative inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 after:content-[''] after:absolute after:-inset-y-1.5 after:-inset-x-1"
            : "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-semibold border transition-all cursor-pointer shadow-2xs select-none active:scale-95 whitespace-nowrap shrink-0",
          bgClass,
          className
        )}
        title={
          !isOnline
            ? `Offline mode: ${pendingCount} changes stored safely locally`
            : syncState === "syncing"
            ? "Synchronizing local transactions with cloud..."
            : failedCount > 0
            ? `${failedCount} operations need retry`
            : "All operations safely synchronized"
        }
      >
        {icon}
        {showText && (
          <span className="font-bold tracking-tight">
            {label}
            {!isOnline && pendingCount > 0 ? (
              <span className={cn("opacity-80 font-semibold ml-1", !isCompact && "sm:hidden")}>({pendingCount})</span>
            ) : null}
            {detail && !isCompact ? <span className="hidden sm:inline opacity-80 font-medium ml-1">({detail})</span> : null}
          </span>
        )}
      </button>

      <SyncDetailsModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSyncNow={triggerSync} />
    </>
  );
}
