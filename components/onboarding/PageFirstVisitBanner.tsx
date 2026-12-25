"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { useOnboardingTour } from "./OnboardingTourContext";
import { Check, CheckCircle2, Lightbulb, Sparkles, X } from "lucide-react";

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

  const containerClass = resolveBannerContainerClass(pathname);

  return (
    <div className={containerClass}>
      <section
        aria-label={`Introduction to ${intro.title}`}
        className="mb-5 rounded-2xl bg-white border border-[#BFDBFE]/90 shadow-[0_6px_24px_rgba(37,99,235,0.06)] overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200"
      >
        {/* Subtle top accent bar */}
        <div className="h-1 w-full bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#60A5FA]" />

        <div className="p-4 sm:p-5 space-y-3.5">
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-center shrink-0 shadow-sm shadow-blue-500/20">
                <Sparkles size={18} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                    First-Visit Guide
                  </span>
                  <h2 className="text-[15px] font-extrabold text-[#0F172A] tracking-tight">
                    {intro.title}
                  </h2>
                </div>
                <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                  {intro.tagline}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={tour.dismissAllPageIntros}
                className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] px-2 py-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                Hide all tips
              </button>
              <button
                type="button"
                onClick={tour.dismissCurrentPageIntro}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-xs font-bold shadow-xs shadow-blue-600/20 transition-all cursor-pointer whitespace-nowrap"
              >
                <Check size={14} aria-hidden="true" />
                <span>Got it</span>
              </button>
            </div>
          </div>

          {/* Uniform 3-column capability cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-stretch">
            {intro.capabilities.map((cap, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]/90 text-xs font-medium text-[#1E293B] leading-snug"
              >
                <CheckCircle2
                  size={14}
                  className="text-[#2563EB] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{cap}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Dedicated Tip Footer Strip */}
        <div className="px-4 sm:px-5 py-2.5 bg-amber-50/70 border-t border-amber-100/90 flex items-center gap-2 text-xs text-amber-900">
          <span className="w-5 h-5 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Lightbulb size={12} aria-hidden="true" />
          </span>
          <span className="leading-snug">
            <strong className="font-bold">Tip:</strong> {intro.proTip}
          </span>
        </div>
      </section>
    </div>
  );
}
