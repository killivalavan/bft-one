"use client";

import React from "react";
import Link from "next/link";
import { Upload } from "lucide-react";
import { useIsStoreAdmin } from "@/lib/hooks/useIsStoreAdmin";
import { cn } from "@/lib/utils/cn";
import type { SmartImportSegmentId } from "@/lib/smart-import/segments";
import type { ImportChannel } from "@/lib/smart-import/types";

interface SmartImportTriggerButtonProps {
  segment: SmartImportSegmentId;
  channel: ImportChannel;
  label?: string;
  variant?: "outline" | "soft" | "compact";
  className?: string;
}

/**
 * Admin-only deep-link button placed on Products, Customers, Invoices, Expenses & Inventory pages
 * so clients can jump straight into the matching Smart Import segment with 1 click.
 */
export function SmartImportTriggerButton({
  segment,
  channel,
  label = "Import Excel / CSV",
  variant = "outline",
  className,
}: SmartImportTriggerButtonProps) {
  const { isAdmin } = useIsStoreAdmin();
  if (!isAdmin) return null;

  const baseRoute = channel === "b2b" ? "/b2b/smart-import" : "/smart-import";
  const href = `${baseRoute}?segment=${encodeURIComponent(segment)}&channel=${encodeURIComponent(channel)}`;

  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 font-bold transition whitespace-nowrap shrink-0 cursor-pointer",
        variant === "compact"
          ? "px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px]"
          : variant === "soft"
            ? "px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs"
            : "px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs text-xs",
        className
      )}
      title={`Import ${segment} from Excel or CSV`}
    >
      <Upload size={variant === "compact" ? 13 : 14} className="text-blue-600 shrink-0" />
      <span>{label}</span>
    </Link>
  );
}
