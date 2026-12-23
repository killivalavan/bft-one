"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { useOnboardingTour } from "./OnboardingTourContext";
import { cn } from "@/lib/utils/cn";
import { Check, CheckCircle2, Lightbulb, Sparkles, X } from "lucide-react";

export function PageFirstVisitBanner() {
  const tour = useOnboardingTour();
  const pathname = usePathname() || "/";

  if (!tour || !tour.showPageIntroBanner || !tour.currentPageIntro) {
    return null;
  }

  const intro = tour.currentPageIntro;
  const isBillingPage = pathname === "/billing" || pathname.startsWith("/billing");
  const isB2CPage = pathname === "/b2c" || pathname.startsWith("/b2c/");

  // Full-viewport POS billing keeps a compact floating card so sticky cart & product grid remain intact
  if (isBillingPage) {
    return (
      <div className="fixed top-3 left-1/2 -translate-x-1/2 md:left-auto md:right-4 md:translate-x-0 z-40 w-[calc(100%-1.5rem)] max-w-md rounded-2xl bg-[#0B132B] text-white border border-blue-500/40 shadow-[0_18px_45px_rgba(11,19,43,0.45)] p-3.5 space-y-2.5 animate-in fade-in slide-in-from-top-3 duration-200">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-blue-500/20 border border-blue-400/30 text-blue-300 flex items-center justify-center shrink-0">
              <Sparkles size={14} />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-300">
                First Visit • {intro.title}
              </div>
              <p className="text-xs font-medium text-slate-100 leading-snug truncate">
                {intro.tagline}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={tour.dismissCurrentPageIntro}
            aria-label="Dismiss tip"
            className="w-6 h-6 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>

        <ul className="space-y-1">
          {intro.capabilities.map((cap, idx) => (
            <li key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-300 leading-snug">
              <CheckCircle2 size={12} className="text-blue-400 shrink-0 mt-0.5" />
              <span>{cap}</span>
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
          <button
            type="button"
            onClick={tour.dismissAllPageIntros}
            className="text-[10.5px] font-medium text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            Hide tips on all pages
          </button>
          <button
            type="button"
            onClick={tour.dismissCurrentPageIntro}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-[11px] font-bold text-white cursor-pointer"
          >
            <Check size={12} />
            <span>Got it</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={cn(isB2CPage && "px-3 pt-3 sm:px-5 sm:pt-4")}>
      <section
        aria-label={`Introduction to ${intro.title}`}
        className="mb-4 rounded-2xl bg-gradient-to-r from-[#EFF6FF] via-white to-[#F8FAFC] border border-blue-200/80 shadow-xs p-3.5 sm:p-4 animate-in fade-in slide-in-from-top-2 duration-200"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Sparkles size={17} />
            </div>
            <div className="min-w-0 space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase tracking-wider bg-blue-100 text-[#1D4ED8] border border-blue-200">
                  First-Visit Guide
                </span>
                <h2 className="text-sm font-extrabold text-[#0F172A] tracking-tight">
                  {intro.title}
                </h2>
              </div>

              <p className="text-xs text-[#475569] leading-relaxed">{intro.tagline}</p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 pt-0.5">
                {intro.capabilities.map((cap, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/90 border border-slate-200/80 text-[11px] font-medium text-[#1E293B] leading-snug"
                  >
                    <CheckCircle2 size={13} className="text-[#2563EB] shrink-0 mt-0.5" />
                    <span>{cap}</span>
                  </div>
                ))}
              </div>

              <div className="flex items-start gap-1.5 text-[11px] text-amber-800 pt-0.5">
                <Lightbulb size={13} className="text-amber-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="font-bold">Tip:</strong> {intro.proTip}
                </span>
              </div>
            </div>
          </div>

          <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={tour.dismissCurrentPageIntro}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Check size={13} />
              <span>Got it</span>
            </button>
            <button
              type="button"
              onClick={tour.dismissAllPageIntros}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Hide all page tips
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
