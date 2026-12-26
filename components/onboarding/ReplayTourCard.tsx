"use client";

import React from "react";
import { useOnboardingTour } from "./OnboardingTourContext";
import { Play, RotateCcw, Sparkles } from "lucide-react";

export function ReplayTourCard() {
  const tour = useOnboardingTour();

  if (!tour || !tour.isEligibleAdmin) {
    return null;
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
          <Sparkles size={17} />
        </div>
        <div className="min-w-0">
          <h2 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">
            Workspace Walkthrough &amp; Interactive Demo
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 truncate sm:whitespace-normal">
            Replay the guided sidebar tour anytime or restore first-visit tips across pages.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => tour.replayTour({ mode: "tour" })}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Play size={12} className="fill-current" />
          <span>Replay Guided Tour</span>
        </button>
        <button
          type="button"
          onClick={() => tour.replayTour({ resetPageTips: true, mode: "welcome" })}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw size={12} />
          <span>Reset Page Tips</span>
        </button>
      </div>
    </div>
  );
}
