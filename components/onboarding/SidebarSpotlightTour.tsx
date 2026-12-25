"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { useOnboardingTour } from "./OnboardingTourContext";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Lightbulb,
  Sparkles,
  X,
} from "lucide-react";

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_WIDTH = 360;
const CARD_FALLBACK_HEIGHT = 460;
const VIEWPORT_MARGIN = 16;

export function SidebarSpotlightTour() {
  const tour = useOnboardingTour();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [cardHeight, setCardHeight] = useState<number>(CARD_FALLBACK_HEIGHT);
  const [isDesktop, setIsDesktop] = useState(false);

  const isTourActive = tour?.phase === "tour" && Boolean(tour.currentStep);
  const currentStep = tour?.currentStep ?? null;

  const measureTarget = useCallback(() => {
    if (typeof window === "undefined" || !currentStep) return;
    const desktop = window.innerWidth >= 768;
    setIsDesktop(desktop);

    if (cardRef.current) {
      const measured = cardRef.current.getBoundingClientRect().height;
      if (measured > 0) {
        setCardHeight(measured);
      }
    }

    if (!desktop) {
      setTargetRect(null);
      return;
    }

    const selector =
      currentStep.navId === "__mode_switcher__"
        ? '[data-tour-mode-switcher="desktop"]'
        : `[data-tour-nav-id="${currentStep.navId}"]`;
    const el = document.querySelector(selector) as HTMLElement | null;

    if (!el) {
      setTargetRect(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setTargetRect(null);
      return;
    }

    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [currentStep]);

  // Scroll the highlighted sidebar entry into view whenever step changes
  useEffect(() => {
    if (!isTourActive || !currentStep || typeof window === "undefined") return;

    const scrollAndMeasure = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      if (desktop) {
        const selector =
          currentStep.navId === "__mode_switcher__"
            ? '[data-tour-mode-switcher="desktop"]'
            : `[data-tour-nav-id="${currentStep.navId}"]`;
        const el = document.querySelector(selector) as HTMLElement | null;
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
      measureTarget();
    };

    scrollAndMeasure();
    // Re-measure after sidebar expand transition or smooth scroll settles
    const t1 = window.setTimeout(measureTarget, 180);
    const t2 = window.setTimeout(measureTarget, 360);

    window.addEventListener("resize", measureTarget);
    window.addEventListener("scroll", measureTarget, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("resize", measureTarget);
      window.removeEventListener("scroll", measureTarget, true);
    };
  }, [isTourActive, currentStep, measureTarget]);

  // Lock background page scroll while spotlight tour is active
  useEffect(() => {
    if (!isTourActive) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isTourActive]);

  // Keyboard navigation
  useEffect(() => {
    if (!isTourActive || !tour) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        tour.nextStep();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        tour.prevStep();
      } else if (e.key === "Escape") {
        e.preventDefault();
        tour.finishTour();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTourActive, tour]);

  if (!isTourActive || !tour || !currentStep) return null;

  const isFirst = tour.stepIndex === 0;
  const isLast = tour.stepIndex === tour.steps.length - 1;
  const progressPct = Math.round(((tour.stepIndex + 1) / Math.max(1, tour.steps.length)) * 100);

  // Compute safe anchored position for the desktop floating card using actual measured height
  let cardStyle: React.CSSProperties = {};
  if (isDesktop && targetRect && typeof window !== "undefined") {
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const desiredLeft = targetRect.left + targetRect.width + 20;
    const maxLeft = Math.max(VIEWPORT_MARGIN, viewportW - CARD_WIDTH - VIEWPORT_MARGIN);
    const left = Math.min(desiredLeft, maxLeft);

    const effectiveHeight = Math.min(cardHeight, viewportH - VIEWPORT_MARGIN * 2);
    const idealTop = targetRect.top - 12;
    const maxTop = Math.max(VIEWPORT_MARGIN, viewportH - effectiveHeight - VIEWPORT_MARGIN);
    const top = Math.max(VIEWPORT_MARGIN, Math.min(idealTop, maxTop));

    cardStyle = {
      position: "fixed",
      top,
      left,
      width: CARD_WIDTH,
      maxHeight: `calc(100dvh - ${VIEWPORT_MARGIN * 2}px)`,
      overflowY: "auto",
    };
  }

  return (
    <div
      className="fixed inset-0 z-[95]"
      role="dialog"
      aria-modal="true"
      aria-label={`Workspace tour step ${tour.stepIndex + 1} of ${tour.steps.length}: ${currentStep.title}`}
    >
      {/* Dimmed backdrop — desktop uses spotlight cutout ring via massive box-shadow */}
      {isDesktop && targetRect ? (
        <>
          <div
            className="fixed inset-0 bg-transparent"
            onClick={tour.finishTour}
            aria-hidden="true"
          />
          <div
            className="fixed rounded-xl pointer-events-none transition-all duration-200 ease-out ring-2 ring-blue-400 shadow-[0_0_0_9999px_rgba(11,19,43,0.68),0_0_28px_rgba(59,130,246,0.55)]"
            style={{
              top: targetRect.top - 4,
              left: targetRect.left - 4,
              width: targetRect.width + 8,
              height: targetRect.height + 8,
            }}
            aria-hidden="true"
          />
        </>
      ) : (
        <div
          className="fixed inset-0 bg-slate-950/72 backdrop-blur-[2px]"
          onClick={tour.finishTour}
          aria-hidden="true"
        />
      )}

      {/* Anchored Card (Desktop) or Responsive Sheet (Mobile) */}
      <div
        ref={cardRef}
        style={isDesktop && targetRect ? cardStyle : undefined}
        className={
          isDesktop && targetRect
            ? "z-[96] rounded-2xl bg-white border border-slate-200 shadow-[0_24px_60px_rgba(11,19,43,0.45)] overflow-y-auto animate-in fade-in zoom-in-95 duration-150"
            : "fixed inset-x-3 bottom-3 max-h-[calc(100dvh-24px)] overflow-y-auto sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-[400px] z-[96] rounded-3xl bg-white border border-slate-200 shadow-[0_24px_60px_rgba(11,19,43,0.5)] animate-in fade-in slide-in-from-bottom-4 duration-200"
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Progress Bar */}
        <div className="h-1 w-full bg-slate-100">
          <div
            className="h-full bg-[#2563EB] transition-all duration-200 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-4 sm:p-5 space-y-3.5">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200/80 text-[10px] font-extrabold uppercase tracking-wider text-[#2563EB]">
                  <Sparkles size={10} />
                  {currentStep.categoryLabel}
                </span>
                <span className="text-[11px] font-semibold text-slate-400">
                  Step {tour.stepIndex + 1} of {tour.steps.length}
                </span>
              </div>
              <h3 className="text-base font-extrabold text-[#0F172A] leading-snug">
                {currentStep.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={tour.finishTour}
              aria-label="Close workspace tour"
              className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <p className="text-xs text-[#475569] leading-relaxed">{currentStep.tagline}</p>

          {/* Capabilities */}
          <ul className="space-y-1.5">
            {currentStep.capabilities.map((cap, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 text-[11.5px] text-[#1E293B] leading-snug"
              >
                <CheckCircle2 size={14} className="text-[#2563EB] shrink-0 mt-0.5" />
                <span>{cap}</span>
              </li>
            ))}
          </ul>

          {/* Pro Tip */}
          <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50/90 border border-amber-200/70 text-[11px] text-amber-900 leading-snug">
            <Lightbulb size={14} className="text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong className="font-bold">Pro tip:</strong> {currentStep.proTip}
            </span>
          </div>

          {/* Open Page Shortcut */}
          {currentStep.navId !== "__mode_switcher__" && (
            <button
              type="button"
              onClick={tour.openCurrentStepPage}
              className="w-full py-2 px-3 rounded-xl bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 text-xs font-semibold text-[#0F172A] hover:text-[#2563EB] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>{currentStep.primaryActionLabel || `Open ${currentStep.title}`}</span>
              <ExternalLink size={12} />
            </button>
          )}

          {/* Navigation Controls */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
            <button
              type="button"
              onClick={tour.finishTour}
              className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
            >
              Skip tour
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={tour.prevStep}
                disabled={isFirst}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ArrowLeft size={13} />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={tour.nextStep}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white shadow-xs transition-colors cursor-pointer"
              >
                <span>{isLast ? "Finish Tour" : "Next"}</span>
                {!isLast && <ArrowRight size={13} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
