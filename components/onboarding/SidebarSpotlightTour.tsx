"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { useOnboardingTour } from "./OnboardingTourContext";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Lightbulb,
  X,
} from "lucide-react";

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_WIDTH = 312;
const CARD_FALLBACK_HEIGHT = 210;
const VIEWPORT_MARGIN = 16;

export function SidebarSpotlightTour() {
  const tour = useOnboardingTour();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [cardHeight, setCardHeight] = useState<number>(CARD_FALLBACK_HEIGHT);
  const [isDesktop, setIsDesktop] = useState(false);

  const isTourActive = tour?.phase === "tour" && Boolean(tour.currentStep);
  const currentStep = tour?.currentStep ?? null;

  const getTargetElement = useCallback(
    (desktop: boolean, navId: string): HTMLElement | null => {
      if (navId === "__mode_switcher__") {
        return document.querySelector(
          desktop ? '[data-tour-mode-switcher="desktop"]' : '[data-tour-mode-switcher="mobile"]'
        ) as HTMLElement | null;
      }
      const sidebarScope = desktop
        ? '[data-tour-sidebar="desktop"]'
        : '[data-tour-sidebar="mobile"]';
      return document.querySelector(
        `${sidebarScope} [data-tour-nav-id="${navId}"]`
      ) as HTMLElement | null;
    },
    []
  );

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

    const el = getTargetElement(desktop, currentStep.navId);

    if (!el) {
      setTargetRect(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setTargetRect(null);
      return;
    }

    // Ignore off-screen drawer while it is still sliding in from the left on mobile
    if (!desktop && rect.right <= 8) {
      setTargetRect(null);
      return;
    }

    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [currentStep, getTargetElement]);

  // Scroll the highlighted sidebar entry into view whenever step changes
  useEffect(() => {
    if (!isTourActive || !currentStep || typeof window === "undefined") return;

    const scrollAndMeasure = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      const el = getTargetElement(desktop, currentStep.navId);
      if (el) {
        el.scrollIntoView({
          behavior: "smooth",
          block: desktop ? "nearest" : "start",
        });
      }
      measureTarget();
    };

    scrollAndMeasure();
    // Re-measure after sidebar expand / mobile drawer slide-in transition and smooth scroll settle
    const t1 = window.setTimeout(measureTarget, 120);
    const t2 = window.setTimeout(scrollAndMeasure, 320);
    const t3 = window.setTimeout(measureTarget, 480);

    window.addEventListener("resize", measureTarget);
    window.addEventListener("scroll", measureTarget, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener("resize", measureTarget);
      window.removeEventListener("scroll", measureTarget, true);
    };
  }, [isTourActive, currentStep, measureTarget, getTargetElement]);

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

  // On mobile, place the sheet at the top if the spotlighted item would be covered by the bottom sheet
  const mobileCardAtTop = Boolean(
    !isDesktop &&
      targetRect &&
      typeof window !== "undefined" &&
      targetRect.top + targetRect.height > window.innerHeight - cardHeight - 24
  );

  return (
    <div
      className="fixed inset-0 z-[95]"
      role="dialog"
      aria-modal="true"
      aria-label={`Workspace tour step ${tour.stepIndex + 1} of ${tour.steps.length}: ${currentStep.title}`}
    >
      {/* Dimmed backdrop — uses spotlight cutout ring via massive box-shadow on both desktop and open mobile drawer */}
      {targetRect ? (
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
            : `fixed inset-x-3 ${mobileCardAtTop ? "top-3" : "bottom-3"} mx-auto max-w-[400px] max-h-[calc(100dvh-24px)] overflow-y-auto z-[96] rounded-3xl bg-white border border-slate-200 shadow-[0_24px_60px_rgba(11,19,43,0.5)] animate-in fade-in slide-in-from-bottom-4 duration-200`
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

        <div className="p-4 space-y-3">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  {currentStep.categoryLabel}
                </span>
                <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                  {tour.stepIndex + 1} / {tour.steps.length}
                </span>
              </div>
              <h3 className="text-[15px] font-extrabold text-slate-900 leading-snug tracking-tight">
                {currentStep.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={tour.finishTour}
              aria-label="Close workspace tour"
              className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>

          {/* Crisp 1-2 line summary */}
          <p className="text-xs text-slate-600 leading-relaxed">
            {currentStep.tagline}
          </p>

          {/* Subtle single-line tip */}
          {currentStep.proTip && (
            <div className="flex items-start gap-2 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] text-slate-600 leading-snug">
              <Lightbulb size={13} className="text-amber-500 shrink-0 mt-0.5" />
              <span>{currentStep.proTip}</span>
            </div>
          )}

          {/* Compact Footer Controls */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={tour.finishTour}
                className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                Skip
              </button>
              {currentStep.navId !== "__mode_switcher__" && (
                <button
                  type="button"
                  onClick={tour.openCurrentStepPage}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-700 transition-colors cursor-pointer"
                >
                  <span>Open</span>
                  <ExternalLink size={11} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={tour.prevStep}
                disabled={isFirst}
                aria-label="Previous step"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ArrowLeft size={13} />
              </button>
              <button
                type="button"
                onClick={tour.nextStep}
                className="inline-flex items-center gap-1 px-3.5 h-8 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white shadow-xs transition-colors cursor-pointer"
              >
                <span>{isLast ? "Done" : "Next"}</span>
                {!isLast && <ArrowRight size={13} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
