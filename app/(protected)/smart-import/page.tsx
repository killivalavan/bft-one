/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import { useB2BWorkspace } from "@/lib/hooks/useB2BData";
import { cn } from "@/lib/utils/cn";
import { sanitizeCsvCell } from "@/lib/utils/csv";
import {
  Sparkles,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Trash2,
  RefreshCw,
  Download,
  History,
  ShieldCheck,
  Store,
  RotateCcw,
  Search,
  X,
  Check,
  SlidersHorizontal,
} from "lucide-react";
import {
  DuplicateHandlingStrategy,
  ENTITY_META,
  ImportChannel,
  ImportEntityType,
  ParsedWorkbook,
  SEYALPRO_ENTITY_FIELDS,
  SheetAnalysis,
  SheetMappingConfig,
  SmartFallbackConfig,
  StagedImportRecord,
} from "@/lib/smart-import/types";
import {
  parseUploadedFile,
  rebuildParsedSheetWithHeaderRow,
  createXlsxBytesFromSheets,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/smart-import/fileParser";
import { analyzeWorkbooks } from "@/lib/smart-import/sheetAnalyzer";
import {
  generateDeterministicSheetMapping,
  recomputeMappingDiagnostics,
} from "@/lib/smart-import/aiMapper";
import {
  runValidationAndStaging,
  computeValidationSummary,
  normalizeFlexibleDate,
  parseCurrencyNumber,
} from "@/lib/smart-import/validationEngine";
import {
  CHANNEL_META,
  SMART_IMPORT_SEGMENTS,
  getSegmentById,
  loadSavedMappingMemory,
  saveMappingMemory,
  type SmartImportSegmentDef,
  type SmartImportSegmentId,
} from "@/lib/smart-import/segments";
import { SegmentPicker } from "@/components/smart-import/SegmentPicker";
import { HeaderRowPicker } from "@/components/smart-import/HeaderRowPicker";
import { TargetFieldMapper } from "@/components/smart-import/TargetFieldMapper";
import { LiveRecordPreview } from "@/components/smart-import/LiveRecordPreview";
import { B2B_CUSTOMERS_UPDATED_EVENT } from "@/lib/services/b2bClients";

const WIZARD_STEPS = [
  { step: 1, title: "Pick & Upload", subtitle: "Category + file" },
  { step: 2, title: "Map Fields", subtitle: "Simple dropdowns" },
  { step: 3, title: "Review & Import", subtitle: "Check & confirm" },
  { step: 4, title: "Done", subtitle: "Summary & undo" },
] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildMultiSheetSample() {
  return [
    {
      name: "Sales Invoices",
      rows: [
        ["HISTORICAL SALES REGISTER - SAMPLE MIGRATION"],
        [
          "Ref ID",
          "Bill Date",
          "Client",
          "Mobile",
          "Item Name",
          "Qty",
          "Unit Rate",
          "Unit Cost",
          "Grand Amt",
          "Received",
          "Pending",
          "Mode",
        ],
        [
          "INV-2025-101",
          "12/08/2025",
          "Green Leaf Cafe",
          "9876543210",
          "Artisan Sourdough Loaf",
          10,
          120,
          65,
          "₹1,200",
          "₹1,200",
          "₹0",
          "UPI",
        ],
        [
          "INV-2025-102",
          "14/08/2025",
          "Metro Coffee House",
          "9123456780",
          "Classic Butter Croissant",
          25,
          60,
          30,
          "₹1,500",
          "₹1,000",
          "₹500",
          "UPI",
        ],
      ],
    },
    {
      name: "Customer Directory",
      rows: [
        ["Buyer", "Phone Number", "Billing Address", "GST No"],
        ["Green Leaf Cafe", "+91 98765 43210", "Indiranagar, Bengaluru", "29AABCG1234F1Z5"],
        ["Metro Coffee House", "+91 91234 56780", "Adyar, Chennai", ""],
      ],
    },
    {
      name: "Product Catalog",
      rows: [
        ["Product Name", "Category", "Sale Price", "Making Cost", "UOM", "Current Stock"],
        ["Artisan Sourdough Loaf", "Artisan Breads", 120, 65, "Pcs", 40],
        ["Classic Butter Croissant", "Pastries", 60, 30, "Pcs", 85],
      ],
    },
    {
      name: "Operating Expenses",
      rows: [
        ["Expense Date", "Particulars", "Expense Category", "Total Spend", "Notes"],
        ["10/08/2025", "Bulk Organic Flour & Butter", "Raw Materials", "₹4,500", "Wholesale vendor"],
        ["15/08/2025", "Eco Kraft Delivery Boxes", "Packaging", "₹1,250", "500 boxes"],
      ],
    },
  ];
}

function applySavedMemoryToConfig(
  bizId: string,
  config: SheetMappingConfig
): SheetMappingConfig {
  const memory = loadSavedMappingMemory(bizId, config.entityType);
  if (Object.keys(memory).length === 0) return config;

  const allowedKeys = new Set(
    (SEYALPRO_ENTITY_FIELDS[config.entityType] || []).map((f) => f.key)
  );
  const usedTargets = new Set(
    config.mappings
      .filter((m) => m.targetField && m.targetField !== "__ignore__" && m.confidence >= 90)
      .map((m) => m.targetField)
  );

  let changed = false;
  const updatedMappings = config.mappings.map((m) => {
    if (m.confidence >= 90 || m.targetField === "__ignore__") return m;
    const remembered = memory[m.sourceColumn.trim().toLowerCase()];
    if (remembered && allowedKeys.has(remembered) && !usedTargets.has(remembered)) {
      usedTargets.add(remembered);
      changed = true;
      return {
        ...m,
        targetField: remembered,
        confidence: 95,
        reason: "Remembered from your previous import",
      };
    }
    return m;
  });

  return changed
    ? recomputeMappingDiagnostics({ ...config, mappings: updatedMappings })
    : config;
}

export default function SmartImportPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const bizId = business?.id || "default";
  const storeName = business?.name || "Connected Store";

  const isBillingEnabled = Boolean(isModuleEnabled?.("billing"));
  const isBakerEnabled = Boolean(isModuleEnabled?.("baker_mode"));
  const isB2CEnabled = Boolean(isModuleEnabled?.("b2c_mode"));

  const availableChannels = useMemo<ImportChannel[]>(() => {
    const list: ImportChannel[] = [];
    if (isBillingEnabled) list.push("pos");
    if (isBakerEnabled) list.push("b2b");
    if (isB2CEnabled) list.push("b2c");
    return list.length > 0 ? list : ["b2b"];
  }, [isBillingEnabled, isBakerEnabled, isB2CEnabled]);

  const urlChannel = searchParams?.get("channel");
  const urlSegment = searchParams?.get("segment");

  const [targetChannel, setTargetChannel] = useState<ImportChannel>(() => {
    if (urlChannel === "pos" || urlChannel === "b2b" || urlChannel === "b2c") return urlChannel;
    if (pathname?.startsWith("/b2b")) return "b2b";
    return "b2b";
  });

  // Align channel once tenant modules resolve if URL didn't force one
  useEffect(() => {
    if (urlChannel === "pos" || urlChannel === "b2b" || urlChannel === "b2c") {
      setTargetChannel(urlChannel);
      return;
    }
    if (pathname?.startsWith("/b2b") && isBakerEnabled) {
      setTargetChannel("b2b");
      return;
    }
    if (!availableChannels.includes(targetChannel)) {
      setTargetChannel(availableChannels[0]);
    }
  }, [urlChannel, pathname, isBakerEnabled, availableChannels, targetChannel]);

  const [selectedSegmentId, setSelectedSegmentId] = useState<SmartImportSegmentId>(() => {
    const matched = getSegmentById(urlSegment);
    return matched ? matched.id : "products";
  });

  useEffect(() => {
    const matched = getSegmentById(urlSegment);
    if (matched) setSelectedSegmentId(matched.id);
  }, [urlSegment]);

  // Existing store data for duplicate detection (B2B snapshot)
  const { data: cloudWorkspace } = useB2BWorkspace(bizId);

  // Top-level tab: "wizard" | "history"
  const [activeTab, setActiveTab] = useState<"wizard" | "history">("wizard");

  // 4-step wizard
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1 state
  const [importName, setImportName] = useState<string>(
    `Smart Import – ${new Date().toLocaleDateString("en-IN")}`
  );
  const [workbooks, setWorkbooks] = useState<ParsedWorkbook[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);

  // Step 2 state
  const [sheetAnalyses, setSheetAnalyses] = useState<SheetAnalysis[]>([]);
  const [mappingConfigs, setMappingConfigs] = useState<SheetMappingConfig[]>([]);
  const [selectedMappingSheetKey, setSelectedMappingSheetKey] = useState<string>("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStatus, setAnalyzeStatus] = useState<string>("");
  const [autoMappedNotice, setAutoMappedNotice] = useState(false);

  // Step 3 state (Review & Confirm)
  const [stagedRecords, setStagedRecords] = useState<StagedImportRecord[]>([]);
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateHandlingStrategy>("skip");
  const [validationFilter, setValidationFilter] = useState<
    "all" | "valid" | "duplicates" | "invalid"
  >("all");
  const [validationSearch, setValidationSearch] = useState("");
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, any>>({});
  const [userConfirmed, setUserConfirmed] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  // Step 4 state
  const [completedJob, setCompletedJob] = useState<any | null>(null);

  // History state
  const [historyJobs, setHistoryJobs] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedHistoryJob, setSelectedHistoryJob] = useState<any | null>(null);
  const [rollingBackJobId, setRollingBackJobId] = useState<string | null>(null);

  const selectedSegment =
    getSegmentById(selectedSegmentId) || SMART_IMPORT_SEGMENTS[0];

  const fetchImportHistory = useCallback(async () => {
    if (!bizId || bizId === "default") return;
    setHistoryLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/smart-import/history?business_id=${bizId}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setHistoryJobs(data.jobs || []);
      }
    } catch (err) {
      console.warn("Failed to load import history:", err);
    } finally {
      setHistoryLoading(false);
    }
  }, [bizId]);

  useEffect(() => {
    fetchImportHistory();
  }, [fetchImportHistory]);

  // Download segment-specific Excel template
  const handleDownloadTemplate = (seg: SmartImportSegmentDef) => {
    const sheets =
      seg.id === "workbook"
        ? buildMultiSheetSample()
        : [{ name: seg.templateSheetName, rows: seg.templateRows }];
    const xlsxBytes = createXlsxBytesFromSheets(sheets);
    const blob = new Blob([xlsxBytes as unknown as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = seg.templateFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Load sample workbook for quick testing
  const handleLoadSample = async () => {
    setIsParsing(true);
    try {
      const sheets =
        selectedSegment.id === "workbook"
          ? buildMultiSheetSample()
          : [{ name: selectedSegment.templateSheetName, rows: selectedSegment.templateRows }];
      const xlsxBytes = createXlsxBytesFromSheets(sheets);
      const parsed = await parseUploadedFile(
        selectedSegment.templateFileName,
        xlsxBytes.byteLength,
        xlsxBytes
      );
      setWorkbooks([parsed]);
      setImportName(`${selectedSegment.shortTitle} Import – ${new Date().toLocaleDateString("en-IN")}`);
      toast({
        title: "Sample File Loaded",
        description: `Ready to test "${selectedSegment.shortTitle}". Click Map & Continue.`,
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Error Loading Sample",
        description: err?.message || "Could not create sample file.",
        variant: "error",
      });
    } finally {
      setIsParsing(false);
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsParsing(true);
    const newlyParsed: ParsedWorkbook[] = [];

    try {
      for (const file of files) {
        if (file.size > MAX_FILE_SIZE_BYTES) {
          toast({
            title: "File Too Large",
            description: `"${file.name}" exceeds the 15 MB limit.`,
            variant: "error",
          });
          continue;
        }
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const parsed = await parseUploadedFile(file.name, file.size, bytes);
        if (parsed.sheets.length === 0 || parsed.sheets.every((s) => s.rows.length === 0)) {
          toast({
            title: "Empty Spreadsheet",
            description: `"${file.name}" has no data rows to import.`,
            variant: "error",
          });
          continue;
        }
        newlyParsed.push(parsed);
      }

      if (newlyParsed.length > 0) {
        setWorkbooks((prev) => {
          const existingNames = new Set(newlyParsed.map((n) => n.fileName.toLowerCase()));
          return [...prev.filter((p) => !existingNames.has(p.fileName.toLowerCase())), ...newlyParsed];
        });
        setImportName(`${selectedSegment.shortTitle} Import – ${new Date().toLocaleDateString("en-IN")}`);
        toast({
          title: "File Ready",
          description: `Read ${newlyParsed.length} file${newlyParsed.length === 1 ? "" : "s"} successfully.`,
          variant: "success",
        });
      }
    } catch (err: any) {
      toast({
        title: "Could Not Read File",
        description: err?.message || "Please upload a valid .xlsx, .xls, or .csv file.",
        variant: "error",
      });
    } finally {
      setIsParsing(false);
    }
  };

  const buildExistingSnapshot = useCallback(
    () => ({
      invoices: targetChannel === "b2b" ? cloudWorkspace?.invoices || [] : [],
      products: targetChannel === "b2b" ? cloudWorkspace?.products || [] : [],
      customers: targetChannel === "b2b" ? cloudWorkspace?.stores || [] : [],
      payments: targetChannel === "b2b" ? cloudWorkspace?.payments || [] : [],
      expenses: targetChannel === "b2b" ? cloudWorkspace?.expenses || [] : [],
    }),
    [targetChannel, cloudWorkspace]
  );

  // Step 1 -> Step 2 (or straight to Step 3 when all required fields match cleanly)
  const handleAnalyzeAndMap = async () => {
    if (workbooks.length === 0) {
      toast({
        title: "Upload Required",
        description: "Please upload at least one Excel or CSV file first.",
        variant: "error",
      });
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeStatus("Reading your columns and matching them to CounterCub fields...");

    try {
      const forcedEntity = selectedSegment.entityType;
      const analyses = analyzeWorkbooks(workbooks).map((a) =>
        forcedEntity
          ? { ...a, detectedEntity: forcedEntity, entityConfidence: 100 }
          : a
      );
      setSheetAnalyses(analyses);

      const activeAnalyses = analyses.filter((a) => a.includeInImport);
      if (activeAnalyses.length === 0) {
        toast({
          title: "No Data Rows Found",
          description: "Your uploaded sheets appear to be empty.",
          variant: "error",
        });
        return;
      }

      // 1. Deterministic + saved mapping memory
      let configs = analyses.map((a) =>
        applySavedMemoryToConfig(bizId, generateDeterministicSheetMapping(a, a.detectedEntity))
      );
      setMappingConfigs(configs);
      setSelectedMappingSheetKey(activeAnalyses[0].sheetKey);

      // 2. Optional server-side AI refinement when any required field is missing
      const needsAi = configs.some(
        (c) => c.includeInImport && c.missingRequiredFields.length > 0
      );
      if (needsAi) {
        setAnalyzeStatus("Asking CounterCub AI to match remaining columns...");
        try {
          const headers = await getAuthHeaders();
          const res = await fetch("/api/smart-import/analyze", {
            method: "POST",
            headers,
            body: JSON.stringify({
              business_id: bizId,
              sheets: activeAnalyses.map((analysis) => ({
                analysis,
                entityTypeOverride: analysis.detectedEntity,
              })),
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.mappingConfigs) && data.mappingConfigs.length > 0) {
              const aiByKey = new Map<string, SheetMappingConfig>(
                data.mappingConfigs.map((mc: SheetMappingConfig) => [mc.sheetKey, mc])
              );
              configs = configs.map((cfg) => aiByKey.get(cfg.sheetKey) || cfg);
              setMappingConfigs(configs);
            }
          }
        } catch {
          // Graceful fallback to deterministic mappings
        }
      }

      // 3. Check if any active sheet is missing a required field
      const activeConfigs = configs.filter((c) => c.includeInImport);
      const missingSheet = activeConfigs.find((c) => c.missingRequiredFields.length > 0);

      if (missingSheet) {
        setSelectedMappingSheetKey(missingSheet.sheetKey);
        setAutoMappedNotice(false);
        setCurrentStep(2);
        return;
      }

      // Clean match! Stage and jump straight to Step 3 (Review & Import)
      const { stagedRecords: staged } = runValidationAndStaging(
        workbooks,
        configs,
        buildExistingSnapshot(),
        duplicateStrategy
      );
      setStagedRecords(staged);
      setValidationFilter("all");
      setAutoMappedNotice(true);
      setCurrentStep(3);
      toast({
        title: "Columns Matched Automatically",
        description: "Review your rows below and click Import Now, or adjust mapping anytime.",
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Analysis Error",
        description: err?.message || "Could not analyze your spreadsheet.",
        variant: "error",
      });
    } finally {
      setIsAnalyzing(false);
      setAnalyzeStatus("");
    }
  };

  // Update a Target Field -> Source Column mapping (CounterCub-field-first)
  const handleAssignTargetField = (
    sheetKey: string,
    targetFieldKey: string,
    sourceColumn: string,
    secondarySourceColumn?: string
  ) => {
    setMappingConfigs((prev) =>
      prev.map((cfg) => {
        if (cfg.sheetKey !== sheetKey) return cfg;
        const updatedMappings = cfg.mappings.map((m) => {
          // Clear any other column that was pointing to this targetFieldKey
          const shouldClear =
            m.targetField === targetFieldKey && m.sourceColumn !== sourceColumn;
          if (sourceColumn && m.sourceColumn === sourceColumn) {
            return {
              ...m,
              targetField: targetFieldKey,
              secondarySourceColumn,
              confidence: 100,
              reason: "Mapped by you",
            };
          }
          if (shouldClear) {
            return {
              ...m,
              targetField: "",
              secondarySourceColumn: undefined,
              confidence: 0,
              reason: "Unmapped",
            };
          }
          return m;
        });
        return recomputeMappingDiagnostics({
          ...cfg,
          mappings: updatedMappings,
        });
      })
    );
  };

  // Toggle smart fallback rule (Auto-generate Bill No, Walk-in Customer, Qty * Rate, etc.)
  const handleToggleFallback = (
    sheetKey: string,
    patch: Partial<SmartFallbackConfig>
  ) => {
    setMappingConfigs((prev) =>
      prev.map((cfg) => {
        if (cfg.sheetKey !== sheetKey) return cfg;
        return recomputeMappingDiagnostics({
          ...cfg,
          fallbacks: { ...(cfg.fallbacks || {}), ...patch },
        });
      })
    );
  };

  // Change header row for a sheet (for messy Excel files with banner rows)
  const handleChangeHeaderRow = (sheetKey: string, headerRowIndex1Based: number) => {
    const [fileId, ...nameParts] = sheetKey.split("::");
    const sheetName = nameParts.join("::");

    const nextWorkbooks = workbooks.map((wb) => {
      if (wb.fileId !== fileId) return wb;
      return {
        ...wb,
        sheets: wb.sheets.map((sh) =>
          sh.sheetName === sheetName
            ? rebuildParsedSheetWithHeaderRow(sh, headerRowIndex1Based)
            : sh
        ),
      };
    });
    setWorkbooks(nextWorkbooks);

    const existingConfig = mappingConfigs.find((c) => c.sheetKey === sheetKey);
    const nextAnalyses = analyzeWorkbooks(nextWorkbooks).map((a) => {
      if (a.sheetKey === sheetKey && existingConfig) {
        return { ...a, detectedEntity: existingConfig.entityType };
      }
      const prevA = sheetAnalyses.find((p) => p.sheetKey === a.sheetKey);
      return prevA ? { ...a, detectedEntity: prevA.detectedEntity, includeInImport: prevA.includeInImport } : a;
    });
    setSheetAnalyses(nextAnalyses);

    const targetAnalysis = nextAnalyses.find((a) => a.sheetKey === sheetKey);
    if (targetAnalysis) {
      const remapped = applySavedMemoryToConfig(
        bizId,
        generateDeterministicSheetMapping(targetAnalysis, targetAnalysis.detectedEntity)
      );
      setMappingConfigs((prev) =>
        prev.map((c) => (c.sheetKey === sheetKey ? remapped : c))
      );
    }

    toast({
      title: `Using Row ${headerRowIndex1Based} as Headers`,
      description: "Columns refreshed from your selected row.",
      variant: "success",
    });
  };

  // Change entity type for a tab in Multi-Sheet Workbook mode
  const handleChangeSheetEntity = (sheetKey: string, newEntity: ImportEntityType) => {
    setSheetAnalyses((prev) =>
      prev.map((a) => (a.sheetKey === sheetKey ? { ...a, detectedEntity: newEntity } : a))
    );
    const targetAnalysis = sheetAnalyses.find((a) => a.sheetKey === sheetKey);
    if (targetAnalysis) {
      const remapped = applySavedMemoryToConfig(
        bizId,
        generateDeterministicSheetMapping(
          { ...targetAnalysis, detectedEntity: newEntity },
          newEntity
        )
      );
      setMappingConfigs((prev) =>
        prev.map((c) => (c.sheetKey === sheetKey ? remapped : c))
      );
    }
  };

  const handleToggleIncludeSheet = (sheetKey: string) => {
    const activeCount = mappingConfigs.filter((c) => c.includeInImport).length;
    const target = mappingConfigs.find((c) => c.sheetKey === sheetKey);
    if (target?.includeInImport && activeCount <= 1) {
      toast({
        title: "Keep at least one tab",
        description: "At least one sheet must be selected to import.",
        variant: "warning",
      });
      return;
    }
    setMappingConfigs((prev) =>
      prev.map((c) =>
        c.sheetKey === sheetKey ? { ...c, includeInImport: !c.includeInImport } : c
      )
    );
  };

  // Step 2 -> Step 3 (Validate & Preview)
  const handleProceedToReview = () => {
    const activeConfigs = mappingConfigs.filter((c) => c.includeInImport);
    const missing = activeConfigs.find((c) => c.missingRequiredFields.length > 0);
    if (missing) {
      setSelectedMappingSheetKey(missing.sheetKey);
      toast({
        title: "Almost there",
        description: `Please map: ${missing.missingRequiredFields.join(", ")} (or enable the auto-fill checkbox).`,
        variant: "error",
      });
      return;
    }

    // Save mapping choices for future recurring imports
    for (const cfg of activeConfigs) {
      saveMappingMemory(bizId, cfg.entityType, cfg.mappings);
    }

    const { stagedRecords: staged } = runValidationAndStaging(
      workbooks,
      mappingConfigs,
      buildExistingSnapshot(),
      duplicateStrategy
    );
    setStagedRecords(staged);
    setValidationFilter("all");
    setAutoMappedNotice(false);
    setCurrentStep(3);
  };

  const handleDuplicateStrategyChange = (strategy: DuplicateHandlingStrategy) => {
    setDuplicateStrategy(strategy);
    setStagedRecords((prev) =>
      prev.map((rec) => {
        if (rec.status === "invalid") return { ...rec, action: "skip" };
        if (rec.duplicateStatus !== "unique") {
          return {
            ...rec,
            action:
              strategy === "skip" ? "skip" : strategy === "merge" ? "merge" : "import",
          };
        }
        return rec;
      })
    );
  };

  const handleSaveInlineEdit = (recId: string) => {
    setStagedRecords((prev) =>
      prev.map((rec) => {
        if (rec.id !== recId) return rec;
        const nextNorm = { ...rec.normalized, ...editDraft };
        const remainingIssues = rec.issues.filter((iss) => {
          if (iss.code === "MISSING_REQUIRED") {
            const val = nextNorm[iss.field];
            return val === undefined || val === null || String(val).trim() === "";
          }
          if (iss.code === "INVALID_DATE") {
            const parsed = normalizeFlexibleDate(nextNorm[iss.field]);
            if (parsed.isValid && parsed.iso) {
              nextNorm[iss.field] = parsed.iso;
              return false;
            }
            return true;
          }
          if (iss.code === "INVALID_NUMBER") {
            const parsed = parseCurrencyNumber(nextNorm[iss.field]);
            if (parsed.isValid && parsed.value !== null) {
              nextNorm[iss.field] = parsed.value;
              return false;
            }
            return true;
          }
          return true;
        });

        const hasErr = remainingIssues.some((i) => i.severity === "error");
        const hasWarn = remainingIssues.some((i) => i.severity === "warning");
        return {
          ...rec,
          normalized: nextNorm,
          issues: remainingIssues,
          status: hasErr ? "invalid" : hasWarn ? "warning" : "valid",
          action: hasErr ? "skip" : rec.action === "skip" ? "import" : rec.action,
        };
      })
    );
    setEditingRowId(null);
    setEditDraft({});
    toast({ title: "Row Updated", variant: "success" });
  };

  const handleSkipAllInvalid = () => {
    setStagedRecords((prev) =>
      prev.map((r) => (r.status === "invalid" ? { ...r, action: "skip" } : r))
    );
    toast({ title: "Invalid rows marked as skipped", variant: "success" });
  };

  const handleExportErrorReport = () => {
    const allIssues = stagedRecords.flatMap((r) => r.issues);
    if (allIssues.length === 0) {
      toast({ title: "No issues to export" });
      return;
    }
    let csv = "\uFEFFFile,Sheet,Row,Category,Field,Severity,Message\n";
    for (const iss of allIssues) {
      csv += `${sanitizeCsvCell(iss.fileName)},${sanitizeCsvCell(iss.sheetName)},${iss.rowNumber},${sanitizeCsvCell(iss.entityType)},${sanitizeCsvCell(iss.field)},${sanitizeCsvCell(iss.severity)},${sanitizeCsvCell(iss.message)}\n`;
    }
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `CounterCub_Import_Issues_${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const validationSummary = useMemo(() => {
    const allIssues = stagedRecords.flatMap((r) => r.issues);
    return computeValidationSummary(stagedRecords, allIssues);
  }, [stagedRecords]);

  const actionableCount = useMemo(
    () =>
      stagedRecords.filter(
        (r) => (r.action === "import" || r.action === "merge") && r.status !== "invalid"
      ).length,
    [stagedRecords]
  );

  const filteredStagedRecords = useMemo(() => {
    return stagedRecords.filter((rec) => {
      if (validationFilter === "valid" && rec.status === "invalid") return false;
      if (validationFilter === "duplicates" && rec.duplicateStatus === "unique") return false;
      if (validationFilter === "invalid" && rec.status !== "invalid") return false;
      if (validationSearch.trim()) {
        const q = validationSearch.toLowerCase();
        const text = JSON.stringify(rec.normalized).toLowerCase();
        if (!text.includes(q) && !rec.sheetName.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [stagedRecords, validationFilter, validationSearch]);

  // Execute Import
  const handleExecuteImport = async () => {
    if (!userConfirmed) {
      toast({
        title: "Please Confirm",
        description: "Check the confirmation box to start importing.",
        variant: "error",
      });
      return;
    }
    if (actionableCount === 0) {
      toast({
        title: "No Valid Rows",
        description: "There are no rows ready to import.",
        variant: "error",
      });
      return;
    }

    setIsImporting(true);
    try {
      const headers = await getAuthHeaders();
      const filesPayload = workbooks.map((wb) => ({
        fileName: wb.fileName,
        fileSize: wb.fileSize,
        fileType: wb.fileType,
        sheetCount: wb.sheets.length,
        rowCount: wb.sheets.reduce((s, sh) => s + sh.rows.length, 0),
        detectedCategories: sheetAnalyses
          .filter((a) => a.fileId === wb.fileId)
          .map((a) => a.detectedEntity),
      }));

      const res = await fetch("/api/smart-import/execute", {
        method: "POST",
        headers,
        body: JSON.stringify({
          business_id: bizId,
          userConfirmed: true,
          importName,
          sourceSoftware: "excel_sheets",
          targetChannel,
          duplicateStrategy,
          files: filesPayload,
          mappingConfigs,
          records: stagedRecords,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Import failed on server.");
      }

      // Sync client caches for B2B immediately
      if (
        typeof window !== "undefined" &&
        bizId !== "default" &&
        targetChannel === "b2b" &&
        data.workspaceDelta
      ) {
        try {
          const delta = data.workspaceDelta;
          if (Array.isArray(delta.stores) && delta.stores.length > 0) {
            const existingCusts = JSON.parse(
              localStorage.getItem(`bftone_customers_${bizId}`) || "[]"
            );
            const map = new Map<string, any>();
            existingCusts.forEach((c: any) => map.set(String(c.name || c.id).toLowerCase(), c));
            delta.stores.forEach((c: any) => map.set(String(c.name || c.id).toLowerCase(), c));
            const mergedClients = Array.from(map.values());
            localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(mergedClients));
            window.dispatchEvent(
              new CustomEvent(B2B_CUSTOMERS_UPDATED_EVENT, {
                detail: { clients: mergedClients },
              })
            );
          }
        } catch {}
      }

      // Invalidate caches across all channels
      queryClient.invalidateQueries({ queryKey: ["b2b", bizId] });
      queryClient.invalidateQueries({ queryKey: ["b2c", bizId] });
      queryClient.invalidateQueries({ queryKey: ["pos-catalog", bizId] });
      queryClient.invalidateQueries({ queryKey: ["customer-directory", bizId] });
      queryClient.invalidateQueries({ queryKey: ["invoices", bizId] });

      setCompletedJob(data.job);
      setCurrentStep(4);
      fetchImportHistory();

      toast({
        title: "Import Complete!",
        description: `Added ${data.job.imported_count} records into ${CHANNEL_META[targetChannel].label}.`,
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Import Error",
        description: err?.message || "Could not complete the data import.",
        variant: "error",
      });
    } finally {
      setIsImporting(false);
    }
  };

  // Safe Rollback
  const handleRollbackJob = async (job: any) => {
    const ok = await confirm({
      title: `Roll Back "${job.import_name}"?`,
      description:
        "Unmodified records added by this import will be safely removed. Modified invoices are preserved.",
      confirmLabel: "Roll Back Import",
      variant: "danger",
    });
    if (!ok) return;

    setRollingBackJobId(job.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/smart-import/rollback", {
        method: "POST",
        headers,
        body: JSON.stringify({ business_id: bizId, jobId: job.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Rollback failed");
      }

      queryClient.invalidateQueries({ queryKey: ["b2b", bizId] });
      queryClient.invalidateQueries({ queryKey: ["b2c", bizId] });
      queryClient.invalidateQueries({ queryKey: ["pos-catalog", bizId] });
      queryClient.invalidateQueries({ queryKey: ["customer-directory", bizId] });
      queryClient.invalidateQueries({ queryKey: ["invoices", bizId] });

      await fetchImportHistory();
      setSelectedHistoryJob(null);
      if (completedJob?.id === job.id) {
        setCompletedJob({ ...completedJob, status: "rolled_back" });
      }
      toast({ title: "Import Rolled Back", variant: "success" });
    } catch (err: any) {
      toast({
        title: "Rollback Failed",
        description: err?.message || "Could not roll back this import.",
        variant: "error",
      });
    } finally {
      setRollingBackJobId(null);
    }
  };

  const handleResetWizard = () => {
    setWorkbooks([]);
    setSheetAnalyses([]);
    setMappingConfigs([]);
    setStagedRecords([]);
    setUserConfirmed(false);
    setCompletedJob(null);
    setAutoMappedNotice(false);
    setCurrentStep(1);
    setActiveTab("wizard");
  };

  const activeMappingConfig = useMemo(
    () =>
      mappingConfigs.find((c) => c.sheetKey === selectedMappingSheetKey) ||
      mappingConfigs.find((c) => c.includeInImport) ||
      mappingConfigs[0],
    [mappingConfigs, selectedMappingSheetKey]
  );

  const activeParsedSheet = useMemo(() => {
    if (!activeMappingConfig) return null;
    for (const wb of workbooks) {
      for (const sh of wb.sheets) {
        if (`${wb.fileId}::${sh.sheetName}` === activeMappingConfig.sheetKey) {
          return sh;
        }
      }
    }
    return null;
  }, [workbooks, activeMappingConfig]);

  const destMeta =
    selectedSegment.channelMeta[targetChannel] || {
      destHref: CHANNEL_META[targetChannel].homeHref,
      destLabel: `Open ${CHANNEL_META[targetChannel].label}`,
    };

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-5">
      {/* ==================================================================== */}
      {/* TOP HEADER BAR                                                       */}
      {/* ==================================================================== */}
      <div className="bg-white rounded-3xl border border-[#E2E8F0] p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Sparkles size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-xl font-extrabold text-[#0F172A] tracking-tight">
                Smart Import
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Store size={11} />
                <span>{storeName}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                {CHANNEL_META[targetChannel].badge}
              </span>
            </div>
            <p className="text-xs text-[#64748B] mt-1">
              Bring your Excel, Google Sheets, or CSV data into CounterCub in 3 simple steps.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Channel Switcher for multi-mode stores */}
          {availableChannels.length > 1 && activeTab === "wizard" && currentStep === 1 && (
            <div className="p-1 bg-slate-100 rounded-2xl border border-slate-200 flex items-center gap-0.5">
              {availableChannels.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setTargetChannel(ch)}
                  className={cn(
                    "px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer",
                    targetChannel === ch
                      ? "bg-white text-blue-700 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {CHANNEL_META[ch].label}
                </button>
              ))}
            </div>
          )}

          <div className="p-1 bg-slate-100 rounded-2xl border border-slate-200 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab("wizard")}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                activeTab === "wizard"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Upload size={14} />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("history");
                fetchImportHistory();
              }}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                activeTab === "history"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <History size={14} />
              <span>History ({historyJobs.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: 4-STEP IMPORT WIZARD                                          */}
      {/* ==================================================================== */}
      {activeTab === "wizard" && (
        <div className="space-y-5">
          {/* Compact 4-Step Progress Bar */}
          <div className="bg-white rounded-3xl border border-[#E2E8F0] p-3 sm:p-3.5 shadow-xs overflow-x-auto no-scrollbar">
            <div className="flex items-center justify-between min-w-[460px] gap-2">
              {WIZARD_STEPS.map((s, idx) => {
                const isActive = currentStep === s.step;
                const isDone = currentStep > s.step;
                return (
                  <React.Fragment key={s.step}>
                    <button
                      type="button"
                      disabled={s.step > currentStep || currentStep === 4}
                      onClick={() => {
                        if (s.step < currentStep && currentStep < 4) {
                          setCurrentStep(s.step as any);
                        }
                      }}
                      className={cn(
                        "flex items-center gap-2 px-3 py-2 rounded-2xl text-left transition-all",
                        isActive
                          ? "bg-blue-50 border border-blue-200"
                          : isDone && currentStep < 4
                            ? "hover:bg-slate-50 cursor-pointer"
                            : "opacity-55 cursor-not-allowed"
                      )}
                    >
                      <div
                        className={cn(
                          "w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0",
                          isActive
                            ? "bg-blue-600 text-white shadow-2xs"
                            : isDone
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-100 text-slate-500 border border-slate-200"
                        )}
                      >
                        {isDone ? <Check size={14} /> : s.step}
                      </div>
                      <div className="min-w-0">
                        <p
                          className={cn(
                            "text-xs font-extrabold leading-tight whitespace-nowrap",
                            isActive ? "text-blue-700" : "text-[#0F172A]"
                          )}
                        >
                          {s.title}
                        </p>
                        <p className="text-[10px] text-[#64748B] whitespace-nowrap">
                          {s.subtitle}
                        </p>
                      </div>
                    </button>
                    {idx < WIZARD_STEPS.length - 1 && (
                      <div
                        className={cn(
                          "h-0.5 flex-1 min-w-[16px] rounded-full",
                          currentStep > s.step ? "bg-emerald-500" : "bg-slate-200"
                        )}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* ================================================================ */}
          {/* STEP 1: PICK SEGMENT & UPLOAD FILE                               */}
          {/* ================================================================ */}
          {currentStep === 1 && (
            <div className="space-y-5">
              {/* Segment Cards */}
              <div className="bg-white rounded-3xl border border-[#E2E8F0] p-5 shadow-xs">
                <SegmentPicker
                  channel={targetChannel}
                  selectedId={selectedSegmentId}
                  onSelect={(id) => {
                    setSelectedSegmentId(id);
                    const seg = getSegmentById(id);
                    if (seg) {
                      setImportName(
                        `${seg.shortTitle} Import – ${new Date().toLocaleDateString("en-IN")}`
                      );
                    }
                  }}
                  onDownloadTemplate={handleDownloadTemplate}
                />
              </div>

              {/* Upload Zone */}
              <div className="bg-white rounded-3xl border border-[#E2E8F0] p-5 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A]">
                      2. Upload your {selectedSegment.shortTitle} file
                    </h2>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Excel (.xlsx, .xls) or CSV works with any column names — no strict formatting needed.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDownloadTemplate(selectedSegment)}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download size={13} />
                      <span>Template</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadSample}
                      disabled={isParsing}
                      className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles size={13} />
                      <span>Try Sample</span>
                    </button>
                  </div>
                </div>

                {/* Drag & Drop Box */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer.files) handleFilesSelected(e.dataTransfer.files);
                  }}
                  className={cn(
                    "border-2 border-dashed rounded-3xl p-7 text-center transition-all",
                    isDragging
                      ? "border-blue-600 bg-blue-50/60"
                      : "border-slate-300 hover:border-blue-400 bg-slate-50/60"
                  )}
                >
                  <input
                    id="smart-import-file-input"
                    type="file"
                    multiple
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => {
                      if (e.target.files) handleFilesSelected(e.target.files);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                  <div className="w-12 h-12 rounded-2xl bg-blue-600/10 border border-blue-500/20 text-blue-600 flex items-center justify-center mx-auto mb-3">
                    <FileSpreadsheet size={24} />
                  </div>
                  <p className="text-sm font-extrabold text-[#0F172A]">
                    Drop your Excel or CSV file here
                  </p>
                  <p className="text-xs text-[#64748B] mt-1">
                    Supports <strong>.xlsx</strong>, <strong>.xls</strong>, <strong>.csv</strong> (up to 15 MB)
                  </p>
                  <div className="mt-4">
                    <label
                      htmlFor="smart-import-file-input"
                      className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Upload size={14} />
                      <span>{isParsing ? "Reading file..." : "Choose File"}</span>
                    </label>
                  </div>
                </div>

                {/* Uploaded Files List */}
                {workbooks.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {workbooks.map((wb) => {
                      const totalRows = wb.sheets.reduce((s, sh) => s + sh.rows.length, 0);
                      return (
                        <div
                          key={wb.fileId}
                          className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-extrabold text-[10px] uppercase shrink-0">
                              {wb.fileType}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold text-[#0F172A] truncate">
                                {wb.fileName}
                              </p>
                              <p className="text-[11px] text-[#64748B]">
                                {formatBytes(wb.fileSize)} • {wb.sheets.length} tab
                                {wb.sheets.length === 1 ? "" : "s"} •{" "}
                                <strong>{totalRows}</strong> rows detected
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setWorkbooks((prev) => prev.filter((item) => item.fileId !== wb.fileId))
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            title="Remove file"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Continue CTA */}
                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
                    <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                    <span>
                      Imported strictly into <strong>{storeName}</strong> · Safe 1-click rollback anytime
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAnalyzeAndMap}
                    disabled={workbooks.length === 0 || isParsing || isAnalyzing}
                    className={cn(
                      "px-6 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition shadow-sm",
                      workbooks.length > 0 && !isParsing && !isAnalyzing
                        ? "bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                        : "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none"
                    )}
                  >
                    <Sparkles size={14} />
                    <span>Map &amp; Continue</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 2: COUNTERCUB-FIELD-FIRST MAPPING + LIVE PREVIEW            */}
          {/* ================================================================ */}
          {currentStep === 2 && activeMappingConfig && (
            <div className="bg-white rounded-3xl border border-[#E2E8F0] p-5 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A]">
                    Match Your Columns to {ENTITY_META[activeMappingConfig.entityType].label}
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Pick which column from your spreadsheet goes into each CounterCub field. Unmatched columns are safely ignored.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCurrentStep(1)}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft size={14} />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleProceedToReview}
                    className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <span>Review Rows</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>

              {/* Multi-Sheet Tab Selector (only shown when > 1 sheet) */}
              {mappingConfigs.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2 border-b border-slate-200">
                  {mappingConfigs.map((cfg) => {
                    const isSelected = cfg.sheetKey === activeMappingConfig.sheetKey;
                    const hasMissing = cfg.includeInImport && cfg.missingRequiredFields.length > 0;
                    return (
                      <div key={cfg.sheetKey} className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedMappingSheetKey(cfg.sheetKey)}
                          className={cn(
                            "px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer",
                            !cfg.includeInImport
                              ? "bg-slate-100 text-slate-400 line-through"
                              : isSelected
                                ? "bg-blue-600 text-white shadow-2xs"
                                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                          )}
                        >
                          <span>{cfg.sheetName}</span>
                          {hasMissing && (
                            <AlertTriangle
                              size={12}
                              className={isSelected ? "text-amber-300" : "text-rose-600"}
                            />
                          )}
                          {cfg.includeInImport && !hasMissing && (
                            <CheckCircle2
                              size={12}
                              className={isSelected ? "text-emerald-300" : "text-emerald-600"}
                            />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleIncludeSheet(cfg.sheetKey)}
                          className="text-[10px] font-bold text-slate-400 hover:text-slate-700 px-1 cursor-pointer"
                          title={cfg.includeInImport ? "Skip this tab" : "Include this tab"}
                        >
                          {cfg.includeInImport ? "Skip" : "Use"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Entity Override for Multi-Sheet Workbook mode */}
              {selectedSegment.id === "workbook" && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                  <span className="font-bold text-slate-600 shrink-0">
                    This tab (&ldquo;{activeMappingConfig.sheetName}&rdquo;) contains:
                  </span>
                  <select
                    value={activeMappingConfig.entityType}
                    onChange={(e) =>
                      handleChangeSheetEntity(
                        activeMappingConfig.sheetKey,
                        e.target.value as ImportEntityType
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-bold text-[#0F172A]"
                  >
                    {(Object.keys(ENTITY_META) as ImportEntityType[]).map((ek) => (
                      <option key={ek} value={ek}>
                        {ENTITY_META[ek].label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 1-Click Header Row Picker for messy Excel files */}
              {activeParsedSheet && (
                <HeaderRowPicker
                  sheet={activeParsedSheet}
                  onSelectHeaderRow={(rowNum) =>
                    handleChangeHeaderRow(activeMappingConfig.sheetKey, rowNum)
                  }
                />
              )}

              {/* Main 2-Column Layout: Field Mapper (Left) + Live Preview (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-7">
                  <TargetFieldMapper
                    config={activeMappingConfig}
                    channel={targetChannel}
                    onAssignField={(targetFieldKey, sourceColumn, secondaryCol) =>
                      handleAssignTargetField(
                        activeMappingConfig.sheetKey,
                        targetFieldKey,
                        sourceColumn,
                        secondaryCol
                      )
                    }
                    onToggleFallback={(patch) =>
                      handleToggleFallback(activeMappingConfig.sheetKey, patch)
                    }
                  />
                </div>
                <div className="lg:col-span-5">
                  <LiveRecordPreview workbooks={workbooks} config={activeMappingConfig} />
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 3: REVIEW, QUICK-FIX & CONFIRM IMPORT (COMBINED)            */}
          {/* ================================================================ */}
          {currentStep === 3 && (
            <div className="space-y-4">
              {autoMappedNotice && (
                <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <Sparkles size={17} className="text-blue-600 shrink-0" />
                    <p className="text-xs font-bold text-blue-950">
                      All required columns were matched automatically! Glance at the preview below and import when ready.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCurrentStep(2)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-blue-200 text-blue-700 text-xs font-bold hover:bg-blue-100/50 transition shrink-0 cursor-pointer"
                  >
                    <SlidersHorizontal size={13} />
                    <span>Adjust Mapping</span>
                  </button>
                </div>
              )}

              {/* Summary KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                    Ready to Import
                  </p>
                  <p className="text-2xl font-black text-emerald-600 mt-0.5 tabular-nums">
                    {actionableCount}
                  </p>
                </div>
                <div className="bg-white p-3.5 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    Duplicates Found
                  </p>
                  <p className="text-2xl font-black text-amber-600 mt-0.5 tabular-nums">
                    {validationSummary.duplicateCount}
                  </p>
                </div>
                <div className="bg-white p-3.5 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
                    Need Fixing
                  </p>
                  <p className="text-2xl font-black text-rose-600 mt-0.5 tabular-nums">
                    {validationSummary.invalidCount}
                  </p>
                </div>
                <div className="bg-white p-3.5 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    Destination
                  </p>
                  <p className="text-sm font-black text-[#0F172A] mt-1.5 truncate">
                    {CHANNEL_META[targetChannel].label}
                  </p>
                </div>
              </div>

              {/* Combined Table Card */}
              <div className="bg-white rounded-3xl border border-[#E2E8F0] p-5 shadow-xs space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-extrabold text-[#0F172A]">
                      Review &amp; Confirm Import
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Fix any flagged rows inline, choose what to do with duplicates, then confirm below.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {validationSummary.invalidCount > 0 && (
                      <button
                        type="button"
                        onClick={handleSkipAllInvalid}
                        className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition cursor-pointer"
                      >
                        Skip Invalid ({validationSummary.invalidCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportErrorReport}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download size={13} />
                      <span>Issues CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurrentStep(2)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft size={13} />
                      <span>Mapping</span>
                    </button>
                  </div>
                </div>

                {/* Filter & Duplicate Controls */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "all", label: `All (${stagedRecords.length})` },
                        { id: "valid", label: `Ready (${stagedRecords.length - validationSummary.invalidCount})` },
                        { id: "duplicates", label: `Duplicates (${validationSummary.duplicateCount})` },
                        { id: "invalid", label: `Invalid (${validationSummary.invalidCount})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setValidationFilter(f.id)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer",
                          validationFilter === f.id
                            ? "bg-blue-600 text-white"
                            : "bg-white border border-slate-200 text-slate-600 hover:text-slate-900"
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-slate-600 whitespace-nowrap">If duplicate:</span>
                    <select
                      value={duplicateStrategy}
                      onChange={(e) =>
                        handleDuplicateStrategyChange(e.target.value as DuplicateHandlingStrategy)
                      }
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-[#0F172A]"
                    >
                      <option value="skip">Skip duplicates</option>
                      <option value="merge">Update existing</option>
                      <option value="import_as_new">Import as new</option>
                    </select>
                  </div>
                </div>

                <div className="relative max-w-sm">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="text"
                    value={validationSearch}
                    onChange={(e) => setValidationSearch(e.target.value)}
                    placeholder="Search rows..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium"
                  />
                </div>

                <div className="w-full rounded-2xl border border-slate-200 max-h-[380px] overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold text-[#64748B] uppercase tracking-wider z-10">
                      <tr>
                        <th className="py-2.5 px-3">Row</th>
                        <th className="py-2.5 px-3">Data Preview</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredStagedRecords.slice(0, 150).map((rec) => {
                        const isEditing = editingRowId === rec.id;
                        const norm = rec.normalized;
                        return (
                          <tr key={rec.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="font-extrabold text-[#0F172A]">#{rec.rowNumber}</span>
                              {mappingConfigs.length > 1 && (
                                <p className="text-[10px] text-slate-400">{rec.sheetName}</p>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {isEditing ? (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2 rounded-xl bg-blue-50/50 border border-blue-200">
                                  {Object.entries(norm)
                                    .filter(([k]) => k !== "items" && k !== "has_verified_cost")
                                    .map(([k, val]) => (
                                      <div key={k}>
                                        <label className="block text-[9px] font-bold uppercase text-slate-500">
                                          {k.replace(/_/g, " ")}
                                        </label>
                                        <input
                                          type="text"
                                          value={
                                            editDraft[k] !== undefined
                                              ? String(editDraft[k])
                                              : String(val ?? "")
                                          }
                                          onChange={(e) =>
                                            setEditDraft((prev) => ({
                                              ...prev,
                                              [k]: e.target.value,
                                            }))
                                          }
                                          className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs font-semibold"
                                        />
                                      </div>
                                    ))}
                                  <div className="sm:col-span-3 flex justify-end gap-1.5 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingRowId(null);
                                        setEditDraft({});
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-bold cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveInlineEdit(rec.id)}
                                      className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                                  {Object.entries(norm)
                                    .filter(([k]) => k !== "items" && k !== "has_verified_cost")
                                    .slice(0, 6)
                                    .map(([k, val]) => (
                                      <span key={k}>
                                        <span className="text-slate-400">
                                          {k.replace(/_/g, " ")}:
                                        </span>{" "}
                                        <strong className="text-[#0F172A]">
                                          {String(val ?? "—")}
                                        </strong>
                                      </span>
                                    ))}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {rec.issues.length === 0 ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                                  <CheckCircle2 size={13} />
                                  <span>Ready</span>
                                </span>
                              ) : (
                                <div className="space-y-0.5">
                                  {rec.issues.slice(0, 2).map((iss) => (
                                    <div
                                      key={iss.id}
                                      className={cn(
                                        "text-[11px] font-semibold flex items-start gap-1",
                                        iss.severity === "error"
                                          ? "text-rose-600"
                                          : "text-amber-700"
                                      )}
                                    >
                                      <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                                      <span>{iss.message}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {!isEditing && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingRowId(rec.id);
                                      setEditDraft({ ...rec.normalized });
                                    }}
                                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                                  >
                                    Edit
                                  </button>
                                )}
                                <select
                                  value={rec.action}
                                  onChange={(e) =>
                                    setStagedRecords((prev) =>
                                      prev.map((r) =>
                                        r.id === rec.id
                                          ? { ...r, action: e.target.value as any }
                                          : r
                                      )
                                    )
                                  }
                                  className={cn(
                                    "px-2 py-1 rounded-lg text-[11px] font-bold border",
                                    rec.action === "import"
                                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                      : rec.action === "merge"
                                        ? "bg-blue-50 text-blue-800 border-blue-200"
                                        : "bg-slate-100 text-slate-600 border-slate-200"
                                  )}
                                >
                                  <option value="import">Import</option>
                                  <option value="merge">Update</option>
                                  <option value="skip">Skip</option>
                                </select>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Inline Confirmation & Import Action */}
                <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={userConfirmed}
                      onChange={(e) => setUserConfirmed(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs font-bold text-[#0F172A] leading-relaxed">
                      Import <strong>{actionableCount}</strong> record{actionableCount === 1 ? "" : "s"} into{" "}
                      <span className="text-blue-700">{storeName}</span> ({CHANNEL_META[targetChannel].label}).
                      <span className="block text-[11px] font-medium text-slate-500">
                        You can undo this import from History anytime.
                      </span>
                    </span>
                  </label>

                  <button
                    type="button"
                    disabled={!userConfirmed || isImporting || actionableCount === 0}
                    onClick={handleExecuteImport}
                    className={cn(
                      "px-6 py-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition shadow-sm shrink-0",
                      userConfirmed && !isImporting && actionableCount > 0
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        : "bg-slate-200 text-slate-400 cursor-not-allowed"
                    )}
                  >
                    {isImporting ? (
                      <>
                        <RefreshCw size={16} className="animate-spin" />
                        <span>Importing...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={16} />
                        <span>Import Now</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 4: COMPLETED SUMMARY                                        */}
          {/* ================================================================ */}
          {currentStep === 4 && completedJob && (
            <div className="bg-white rounded-3xl border border-[#E2E8F0] p-6 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <CheckCircle2 size={26} />
                  </div>
                  <div>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-800">
                      {completedJob.status === "rolled_back" ? "Rolled Back" : "Import Complete"}
                    </span>
                    <h2 className="text-lg font-black text-[#0F172A] mt-0.5">
                      {completedJob.import_name}
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Saved to <strong>{storeName}</strong> ({CHANNEL_META[targetChannel].label})
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={destMeta.destHref}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition inline-flex items-center gap-1.5"
                  >
                    <span>{destMeta.destLabel}</span>
                    <ArrowRight size={14} />
                  </Link>
                  <button
                    type="button"
                    onClick={handleResetWizard}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                  >
                    Import More
                  </button>
                  {completedJob.status !== "rolled_back" && (
                    <button
                      type="button"
                      disabled={rollingBackJobId === completedJob.id}
                      onClick={() => handleRollbackJob(completedJob)}
                      className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Undo Import</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <p className="text-[10px] font-extrabold uppercase text-emerald-800">Imported</p>
                  <p className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">
                    {completedJob.imported_count}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-extrabold uppercase text-slate-600">Skipped</p>
                  <p className="text-2xl font-black text-slate-800 mt-1 tabular-nums">
                    {completedJob.skipped_count}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
                  <p className="text-[10px] font-extrabold uppercase text-amber-800">Duplicates</p>
                  <p className="text-2xl font-black text-amber-700 mt-1 tabular-nums">
                    {completedJob.duplicate_count}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200">
                  <p className="text-[10px] font-extrabold uppercase text-rose-800">Failed</p>
                  <p className="text-2xl font-black text-rose-700 mt-1 tabular-nums">
                    {completedJob.failed_count}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: IMPORT HISTORY & ROLLBACK                                     */}
      {/* ==================================================================== */}
      {activeTab === "history" && (
        <div className="bg-white rounded-3xl border border-[#E2E8F0] p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[#0F172A]">
                Import History ({storeName})
              </h2>
              <p className="text-xs text-[#64748B]">
                Review past imports or undo an import cleanly.
              </p>
            </div>
            <button
              type="button"
              onClick={fetchImportHistory}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} className={historyLoading ? "animate-spin" : ""} />
              <span>Refresh</span>
            </button>
          </div>

          {historyJobs.length === 0 ? (
            <div className="p-10 text-center rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <History size={28} className="mx-auto text-slate-400" />
              <p className="text-sm font-bold text-[#0F172A]">No imports yet</p>
              <p className="text-xs text-[#64748B]">
                Your completed imports will show up here with 1-click undo support.
              </p>
            </div>
          ) : (
            <div className="w-full rounded-2xl border border-slate-200 overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                    <th className="py-3 px-2.5 sm:px-4">Import</th>
                    <th className="hidden md:table-cell py-3 px-2.5 sm:px-4">Files</th>
                    <th className="hidden sm:table-cell py-3 px-2.5 sm:px-4">Date</th>
                    <th className="py-3 px-2.5 sm:px-4 text-center">Added / Skipped</th>
                    <th className="hidden lg:table-cell py-3 px-2.5 sm:px-4 text-center">Status</th>
                    <th className="py-3 px-2.5 sm:px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11.5px] sm:text-xs">
                  {historyJobs.map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-2.5 sm:px-4">
                        <p className="font-extrabold text-[#0F172A] break-words whitespace-normal leading-snug">{job.import_name}</p>
                        {job.target_channel && (
                          <span className="text-[10px] font-bold uppercase text-blue-600">
                            {job.target_channel}
                          </span>
                        )}
                      </td>
                      <td className="hidden md:table-cell py-3 px-2.5 sm:px-4 text-[#64748B] break-words whitespace-normal leading-snug">
                        {Array.isArray(job.file_names) && job.file_names.length > 0
                          ? job.file_names.join(", ")
                          : "Spreadsheet"}
                      </td>
                      <td className="hidden sm:table-cell py-3 px-2.5 sm:px-4 text-[#64748B] whitespace-nowrap">
                        {job.created_at
                          ? new Date(job.created_at).toLocaleString("en-IN", {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })
                          : "—"}
                      </td>
                      <td className="py-3 px-2.5 sm:px-4 text-center whitespace-nowrap">
                        <span className="font-extrabold text-emerald-700">
                          {job.imported_count} added
                        </span>{" "}
                        / <span className="text-slate-500">{job.skipped_count} skipped</span>
                      </td>
                      <td className="hidden lg:table-cell py-3 px-2.5 sm:px-4 text-center whitespace-nowrap">
                        <span
                          className={cn(
                            "px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border",
                            job.status === "completed"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : job.status === "rolled_back"
                                ? "bg-slate-100 text-slate-600 border-slate-300"
                                : "bg-amber-50 text-amber-700 border-amber-200"
                          )}
                        >
                          {job.status.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="py-3 px-2.5 sm:px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedHistoryJob(job)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                          >
                            Report
                          </button>
                          {job.status !== "rolled_back" && (
                            <button
                              type="button"
                              disabled={rollingBackJobId === job.id}
                              onClick={() => handleRollbackJob(job)}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw size={12} />
                              <span>{rollingBackJobId === job.id ? "..." : "Undo"}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedHistoryJob && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-extrabold text-[#0F172A]">
                      {selectedHistoryJob.import_name}
                    </h3>
                    <p className="text-[11px] text-[#64748B]">Ref: {selectedHistoryJob.id}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedHistoryJob(null)}
                    className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Rows</p>
                    <p className="text-base font-black text-[#0F172A]">
                      {selectedHistoryJob.total_records}
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                    <p className="text-[10px] font-bold uppercase text-emerald-700">Added</p>
                    <p className="text-base font-black text-emerald-700">
                      {selectedHistoryJob.imported_count}
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                    <p className="text-[10px] font-bold uppercase text-amber-700">Skipped</p>
                    <p className="text-base font-black text-amber-700">
                      {selectedHistoryJob.skipped_count}
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  {selectedHistoryJob.status !== "rolled_back" && (
                    <button
                      type="button"
                      onClick={() => handleRollbackJob(selectedHistoryJob)}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw size={14} />
                      <span>Undo Import</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedHistoryJob(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Analyzing Overlay */}
      {isAnalyzing && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-100 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center mx-auto">
              <Sparkles size={24} className="animate-spin" />
            </div>
            <h3 className="text-sm font-black text-[#0F172A]">Matching your columns...</h3>
            <p className="text-xs text-[#64748B]">{analyzeStatus || "Just a moment"}</p>
          </div>
        </div>
      )}
    </div>
  );
}
