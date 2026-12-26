"use client";

import React, { useEffect } from "react";
import { CounterCubMark } from "@/components/ui/SeyalLogo";
import { useTenant } from "@/lib/context/TenantContext";
import { getBusinessStoreId } from "@/lib/utils/storeIdGenerator";
import { formatCafeName } from "@/lib/utils/bakerUtils";
import { useOnboardingTour } from "./OnboardingTourContext";
import { getQuickStartActionsForMode, QuickStartAction } from "@/lib/onboarding/tourCatalog";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Coffee,
  Play,
  Send,
  Smartphone,
  Sparkles,
  Store,
  Truck,
  Users,
  X,
} from "lucide-react";

function renderQuickStartIcon(iconKey: QuickStartAction["iconKey"]) {
  switch (iconKey) {
    case "store":
      return <Store size={16} />;
    case "import":
      return <Sparkles size={16} />;
    case "users":
      return <Users size={16} />;
    case "billing":
      return <Coffee size={16} />;
    case "dispatch":
      return <Send size={16} />;
    case "route":
      return <ClipboardCheck size={16} />;
  }
}

export function ClientWelcomeModal() {
  const tour = useOnboardingTour();
  const { business } = useTenant();

  const isOpen = tour?.phase === "welcome";

  useEffect(() => {
    if (!isOpen) return;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        tour?.skipWelcomeKeepPageTips();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, tour]);

  if (!isOpen || !tour) return null;

  const { storeId } = getBusinessStoreId(business);
  const storeName = business?.name ? formatCafeName(business.name) : "Your Store";
  const quickActions = getQuickStartActionsForMode(tour.activeMode);

  const enabledModeBadges: Array<{ label: string; icon: React.ReactNode }> = [];
  if (tour.enabledModules.billing) {
    enabledModeBadges.push({ label: "Cafe POS", icon: <Coffee size={12} /> });
  }
  if (tour.enabledModules.bakerMode) {
    enabledModeBadges.push({ label: "B2B Supply", icon: <Truck size={12} /> });
  }
  if (tour.enabledModules.b2cMode) {
    enabledModeBadges.push({ label: "B2C Delivery", icon: <Smartphone size={12} /> });
  }

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-sm overscroll-contain animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-modal-title"
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto overscroll-contain rounded-3xl bg-white border border-slate-200 shadow-[0_25px_70px_rgba(11,19,43,0.45)] animate-in zoom-in-95 duration-200">
        {/* Hero Header */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#0B132B] via-[#111D42] to-[#1E3A8A] px-6 sm:px-8 pt-7 pb-6 text-white">
          <div className="absolute -top-20 -right-16 w-64 h-64 rounded-full bg-blue-500/20 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-16 w-56 h-56 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />

          <button
            type="button"
            onClick={tour.skipWelcomeKeepPageTips}
            aria-label="Close welcome dialog"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>

          <div className="relative space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-xs">
                <CounterCubMark size={16} className="text-blue-400" />
                <span className="text-[11px] font-bold tracking-wide text-blue-100">
                  First-Time Workspace Setup
                </span>
              </div>
              {storeId && (
                <span className="px-2.5 py-1 rounded-full bg-blue-500/20 border border-blue-400/30 text-[11px] font-mono font-bold text-blue-200 tracking-wider">
                  {storeId}
                </span>
              )}
            </div>

            <div className="space-y-1.5 pr-6">
              <h2
                id="welcome-modal-title"
                className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight"
              >
                Welcome to CounterCub, {storeName}
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
                Your store workspace is ready. Take a quick interactive walkthrough of every page in your sidebar, or jump straight into essential setup.
              </p>
            </div>

            {enabledModeBadges.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                  Active Workspace
                </span>
                {enabledModeBadges.map((badge) => (
                  <span
                    key={badge.label}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/50 border border-white/15 text-[11px] font-semibold text-white"
                  >
                    <span className="text-blue-400">{badge.icon}</span>
                    {badge.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="px-6 sm:px-8 py-6 space-y-6">
          {/* What the tour includes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                <CheckCircle2 size={14} className="text-[#2563EB] shrink-0" />
                <span>{tour.steps.length} Guided Entries</span>
              </div>
              <p className="text-[11px] text-[#64748B] leading-snug">
                Interactive spotlight over every menu page enabled for your store.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                <span>First-Visit Tips</span>
              </div>
              <p className="text-[11px] text-[#64748B] leading-snug">
                A short capability card greets you the first time you open any page.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                <CheckCircle2 size={14} className="text-indigo-600 shrink-0" />
                <span>Replay Anytime</span>
              </div>
              <p className="text-[11px] text-[#64748B] leading-snug">
                Only auto-shows on first login — replay later from Profile or Support.
              </p>
            </div>
          </div>

          {/* Recommended Quick-Start Actions */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Quick-Jump to Essential Setup
              </h3>
              <span className="text-[11px] text-slate-400">Or explore after the tour</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {quickActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => tour.quickJumpToPage(action.href)}
                  className="group text-left p-3.5 rounded-2xl border border-slate-200 hover:border-blue-300 bg-white hover:bg-blue-50/40 transition-all cursor-pointer space-y-2"
                >
                  <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 text-[#2563EB] flex items-center justify-center group-hover:scale-105 transition-transform">
                    {renderQuickStartIcon(action.iconKey)}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#0F172A] flex items-center justify-between gap-1">
                      <span className="truncate">{action.label}</span>
                      <ArrowRight
                        size={12}
                        className="text-slate-400 group-hover:text-[#2563EB] group-hover:translate-x-0.5 transition-all shrink-0"
                      />
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5 leading-snug">
                      {action.description}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Primary Professional Options */}
          <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 order-2 sm:order-1">
              <button
                type="button"
                onClick={tour.skipWelcomeKeepPageTips}
                className="text-xs font-semibold text-slate-600 hover:text-[#0F172A] transition-colors cursor-pointer"
              >
                Skip tour, keep page tips
              </button>
              <span className="text-slate-300 hidden sm:inline">•</span>
              <button
                type="button"
                onClick={tour.skipEverything}
                className="text-xs font-medium text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                Skip everything
              </button>
            </div>

            <button
              type="button"
              onClick={tour.startTour}
              className="order-1 sm:order-2 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-sm font-bold shadow-md shadow-blue-600/25 transition-all cursor-pointer shrink-0"
            >
              <Play size={15} className="fill-current" />
              <span>Start Interactive Workspace Tour</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
