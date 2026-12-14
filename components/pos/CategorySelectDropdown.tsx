"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import type { PosCategory } from "@/lib/hooks/usePosCatalog";

interface CategorySelectDropdownProps {
  value: string;
  categories: PosCategory[];
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  onChange: (nextCategoryId: string) => void;
  onCreateNew: () => void;
}

export function CategorySelectDropdown({
  value,
  categories,
  disabled = false,
  loading = false,
  compact = false,
  ariaLabel = "Select category",
  onChange,
  onCreateNew,
}: CategorySelectDropdownProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const selectedCat = categories.find((c) => c.id === value);

  const openMenu = () => {
    if (disabled || loading) return;
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = Math.max(210, rect.width);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 260 && rect.top > spaceBelow;
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - menuWidth - 8)
    );
    setCoords({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      left,
      width: menuWidth,
      openUp,
    });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled || loading}
        onClick={openMenu}
        className={cn(
          "inline-flex items-center justify-between gap-1.5 rounded-xl font-bold border shadow-2xs transition-all cursor-pointer disabled:opacity-50",
          compact ? "px-2.5 py-1 text-[11px] max-w-[155px]" : "px-3 py-1.5 text-xs max-w-[175px]",
          selectedCat
            ? "bg-white text-[#0F172A] border-slate-200 hover:bg-[#EFF6FF] hover:border-[#2563EB]/40"
            : "bg-slate-50 text-slate-500 border-dashed border-slate-300 hover:bg-[#EFF6FF] hover:text-[#2563EB] hover:border-[#2563EB]/40",
          open && "border-[#2563EB] ring-2 ring-[#2563EB]/15 bg-[#EFF6FF]/40"
        )}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span className="shrink-0">{selectedCat?.icon_emoji || "🏷️"}</span>
          <span className="truncate">{selectedCat?.name || "General"}</span>
        </span>
        {loading ? (
          <Loader2 className="w-3.5 h-3.5 text-[#2563EB] animate-spin shrink-0" />
        ) : (
          <ChevronDown
            className={cn(
              "w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform",
              open && "rotate-180 text-[#2563EB]"
            )}
          />
        )}
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.openUp ? "translateY(-100%)" : undefined,
            }}
            className="z-[90] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onChange("");
                }}
                className={cn(
                  "w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer text-left",
                  !value
                    ? "bg-[#EFF6FF] text-[#2563EB]"
                    : "text-slate-600 hover:bg-slate-50"
                )}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <span>🏷️</span>
                  <span className="truncate">General</span>
                </span>
                {!value && <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />}
              </button>

              {categories.map((c) => {
                const isSelected = c.id === value;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onChange(c.id);
                    }}
                    className={cn(
                      "w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer text-left",
                      isSelected
                        ? "bg-[#EFF6FF] text-[#2563EB]"
                        : "text-slate-800 hover:bg-slate-50"
                    )}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span className="shrink-0">{c.icon_emoji || "☕"}</span>
                      <span className="truncate">{c.name}</span>
                    </span>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="p-1.5 border-t border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onCreateNew();
                }}
                className="w-full px-2.5 py-2 rounded-xl text-xs font-extrabold text-[#2563EB] hover:bg-blue-50 flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Category</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
