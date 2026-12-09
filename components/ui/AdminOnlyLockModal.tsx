"use client";

import React from "react";
import { Shield, X } from "lucide-react";
import { BoldFilledLock } from "@/components/ui/BoldFilledLock";

interface AdminOnlyLockModalProps {
  isOpen: boolean;
  onClose: () => void;
  sectionName?: string;
}

export function AdminOnlyLockModal({ isOpen, onClose, sectionName }: AdminOnlyLockModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
      aria-modal="true"
      role="dialog"
    >
      <div
        className="bg-white rounded-3xl max-w-md w-full border border-slate-200/90 shadow-2xl p-6 space-y-4 animate-in zoom-in-95 text-[#0F172A]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5 min-w-0 pr-2">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-200/60 flex items-center justify-center shrink-0">
              <BoldFilledLock size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-base text-[#0F172A] leading-tight truncate">
                Admin Access Only
              </h3>
              <p className="text-[11px] font-medium text-[#64748B] mt-0.5 truncate">
                {sectionName ? `${sectionName} — Store Administrators only` : "Restricted to store administrators"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 flex items-center justify-center font-bold cursor-pointer transition-colors shrink-0"
            aria-label="Close dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 leading-relaxed space-y-2">
          <p className="font-medium text-slate-700">
            This section is strictly restricted to <strong>Store Administrators</strong>.
          </p>
          <p className="text-slate-500">
            Profit margins, product costs, sales totals, and store management controls are hidden from staff accounts.
          </p>
        </div>

        <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-blue-50/80 border border-blue-100 text-xs text-blue-900 font-medium">
          <Shield size={16} className="text-blue-600 shrink-0 mt-0.5" />
          <p className="leading-snug">
            Need access? Ask your store administrator if you believe you should have admin permissions.
          </p>
        </div>

        <div className="pt-1">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-xs font-bold text-white transition-all shadow-md shadow-blue-600/20 cursor-pointer text-center"
          >
            Understood, Return to Workspace
          </button>
        </div>
      </div>
    </div>
  );
}
