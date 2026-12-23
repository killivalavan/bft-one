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
    <div className="rounded-3xl bg-gradient-to-r from-[#0B132B] via-[#111D42] to-[#1E3A8A] text-white border border-slate-800 shadow-sm p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="flex items-start gap-3.5 min-w-0">
        <div className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-400/30 text-blue-300 flex items-center justify-center shrink-0">
          <Sparkles size={19} />
        </div>
        <div className="min-w-0 space-y-1">
          <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
            Workspace Walkthrough &amp; Interactive Demo
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
            Need a quick refresher on every page in your sidebar? Replay the guided spotlight tour anytime or bring back the first-visit capability cards across all pages.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => tour.replayTour({ mode: "tour" })}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
        >
          <Play size={13} className="fill-current" />
          <span>Replay Guided Tour</span>
        </button>
        <button
          type="button"
          onClick={() => tour.replayTour({ resetPageTips: true, mode: "welcome" })}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw size={13} />
          <span>Reset Page Intro Cards</span>
        </button>
      </div>
    </div>
  );
}
