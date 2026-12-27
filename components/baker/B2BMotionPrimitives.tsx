"use client";

import React, { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils/cn";

export interface AnimatedNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
}

function formatIndianInteger(val: number, prefix = "", suffix = ""): string {
  const rounded = Math.round(Number.isFinite(val) ? val : 0);
  if (rounded < 0) {
    return `-${prefix}${Math.abs(rounded).toLocaleString("en-IN")}${suffix}`;
  }
  return `${prefix}${rounded.toLocaleString("en-IN")}${suffix}`;
}

/**
 * High-performance 60fps animated integer counter using requestAnimationFrame
 * directly on the DOM text node (zero React state re-renders during tween).
 */
export function AnimatedNumber({
  value,
  prefix = "",
  suffix = "",
  durationMs = 380,
  className,
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const prevValueRef = useRef<number>(0);
  const hasAnimatedMountRef = useRef<boolean>(false);
  const prefersReducedMotion = useReducedMotion();

  const safeTarget = Number.isFinite(value) ? Math.round(value) : 0;

  useEffect(() => {
    const node = spanRef.current;
    if (!node) return;

    if (prefersReducedMotion) {
      node.textContent = formatIndianInteger(safeTarget, prefix, suffix);
      prevValueRef.current = safeTarget;
      hasAnimatedMountRef.current = true;
      return;
    }

    const startValue = hasAnimatedMountRef.current ? prevValueRef.current : 0;
    hasAnimatedMountRef.current = true;

    if (startValue === safeTarget) {
      node.textContent = formatIndianInteger(safeTarget, prefix, suffix);
      prevValueRef.current = safeTarget;
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for crisp financial feel
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startValue + (safeTarget - startValue) * eased;

      if (spanRef.current) {
        spanRef.current.textContent = formatIndianInteger(current, prefix, suffix);
      }

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        prevValueRef.current = safeTarget;
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      prevValueRef.current = safeTarget;
    };
  }, [safeTarget, prefix, suffix, durationMs, prefersReducedMotion]);

  return (
    <span ref={spanRef} className={cn("tabular-nums", className)}>
      {formatIndianInteger(safeTarget, prefix, suffix)}
    </span>
  );
}

export interface CollectionRingProps {
  percentage: number;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * Animated SVG circular collection progress ring for financial KPI cards.
 */
export function CollectionRing({
  percentage,
  size = 34,
  strokeWidth = 3.5,
  className,
}: CollectionRingProps) {
  const prefersReducedMotion = useReducedMotion();
  const clamped = Math.min(100, Math.max(0, Math.round(Number.isFinite(percentage) ? percentage : 0)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    clamped >= 75 ? "#059669" : clamped >= 40 ? "#2563EB" : "#E11D48";

  return (
    <div
      className={cn("relative inline-flex items-center justify-center shrink-0", className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${clamped}% payments collected`}
      title={`${clamped}% collected in selected period`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#F1F5F9"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={prefersReducedMotion ? { strokeDashoffset: targetOffset } : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: "spring", stiffness: 110, damping: 20 }
          }
        />
      </svg>
      <span className="absolute text-[8.5px] font-black text-slate-700 tabular-nums leading-none">
        {clamped}%
      </span>
    </div>
  );
}
