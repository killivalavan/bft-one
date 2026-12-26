"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowRight, Check, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface UpgradePlanModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: React.ReactNode;
  highlight?: "products" | "team";
}

const PLAN_OPTIONS = [
  {
    name: "Basic",
    price: "₹199/mo",
    productsLabel: "Up to 20 active products · 5 staff logins",
    teamLabel: "Up to 5 staff logins · 20 active products",
    recommended: false,
  },
  {
    name: "Pro",
    price: "₹299/mo",
    productsLabel: "Up to 250 active products · 25 staff logins",
    teamLabel: "Up to 25 staff logins · 250 active products",
    recommended: true,
  },
  {
    name: "Business",
    price: "₹499/mo",
    productsLabel: "Unlimited active products · 50 staff logins",
    teamLabel: "Up to 50 staff logins · Unlimited products",
    recommended: false,
  },
];

export function UpgradePlanModal({
  open,
  onClose,
  title,
  description,
  highlight = "products",
}: UpgradePlanModalProps) {
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-plan-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500" />
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
                <Sparkles size={18} />
              </div>
              <div>
                <h3
                  id="upgrade-plan-modal-title"
                  className="text-base font-extrabold text-slate-900 tracking-tight"
                >
                  {title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{description}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close upgrade dialog"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={15} />
            </button>
          </div>

          <div className="space-y-2">
            {PLAN_OPTIONS.map((plan) => (
              <div
                key={plan.name}
                className={cn(
                  "flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs",
                  plan.recommended
                    ? "bg-blue-50/70 border-blue-300 ring-1 ring-blue-200"
                    : "bg-slate-50 border-slate-200"
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Check
                    size={14}
                    className={
                      plan.recommended
                        ? "text-blue-600 shrink-0"
                        : "text-emerald-600 shrink-0"
                    }
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-extrabold text-slate-900">{plan.name}</span>
                      {plan.recommended && (
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-blue-600 text-white">
                          Popular
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {highlight === "team" ? plan.teamLabel : plan.productsLabel}
                    </span>
                  </div>
                </div>
                <span className="font-black text-slate-900 shrink-0">{plan.price}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
            >
              Maybe Later
            </button>
            <Link
              href="/admin/subscription"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 transition shadow-sm flex items-center justify-center gap-1.5"
            >
              <span>Upgrade Plan</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
