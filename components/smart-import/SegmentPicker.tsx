"use client";

import React from "react";
import { cn } from "@/lib/utils/cn";
import {
  Package,
  Users,
  FileText,
  Receipt,
  Boxes,
  CreditCard,
  Layers,
  Download,
  CheckCircle2,
} from "lucide-react";
import {
  getSegmentsForChannel,
  type SmartImportSegmentDef,
  type SmartImportSegmentId,
} from "@/lib/smart-import/segments";
import type { ImportChannel } from "@/lib/smart-import/types";

const SEGMENT_ICONS: Record<SmartImportSegmentId, React.ElementType> = {
  products: Package,
  customers: Users,
  invoices: FileText,
  expenses: Receipt,
  inventory: Boxes,
  payments: CreditCard,
  workbook: Layers,
};

const ICON_BG: Record<SmartImportSegmentDef["colorScheme"], string> = {
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  purple: "bg-purple-50 text-purple-700 border-purple-200",
  blue: "bg-blue-50 text-blue-700 border-blue-200",
  amber: "bg-amber-50 text-amber-700 border-amber-200",
  cyan: "bg-cyan-50 text-cyan-700 border-cyan-200",
  indigo: "bg-indigo-50 text-indigo-700 border-indigo-200",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
};

interface SegmentPickerProps {
  channel: ImportChannel;
  selectedId: SmartImportSegmentId;
  onSelect: (id: SmartImportSegmentId) => void;
  onDownloadTemplate: (segment: SmartImportSegmentDef) => void;
}

export function SegmentPicker({
  channel,
  selectedId,
  onSelect,
  onDownloadTemplate,
}: SegmentPickerProps) {
  const segments = getSegmentsForChannel(channel);

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A]">
          1. What data are you importing?
        </h2>
        <p className="text-xs text-[#64748B] mt-0.5">
          Pick one category first so we only ask for the few columns that matter — or choose Multi-Sheet if everything is in one Excel file.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {segments.map((seg) => {
          const Icon = SEGMENT_ICONS[seg.id];
          const isSelected = selectedId === seg.id;
          const meta = seg.channelMeta[channel];
          const title = meta?.title || seg.title;
          const desc = meta?.description || seg.description;

          return (
            <div
              key={seg.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(seg.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(seg.id);
                }
              }}
              className={cn(
                "relative rounded-2xl border p-4 text-left transition-all cursor-pointer flex flex-col gap-2.5",
                isSelected
                  ? "border-blue-600 bg-blue-50/50 ring-2 ring-blue-500/20 shadow-xs"
                  : "border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/60"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className={cn(
                    "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                    isSelected ? "bg-blue-600 text-white border-blue-600" : ICON_BG[seg.colorScheme]
                  )}
                >
                  <Icon size={18} />
                </div>
                {isSelected && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-extrabold">
                    <CheckCircle2 size={11} />
                    <span>Selected</span>
                  </span>
                )}
              </div>

              <div className="space-y-1 flex-1">
                <p className="text-xs sm:text-[13px] font-extrabold text-[#0F172A] leading-snug">
                  {title}
                </p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">{desc}</p>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-slate-500 truncate">
                  {seg.requiredSummary}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDownloadTemplate(seg);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-200 text-[10px] font-bold text-blue-700 shrink-0 transition cursor-pointer"
                  title={`Download ${seg.templateFileName}`}
                >
                  <Download size={11} />
                  <span>Template</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
