"use client";

import React from "react";
import { CounterCubMark } from "@/components/ui/SeyalLogo";
import { cn } from "@/lib/utils/cn";

const STEP_COUNT = 7;
const STEP_DELAY_S = 0.22;

// A cub walking left -> right below the tagline, spanning the exact width of "Business Operating System":
// alternating left/right paws, toes pointing right.
const STEPS = Array.from({ length: STEP_COUNT }, (_, i) => ({
  left: `${(i / (STEP_COUNT - 1)) * 100}%`,
  y: i % 2 === 0 ? 6 : -6,
  r: 90 + (i % 2 === 0 ? 8 : -8),
  delay: `${i * STEP_DELAY_S}s`,
}));

/** Full-screen CounterCub splash shown only on the initial app open. */
export function BrandSplash({ leaving = false }: { leaving?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading CounterCub"
      className={cn(
        "fixed inset-0 z-[9999] overflow-hidden bg-[#F8FAFC] select-none transition-all duration-350 ease-out",
        leaving ? "opacity-0 scale-[1.02] pointer-events-none" : "opacity-100"
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(37,99,235,0.10),transparent_55%)]"
      />

      {/* Centered logo + wordmark, paw trail walking left -> right below */}
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <div className="cc-logo-pop">
          <div className="cc-breathe w-24 h-24 rounded-[28px] bg-white border border-blue-100 shadow-[0_12px_40px_-12px_rgba(37,99,235,0.45)] flex items-center justify-center">
            <CounterCubMark size={56} className="text-[#2563EB]" />
          </div>
        </div>

        <div className="flex flex-col items-center">
          <h1 className="cc-fade-up mt-6 text-3xl font-extrabold tracking-tight leading-none text-[#0F172A]">
            Counter<span className="font-black text-[#2563EB]">Cub</span>
          </h1>
          <div className="inline-flex flex-col items-stretch">
            <p className="cc-fade-up mt-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500 whitespace-nowrap">
              Business Operating System
            </p>
            {/* Same exact width as "Business Operating System"; inset by half a paw so prints align flush with start/end */}
            <div aria-hidden="true" className="relative mt-7 h-8 w-full px-[7px]">
              <div className="relative h-full">
                {STEPS.map((s, i) => (
                  <span
                    key={i}
                    className="cc-paw-walk absolute top-1/2 -mt-[7px] -ml-[7px]"
                    style={{
                      left: s.left,
                      transform: `translateY(${s.y}px) rotate(${s.r}deg)`,
                      animationDelay: s.delay,
                    }}
                  >
                    <CounterCubMark size={14} className="text-[#2563EB]" />
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default BrandSplash;
