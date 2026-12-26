"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { useOnboardingTour } from "./OnboardingTourContext";
import { Check, Lightbulb, Sparkles, X } from "lucide-react";

function resolveBannerContainerClass(pathname: string): string {
  if (pathname === "/admin/subscription" || pathname.startsWith("/admin/subscription/")) {
    return "w-full max-w-5xl mx-auto px-1 sm:px-2";
  }
  if (
    pathname === "/admin/support" ||
    pathname.startsWith("/admin/support/") ||
    pathname === "/pending" ||
    pathname.startsWith("/pending/")
  ) {
    return "w-full max-w-4xl mx-auto px-4 md:px-6";
  }
  if (pathname === "/deductions" || pathname.startsWith("/deductions/")) {
    return "w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8";
  }
  if (pathname === "/admin/users" || pathname.startsWith("/admin/users/")) {
    return "w-full max-w-6xl mx-auto px-4 md:px-6";
  }
  if (pathname === "/admin/sales" || pathname.startsWith("/admin/sales/")) {
    return "w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8";
  }
  if (pathname === "/b2b/dispatch" || pathname.startsWith("/b2b/dispatch/")) {
    return "w-full max-w-7xl 2xl:max-w-[1520px] group-data-[sidebar-collapsed=true]:max-w-none mx-auto";
  }
  if (
    pathname === "/b2b" ||
    pathname.startsWith("/b2b/") ||
    pathname === "/customers" ||
    pathname.startsWith("/customers/") ||
    pathname === "/products" ||
    pathname.startsWith("/products/") ||
    pathname === "/smart-import" ||
    pathname.startsWith("/smart-import/")
  ) {
    return "w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto";
  }
  if (pathname === "/invoices" || pathname.startsWith("/invoices/")) {
    return "w-full max-w-7xl mx-auto";
  }
  if (pathname === "/daily-sales" || pathname.startsWith("/daily-sales/")) {
    return "w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8";
  }
  if (pathname === "/admin/fill-timesheet" || pathname.startsWith("/admin/fill-timesheet/")) {
    return "w-full max-w-7xl mx-auto px-3 sm:px-6";
  }
  if (pathname === "/b2c" || pathname.startsWith("/b2c/")) {
    return "w-full px-3 pt-3 sm:px-5 sm:pt-4";
  }
  return "w-full";
}

export function PageFirstVisitBanner() {
  const tour = useOnboardingTour();
  const pathname = usePathname() || "/";
  const [showTip, setShowTip] = useState(false);

  if (!tour || !tour.showPageIntroBanner || !tour.currentPageIntro) {
    return null;
  }

  // Store / Business Profile pages already feature the live Business Profile Completion guide
  if (
    pathname === "/admin/store" ||
    pathname.startsWith("/admin/store/") ||
    pathname === "/b2b/store" ||
    pathname.startsWith("/b2b/store/")
  ) {
    return null;
  }

  const intro = tour.currentPageIntro;
  const isBillingPage = pathname === "/billing" || pathname.startsWith("/billing");

  // Full-viewport POS billing keeps a slim floating pill so the cart & grid stay unobstructed
  if (isBillingPage) {
    return (
      <div className="fixed top-3 left-1/2 -translate-x-1/2 md:left-auto md:right-4 md:translate-x-0 z-40 w-[calc(100%-1.5rem)] max-w-sm rounded-xl bg-[#0B132B] text-white border border-blue-500/40 shadow-[0_12px_30px_rgba(11,19,43,0.4)] px-3 py-2.5 flex items-center justify-between gap-2.5 animate-in fade-in slide-in-from-top-2 duration-200">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-blue-500/20 border border-blue-400/30 text-blue-300 flex items-center justify-center shrink-0">
            <Sparkles size={12} />
          </span>
          <p className="text-[11px] text-slate-100 leading-snug line-clamp-2">
            <strong className="font-bold text-white">{intro.title}:</strong> {intro.tagline}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={tour.dismissCurrentPageIntro}
            className="px-2 py-1 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-[10.5px] font-bold text-white cursor-pointer"
          >
            Got it
          </button>
          <button
            type="button"
            onClick={tour.dismissAllPageIntros}
            title="Hide all tips"
            aria-label="Hide all tips"
            className="w-6 h-6 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      </div>
    );
  }

  const containerClass = resolveBannerContainerClass(pathname);

  return (
    <div className={containerClass}>
      <div
        role="note"
        aria-label={`Tip for ${intro.title}`}
        className="relative mb-3 rounded-xl bg-gradient-to-r from-[#EFF6FF] via-white to-white border border-[#BFDBFE]/80 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs animate-in fade-in slide-in-from-top-1 duration-200"
      >
        {/* Crisp single-line summary */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="w-6 h-6 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Sparkles size={12} aria-hidden="true" />
          </span>
          <p className="text-[11.5px] sm:text-xs text-[#334155] leading-snug min-w-0">
            <strong className="font-extrabold text-[#0F172A] mr-1">{intro.title}:</strong>
            <span>{intro.tagline}</span>
          </p>
        </div>

        {/* Compact Actions: optional Pro Tip toggle, Hide all, Got it */}
        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
          {intro.proTip && (
            <button
              type="button"
              onClick={() => setShowTip((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200/80 text-amber-800 text-[10.5px] font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Lightbulb size={11} aria-hidden="true" />
              <span>{showTip ? "Hide tip" : "Tip"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={tour.dismissAllPageIntros}
            className="text-[10.5px] font-semibold text-[#64748B] hover:text-[#0F172A] px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            Hide all
          </button>
          <button
            type="button"
            onClick={tour.dismissCurrentPageIntro}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap"
          >
            <Check size={12} aria-hidden="true" />
            <span>Got it</span>
          </button>
        </div>

        {/* Floating compact tooltip popover for the proTip */}
        {showTip && intro.proTip && (
          <div className="absolute right-3 top-full mt-1.5 z-30 max-w-xs sm:max-w-sm rounded-xl bg-[#0F172A] text-white px-3 py-2 text-[11px] leading-snug shadow-lg border border-slate-700 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start gap-1.5">
              <Lightbulb size={12} className="text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{intro.proTip}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
