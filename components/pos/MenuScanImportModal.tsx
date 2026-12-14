"use client";

import React, { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  Check,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils/cn";
import {
  diffExtractedMenuWithCatalog,
  type CatalogProductLike,
  type ExtractedMenuItem,
  type ReviewedMenuItem,
} from "@/lib/services/menuImageParser";

interface MenuScanImportModalProps {
  bizId: string;
  currencySymbol: string;
  existingProducts: CatalogProductLike[];
  onClose: () => void;
  onUnavailable: () => void;
}

async function compressMenuImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format"));
      img.onload = () => {
        const maxDim = 2048;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Image compression unavailable"));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.9));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export function MenuScanImportModal({
  bizId,
  currencySymbol,
  existingProducts,
  onClose,
  onUnavailable,
}: MenuScanImportModalProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<"photo" | "text">("photo");
  const [imagePreview, setImagePreview] = useState<string>("");
  const [menuText, setMenuText] = useState("");
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [reviewedItems, setReviewedItems] = useState<ReviewedMenuItem[] | null>(null);
  const [importMode, setImportMode] = useState<"upsert" | "new_only">("upsert");

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    try {
      const compressed = await compressMenuImage(file);
      setImagePreview(compressed);
    } catch (err: unknown) {
      toast({
        title: "Image Error",
        description: err instanceof Error ? err.message : "Could not load image",
        variant: "error",
      });
    }
  };

  const handleScan = async () => {
    if (tab === "photo" && !imagePreview) {
      toast({ title: "Select a menu photo first", variant: "error" });
      return;
    }
    if (tab === "text" && !menuText.trim()) {
      toast({ title: "Paste menu items first", variant: "error" });
      return;
    }

    setScanning(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/pos/menu-scan", {
        method: "POST",
        headers,
        body: JSON.stringify(
          tab === "photo"
            ? { image_data_url: imagePreview }
            : { menu_text: menuText }
        ),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        hide_feature?: boolean;
        items?: ExtractedMenuItem[];
        error?: string;
      };

      if (json.hide_feature) {
        onUnavailable();
        onClose();
        toast({
          title: "Menu Scan Unavailable",
          description: "AI menu scan is currently unavailable and has been hidden.",
          variant: "info",
        });
        return;
      }

      if (!res.ok) {
        throw new Error(json.error || "Failed to scan menu");
      }

      const items = Array.isArray(json.items) ? json.items : [];
      if (items.length === 0) {
        toast({
          title: "No Menu Items Detected",
          description: "Try a clearer, well-lit photo or use Paste Menu Text.",
          variant: "info",
        });
        return;
      }

      setReviewedItems(diffExtractedMenuWithCatalog(items, existingProducts));
    } catch (err: unknown) {
      toast({
        title: "Scan Failed",
        description: err instanceof Error ? err.message : "Could not read menu",
        variant: "error",
      });
    } finally {
      setScanning(false);
    }
  };

  const handleImport = async () => {
    if (!reviewedItems) return;
    const selected = reviewedItems.filter(
      (it) => it.selected && (importMode === "upsert" || it.status === "new")
    );
    if (selected.length === 0) {
      toast({ title: "Select at least 1 item to import", variant: "error" });
      return;
    }

    setImporting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/pos/products/bulk-import", {
        method: "POST",
        headers,
        body: JSON.stringify({
          mode: importMode,
          items: selected.map((it) => ({
            name: it.name,
            price: it.price,
            category: it.category,
            unit_label: it.unit_label,
            subtitle: it.subtitle,
          })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        created?: number;
        updated?: number;
        categories_created?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Import failed");

      await queryClient.invalidateQueries({ queryKey: ["pos-catalog", bizId] });
      toast({
        title: "Menu Updated!",
        description: `${json.created || 0} added, ${json.updated || 0} updated${
          json.categories_created ? `, ${json.categories_created} new categories` : ""
        }.`,
        variant: "success",
      });
      onClose();
    } catch (err: unknown) {
      toast({
        title: "Import Failed",
        description: err instanceof Error ? err.message : "Could not save menu items",
        variant: "error",
      });
    } finally {
      setImporting(false);
    }
  };

  const newCount = reviewedItems?.filter((i) => i.status === "new").length || 0;
  const updateCount = reviewedItems?.filter((i) => i.status === "price_update").length || 0;
  const selectedCount =
    reviewedItems?.filter(
      (i) => i.selected && (importMode === "upsert" || i.status === "new")
    ).length || 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 max-h-[92dvh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-[#0F172A]">
                Scan Menu &amp; Auto-Update
              </h3>
              <p className="text-[11px] text-slate-500">
                Upload a menu card photo to add items &amp; update prices automatically
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {!reviewedItems ? (
            <>
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => setTab("photo")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer",
                    tab === "photo" ? "bg-white text-[#2563EB] shadow-2xs" : "text-slate-600"
                  )}
                >
                  <Camera size={13} /> Menu Photo
                </button>
                <button
                  type="button"
                  onClick={() => setTab("text")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer",
                    tab === "text" ? "bg-white text-[#2563EB] shadow-2xs" : "text-slate-600"
                  )}
                >
                  <FileText size={13} /> Paste Menu Text
                </button>
              </div>

              {tab === "photo" ? (
                <div className="space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleFileChange(e.target.files?.[0] || null)}
                  />
                  {imagePreview ? (
                    <div className="relative rounded-2xl border border-slate-200 bg-slate-50 p-3 text-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imagePreview}
                        alt="Menu preview"
                        className="max-h-64 mx-auto rounded-xl object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="mt-2.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Change Photo
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-12 px-4 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#2563EB] bg-slate-50/70 hover:bg-blue-50/30 transition-colors flex flex-col items-center justify-center gap-2 cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                        <Upload size={20} />
                      </div>
                      <span className="text-sm font-extrabold text-[#0F172A]">
                        Upload or Snap Menu Card Photo
                      </span>
                      <span className="text-xs text-slate-500">
                        Printed menu, board photo, or screenshot (JPEG, PNG, WEBP)
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <textarea
                    rows={8}
                    value={menuText}
                    onChange={(e) => setMenuText(e.target.value)}
                    placeholder={`=== TEA ===\nPlain Tea - 15\nMasala Chai - ₹20\n\n=== SNACKS ===\nSamosa 15\nVeg Puff - 25`}
                    className="w-full p-3.5 rounded-2xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#2563EB] outline-none text-xs font-medium"
                  />
                  <p className="text-[11px] text-slate-500">
                    Works offline with zero AI usage. Use <code className="font-mono">=== Category ===</code> and <code className="font-mono">Item - Price</code>.
                  </p>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => void handleScan()}
                  className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {scanning ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Reading Menu...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={14} />
                      <span>{tab === "photo" ? "Scan Menu with AI" : "Extract Items"}</span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-black">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {newCount} New
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] border border-blue-200">
                    {updateCount} Price Updates
                  </span>
                </div>
                <select
                  value={importMode}
                  onChange={(e) =>
                    setImportMode(e.target.value === "new_only" ? "new_only" : "upsert")
                  }
                  className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 outline-none"
                >
                  <option value="upsert">Add New &amp; Update Prices</option>
                  <option value="new_only">Add New Items Only</option>
                </select>
              </div>

              <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-[46dvh] overflow-y-auto divide-y divide-slate-100">
                <div className="sticky top-0 z-10 px-2.5 sm:px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <span className="w-4 shrink-0" />
                  <span className="flex-1 min-w-0">Item Name</span>
                  <span className="w-24 sm:w-32 shrink-0">Category</span>
                  <span className="w-20 text-right shrink-0">Price ({currencySymbol})</span>
                  <span className="w-14 text-center shrink-0">Status</span>
                  <span className="w-5 shrink-0" />
                </div>
                {reviewedItems.map((it) => (
                  <div
                    key={it.tempId}
                    className="p-2.5 sm:px-3.5 flex items-center gap-2 text-xs bg-white hover:bg-slate-50/70"
                  >
                    <input
                      type="checkbox"
                      checked={it.selected}
                      onChange={(e) =>
                        setReviewedItems((prev) =>
                          prev
                            ? prev.map((r) =>
                                r.tempId === it.tempId
                                  ? { ...r, selected: e.target.checked }
                                  : r
                              )
                            : prev
                        )
                      }
                      className="w-4 h-4 accent-[#2563EB] shrink-0 cursor-pointer"
                    />
                    <input
                      type="text"
                      placeholder="Item name"
                      value={it.name}
                      onChange={(e) =>
                        setReviewedItems((prev) =>
                          prev
                            ? prev.map((r) =>
                                r.tempId === it.tempId ? { ...r, name: e.target.value } : r
                              )
                            : prev
                        )
                      }
                      className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-200 font-bold text-slate-900"
                    />
                    <input
                      type="text"
                      placeholder="Category"
                      title="Category (auto-created if new)"
                      value={it.category}
                      onChange={(e) =>
                        setReviewedItems((prev) =>
                          prev
                            ? prev.map((r) =>
                                r.tempId === it.tempId ? { ...r, category: e.target.value } : r
                              )
                            : prev
                        )
                      }
                      className="w-24 sm:w-32 px-2 py-1 rounded-lg border border-slate-200 text-slate-700 font-semibold shrink-0"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-slate-400 font-bold">{currencySymbol}</span>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={it.price}
                        onChange={(e) =>
                          setReviewedItems((prev) =>
                            prev
                              ? prev.map((r) =>
                                  r.tempId === it.tempId
                                    ? { ...r, price: Math.max(0, Number(e.target.value) || 0) }
                                    : r
                                )
                              : prev
                          )
                        }
                        className="w-16 px-2 py-1 rounded-lg border border-slate-200 font-black text-right tabular-nums"
                      />
                    </div>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-black shrink-0",
                        it.status === "new"
                          ? "bg-emerald-50 text-emerald-700"
                          : it.status === "price_update"
                            ? "bg-blue-50 text-[#2563EB]"
                            : "bg-slate-100 text-slate-500"
                      )}
                    >
                      {it.status === "new"
                        ? "NEW"
                        : it.status === "price_update"
                          ? `${currencySymbol}${it.oldPrice}→${currencySymbol}${it.price}`
                          : "SAME"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewedItems((prev) =>
                          prev ? prev.filter((r) => r.tempId !== it.tempId) : prev
                        )
                      }
                      aria-label="Remove row"
                      className="p-1 text-slate-300 hover:text-rose-500 cursor-pointer shrink-0"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReviewedItems(null)}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={importing || selectedCount === 0}
                  onClick={() => void handleImport()}
                  className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {importing ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  <span>Import {selectedCount} Items</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
