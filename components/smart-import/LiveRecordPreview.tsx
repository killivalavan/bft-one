"use client";

import React, { useMemo } from "react";
import { Eye, Sparkles } from "lucide-react";
import {
  ENTITY_META,
  SEYALPRO_ENTITY_FIELDS,
  type ParsedWorkbook,
  type SheetMappingConfig,
} from "@/lib/smart-import/types";
import { runValidationAndStaging } from "@/lib/smart-import/validationEngine";

interface LiveRecordPreviewProps {
  workbooks: ParsedWorkbook[];
  config: SheetMappingConfig;
}

export function LiveRecordPreview({ workbooks, config }: LiveRecordPreviewProps) {
  const previewRecords = useMemo(() => {
    try {
      const { stagedRecords } = runValidationAndStaging(
        workbooks,
        [config],
        {},
        "import_as_new"
      );
      return stagedRecords.slice(0, 3);
    } catch {
      return [];
    }
  }, [workbooks, config]);

  const fieldLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of SEYALPRO_ENTITY_FIELDS[config.entityType] || []) {
      map.set(f.key, f.label);
    }
    return map;
  }, [config.entityType]);

  return (
    <div className="rounded-3xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 h-fit lg:sticky lg:top-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[#0F172A]">
          <div className="w-7 h-7 rounded-xl bg-blue-600 text-white flex items-center justify-center">
            <Eye size={14} />
          </div>
          <div>
            <h3 className="text-xs font-extrabold leading-tight">Live Record Preview</h3>
            <p className="text-[10px] text-[#64748B]">
              First {previewRecords.length} {ENTITY_META[config.entityType].label.toLowerCase()}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[9px] font-bold uppercase text-blue-700">
          <Sparkles size={10} />
          <span>Real-time</span>
        </span>
      </div>

      {previewRecords.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-200 p-5 text-center text-xs text-slate-400">
          Map your fields on the left to see how your rows will look in CounterCub.
        </div>
      ) : (
        <div className="space-y-2.5">
          {previewRecords.map((rec) => {
            const entries = Object.entries(rec.normalized).filter(
              ([k, v]) =>
                k !== "items" &&
                k !== "has_verified_cost" &&
                v !== undefined &&
                v !== null &&
                String(v).trim() !== ""
            );
            return (
              <div
                key={rec.id}
                className="rounded-2xl bg-white border border-slate-200 p-3 shadow-2xs space-y-1.5"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-extrabold text-blue-700">Row #{rec.rowNumber}</span>
                  <span
                    className={
                      rec.status === "invalid"
                        ? "font-bold text-rose-600"
                        : "font-bold text-emerald-600"
                    }
                  >
                    {rec.status === "invalid" ? "Needs fix" : "Looks good"}
                  </span>
                </div>
                <div className="space-y-1 pt-0.5">
                  {entries.length === 0 ? (
                    <p className="text-[11px] italic text-slate-400">No fields mapped yet</p>
                  ) : (
                    entries.slice(0, 6).map(([k, v]) => (
                      <div
                        key={k}
                        className="flex items-baseline justify-between gap-2 text-[11px] border-b border-slate-50 last:border-b-0 pb-0.5 last:pb-0"
                      >
                        <span className="text-slate-500 font-medium truncate">
                          {fieldLabelMap.get(k) || k.replace(/_/g, " ")}
                        </span>
                        <span className="font-bold text-[#0F172A] truncate max-w-[58%] text-right">
                          {String(v)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
