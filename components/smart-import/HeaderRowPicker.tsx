"use client";

import React, { useState } from "react";
import { cn } from "@/lib/utils/cn";
import { Rows3, ChevronDown, ChevronUp, Check } from "lucide-react";
import type { ParsedSheet } from "@/lib/smart-import/types";

interface HeaderRowPickerProps {
  sheet: ParsedSheet;
  onSelectHeaderRow: (headerRowIndex1Based: number) => void;
}

export function HeaderRowPicker({ sheet, onSelectHeaderRow }: HeaderRowPickerProps) {
  const [expanded, setExpanded] = useState(false);

  if (!sheet.rawGrid || sheet.rawGrid.length < 2) {
    return null;
  }

  const previewRows = sheet.rawGrid.slice(0, 8);
  const maxPreviewCols = Math.min(
    8,
    Math.max(1, ...previewRows.map((r) => r.length))
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Rows3 size={15} className="text-blue-600 shrink-0" />
          <span className="text-xs font-bold text-[#0F172A]">
            Column names not right?
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-600 shrink-0">
            Using Row {sheet.headerRowIndex} as headers
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 shrink-0">
          <span>{expanded ? "Hide rows" : "Change header row"}</span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>

      {expanded && (
        <div className="p-3 pt-1 border-t border-slate-200 bg-white space-y-2">
          <p className="text-[11px] text-[#64748B]">
            Click the row that contains your column headings (skip store name banners or blank lines at the top).
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-[11px]">
              <tbody>
                {previewRows.map((row, idx) => {
                  const rowNum = idx + 1;
                  const isCurrent = rowNum === sheet.headerRowIndex;
                  const isBlank = !row.some((c) => c && c.trim() !== "");
                  return (
                    <tr
                      key={rowNum}
                      onClick={() => {
                        if (!isBlank) {
                          onSelectHeaderRow(rowNum);
                          setExpanded(false);
                        }
                      }}
                      className={cn(
                        "border-b border-slate-100 last:border-b-0 transition",
                        isCurrent
                          ? "bg-blue-50 text-blue-950 font-extrabold"
                          : isBlank
                            ? "bg-slate-50/50 text-slate-400"
                            : "hover:bg-blue-50/40 cursor-pointer text-slate-700"
                      )}
                    >
                      <td className="py-2 px-2.5 whitespace-nowrap border-r border-slate-200 w-24">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold",
                            isCurrent
                              ? "bg-blue-600 text-white"
                              : "bg-slate-100 text-slate-600"
                          )}
                        >
                          {isCurrent && <Check size={10} />}
                          <span>Row {rowNum}</span>
                        </span>
                      </td>
                      {Array.from({ length: maxPreviewCols }).map((_, cIdx) => (
                        <td
                          key={cIdx}
                          className="py-2 px-2.5 max-w-[140px] truncate border-r border-slate-100 last:border-r-0"
                        >
                          {row[cIdx] ? row[cIdx] : <span className="text-slate-300">—</span>}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
