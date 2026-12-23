"use client";

import React, { useState } from "react";
import { cn } from "@/lib/utils/cn";
import {
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Plus,
  X,
} from "lucide-react";
import {
  SEYALPRO_ENTITY_FIELDS,
  type ImportChannel,
  type SheetMappingConfig,
  type SmartFallbackConfig,
} from "@/lib/smart-import/types";
import { isFieldSatisfiedByFallback } from "@/lib/smart-import/aiMapper";

interface TargetFieldMapperProps {
  config: SheetMappingConfig;
  channel: ImportChannel;
  onAssignField: (
    targetFieldKey: string,
    sourceColumn: string,
    secondarySourceColumn?: string
  ) => void;
  onToggleFallback: (patch: Partial<SmartFallbackConfig>) => void;
}

const COMBINABLE_FIELDS = new Set(["address", "notes", "customer_address"]);

export function TargetFieldMapper({
  config,
  channel,
  onAssignField,
  onToggleFallback,
}: TargetFieldMapperProps) {
  const [showOptional, setShowOptional] = useState(false);
  const [expandedCombineField, setExpandedCombineField] = useState<string | null>(null);

  const allFields = (SEYALPRO_ENTITY_FIELDS[config.entityType] || []).filter((f) => {
    // Only show B2C-specific customer fields in B2C mode (or if already matched)
    if (
      config.entityType === "customers" &&
      (f.key === "flat_no" || f.key === "area_zone" || f.key === "empty_jars_held") &&
      channel !== "b2c"
    ) {
      return config.mappings.some((m) => m.targetField === f.key);
    }
    return true;
  });

  const requiredFields = allFields.filter((f) => f.required);
  const optionalFields = allFields.filter((f) => !f.required);

  // Build map: targetFieldKey -> mapping entry
  const mappingByTarget = new Map(
    config.mappings
      .filter((m) => m.targetField && m.targetField !== "__ignore__")
      .map((m) => [m.targetField, m])
  );

  const assignedCounts = new Map<string, number>();
  for (const m of config.mappings) {
    if (m.targetField && m.targetField !== "__ignore__") {
      assignedCounts.set(m.targetField, (assignedCounts.get(m.targetField) || 0) + 1);
    }
  }

  // Format spreadsheet column option with sample preview values
  const formatColOption = (sourceColumn: string, sampleValues: string[]) => {
    const cleanSamples = sampleValues.filter(Boolean).slice(0, 2).join(", ");
    return cleanSamples ? `${sourceColumn}  —  e.g. "${cleanSamples}"` : sourceColumn;
  };

  const mappedOptionalCount = optionalFields.filter((f) => mappingByTarget.has(f.key)).length;
  const fallbacks = config.fallbacks || {};

  const renderFallbackOption = (fieldKey: string) => {
    if (
      (config.entityType === "invoices" || config.entityType === "returns") &&
      fieldKey === "invoice_number"
    ) {
      const checked = Boolean(fallbacks.autoGenerateInvoiceNo);
      return (
        <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onToggleFallback({ autoGenerateInvoiceNo: e.target.checked })}
            className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
          />
          <Sparkles size={12} />
          <span>No Bill No column? Auto-generate (IMP-001, IMP-002…)</span>
        </label>
      );
    }

    if (
      (config.entityType === "invoices" ||
        config.entityType === "returns" ||
        config.entityType === "payments") &&
      fieldKey === "customer_name"
    ) {
      const checked = Boolean(fallbacks.defaultWalkInCustomer);
      return (
        <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) =>
              onToggleFallback({
                defaultWalkInCustomer: e.target.checked,
                defaultCustomerName: fallbacks.defaultCustomerName || "Walk-in Customer",
              })
            }
            className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
          />
          <Sparkles size={12} />
          <span>No Customer column? Use &ldquo;Walk-in Customer&rdquo;</span>
        </label>
      );
    }

    if (config.entityType === "invoices" && fieldKey === "total_amount") {
      const hasQtyAndRate = assignedCounts.has("quantity") && assignedCounts.has("unit_price");
      if (!hasQtyAndRate) return null;
      const checked = Boolean(fallbacks.autoComputeTotalFromQtyRate);
      return (
        <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onToggleFallback({ autoComputeTotalFromQtyRate: e.target.checked })}
            className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
          />
          <Sparkles size={12} />
          <span>Calculate Total automatically from Qty × Rate</span>
        </label>
      );
    }

    if (config.entityType === "expenses" && fieldKey === "name") {
      const hasCatOrNote = assignedCounts.has("category") || assignedCounts.has("notes");
      if (!hasCatOrNote) return null;
      const checked = Boolean(fallbacks.expenseFallbackNameFromCategory);
      return (
        <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) =>
              onToggleFallback({ expenseFallbackNameFromCategory: e.target.checked })
            }
            className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
          />
          <Sparkles size={12} />
          <span>Use Category / Notes as expense name when missing</span>
        </label>
      );
    }

    return null;
  };

  const renderFieldRow = (field: (typeof allFields)[number]) => {
    const mapped = mappingByTarget.get(field.key);
    const satisfiedByFallback = isFieldSatisfiedByFallback(
      config.entityType,
      field.key,
      assignedCounts,
      config.fallbacks
    );
    const isOk = Boolean(mapped) || satisfiedByFallback;
    const isMissingReq = field.required && !isOk;
    const canCombine = COMBINABLE_FIELDS.has(field.key) && Boolean(mapped);
    const showCombinePicker =
      canCombine && (Boolean(mapped?.secondarySourceColumn) || expandedCombineField === field.key);

    return (
      <div
        key={field.key}
        className={cn(
          "rounded-2xl border p-3.5 transition-all",
          isMissingReq
            ? "border-rose-300 bg-rose-50/40"
            : isOk
              ? "border-emerald-200 bg-emerald-50/20"
              : "border-slate-200 bg-white"
        )}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          {/* Left: CounterCub Field Label */}
          <div className="sm:w-[44%] min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {isOk ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              ) : isMissingReq ? (
                <AlertCircle size={15} className="text-rose-600 shrink-0" />
              ) : (
                <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0 ml-1 mr-1" />
              )}
              <span className="text-xs font-extrabold text-[#0F172A]">{field.label}</span>
              {field.required ? (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase bg-rose-100 text-rose-700">
                  Required
                </span>
              ) : (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-slate-100 text-slate-500">
                  Optional
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#64748B] mt-0.5 pl-5">{field.description}</p>
          </div>

          {/* Right: Dropdown of Client's Spreadsheet Columns */}
          <div className="sm:w-[56%] min-w-0">
            <select
              value={mapped?.sourceColumn || ""}
              onChange={(e) => {
                onAssignField(field.key, e.target.value, mapped?.secondarySourceColumn);
                // Clear fallback checkbox if the user explicitly picks a column
                if (e.target.value) {
                  if (field.key === "invoice_number" && fallbacks.autoGenerateInvoiceNo) {
                    onToggleFallback({ autoGenerateInvoiceNo: false });
                  }
                  if (field.key === "customer_name" && fallbacks.defaultWalkInCustomer) {
                    onToggleFallback({ defaultWalkInCustomer: false });
                  }
                }
              }}
              aria-label={`Select spreadsheet column for ${field.label}`}
              className={cn(
                "w-full px-3 py-2 rounded-xl border text-xs font-bold bg-white transition focus:outline-none focus:ring-2 focus:ring-blue-500",
                mapped
                  ? "border-emerald-300 text-[#0F172A]"
                  : isMissingReq
                    ? "border-rose-300 text-rose-900"
                    : "border-slate-200 text-slate-600"
              )}
            >
              <option value="">
                {satisfiedByFallback
                  ? "Using automatic fallback below (or pick a column)"
                  : field.required
                    ? "-- Choose a column from your file --"
                    : "-- Skip / Not in my file --"}
              </option>
              {config.mappings.map((col) => (
                <option key={col.sourceColumn} value={col.sourceColumn}>
                  {formatColOption(col.sourceColumn, col.sampleValues)}
                </option>
              ))}
            </select>

            {/* Sample chip for quick visual confirmation */}
            {mapped && mapped.sampleValues.length > 0 && (
              <div className="flex items-center justify-between gap-2 mt-1.5 flex-wrap">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[10px] font-bold text-slate-400">Preview:</span>
                  {mapped.sampleValues.slice(0, 2).map((sv, idx) => (
                    <span
                      key={idx}
                      className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold max-w-[140px] truncate"
                    >
                      {sv}
                    </span>
                  ))}
                </div>
                {canCombine && !showCombinePicker && (
                  <button
                    type="button"
                    onClick={() => setExpandedCombineField(field.key)}
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-blue-700 hover:underline cursor-pointer"
                  >
                    <Plus size={11} />
                    <span>Combine 2nd column</span>
                  </button>
                )}
              </div>
            )}

            {/* Optional 2nd column merge (e.g. Flat No + Area -> Address) */}
            {showCombinePicker && mapped && (
              <div className="mt-2 flex items-center gap-2">
                <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">+ Also append:</span>
                <select
                  value={mapped.secondarySourceColumn || ""}
                  onChange={(e) =>
                    onAssignField(field.key, mapped.sourceColumn, e.target.value || undefined)
                  }
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50/40 text-[11px] font-bold text-[#0F172A]"
                >
                  <option value="">None</option>
                  {config.mappings
                    .filter((c) => c.sourceColumn !== mapped.sourceColumn)
                    .map((col) => (
                      <option key={col.sourceColumn} value={col.sourceColumn}>
                        {formatColOption(col.sourceColumn, col.sampleValues)}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    onAssignField(field.key, mapped.sourceColumn, undefined);
                    setExpandedCombineField(null);
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Remove combined column"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {/* Smart fallback checkbox for common missing Excel/Khata fields */}
            {!mapped && renderFallbackOption(field.key)}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Required Fields */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
            Required Fields ({requiredFields.length})
          </h3>
          {config.missingRequiredFields.length === 0 ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
              <CheckCircle2 size={11} />
              <span>All required fields ready</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold">
              <AlertCircle size={11} />
              <span>{config.missingRequiredFields.length} left to pick</span>
            </span>
          )}
        </div>
        <div className="space-y-2.5">{requiredFields.map(renderFieldRow)}</div>
      </div>

      {/* Optional Fields (collapsible to keep the screen super clean) */}
      {optionalFields.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={() => setShowOptional((v) => !v)}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-between gap-2 transition cursor-pointer"
          >
            <div className="flex items-center gap-2 text-left">
              <span className="text-xs font-extrabold text-[#0F172A]">
                Optional Details ({mappedOptionalCount} of {optionalFields.length} matched)
              </span>
              <span className="hidden sm:inline text-[11px] text-[#64748B]">
                Extra columns in your file are safely ignored
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 shrink-0">
              <span>{showOptional ? "Hide" : "Customize"}</span>
              {showOptional ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showOptional && (
            <div className="space-y-2">{optionalFields.map(renderFieldRow)}</div>
          )}
        </div>
      )}
    </div>
  );
}
