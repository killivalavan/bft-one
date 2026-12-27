"use client";

import React from "react";
import { cn } from "@/lib/utils/cn";

function ShimmerBlock({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative overflow-hidden rounded-md bg-slate-200/75 motion-reduce:animate-none animate-pulse",
        className
      )}
    />
  );
}

/** Indeterminate top shimmer progress strip shown while refreshing existing rows */
export function TopRefreshShimmerBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div
      role="status"
      aria-label="Refreshing workspaces"
      className="h-0.5 w-full overflow-hidden bg-[#EFF6FF]"
    >
      <div className="h-full w-1/3 bg-[#2563EB] animate-pulse rounded-full mx-auto" />
    </div>
  );
}

/** 4-card SaaS KPI shimmer strip matching the redesigned KPI row geometry */
export function KpiStripShimmer() {
  return (
    <div
      role="status"
      aria-label="Loading platform metrics"
      className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3.5"
    >
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="rounded-xl border border-[#E2E8F0] bg-white p-3 sm:p-4 shadow-2xs flex items-start justify-between gap-2"
        >
          <div className="space-y-2.5 flex-1 min-w-0">
            <ShimmerBlock className="h-3 w-28" />
            <ShimmerBlock className="h-6 w-20" />
            <ShimmerBlock className="h-2.5 w-32" />
          </div>
          <ShimmerBlock className="h-9 w-9 rounded-lg shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** 6-column Store Directory table shimmer skeleton */
export function StoreTableShimmer({ rows = 5 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading client workspaces"
      className="w-full"
    >
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-[#F8FAFC] text-[#475569] text-[10.5px] xl:text-[11px] uppercase tracking-wider font-bold border-b border-[#E2E8F0]">
            <th className="py-3 px-3 xl:px-5">Workspace</th>
            <th className="py-3 px-2.5 xl:px-4">Plan &amp; Seats</th>
            <th className="py-3 px-2.5 xl:px-4">Store Admin</th>
            <th className="py-3 px-2.5 xl:px-4">Modules &amp; Tickets</th>
            <th className="py-3 px-2.5 xl:px-4 text-center">Status</th>
            <th className="py-3 px-3 xl:px-5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E2E8F0] bg-white">
          {Array.from({ length: rows }).map((_, idx) => (
            <tr key={idx}>
              <td className="py-3.5 px-5">
                <div className="flex items-center gap-3">
                  <ShimmerBlock className="w-9 h-9 rounded-lg shrink-0" />
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <ShimmerBlock className="h-3.5 w-36" />
                      <ShimmerBlock className="h-4 w-16 rounded" />
                    </div>
                    <ShimmerBlock className="h-2.5 w-44" />
                  </div>
                </div>
              </td>
              <td className="py-3.5 px-4">
                <div className="space-y-2">
                  <ShimmerBlock className="h-4 w-14 rounded" />
                  <ShimmerBlock className="h-2.5 w-24" />
                </div>
              </td>
              <td className="py-3.5 px-4">
                <ShimmerBlock className="h-3.5 w-36" />
              </td>
              <td className="py-3.5 px-4">
                <div className="flex items-center gap-1.5">
                  <ShimmerBlock className="h-4 w-10 rounded" />
                  <ShimmerBlock className="h-4 w-10 rounded" />
                  <ShimmerBlock className="h-5 w-16 rounded-full" />
                </div>
              </td>
              <td className="py-3.5 px-4">
                <div className="flex justify-center">
                  <ShimmerBlock className="h-6 w-18 rounded-full" />
                </div>
              </td>
              <td className="py-3.5 px-5">
                <div className="flex items-center justify-end gap-1.5">
                  <ShimmerBlock className="h-8 w-28 rounded-lg" />
                  <ShimmerBlock className="h-8 w-8 rounded-lg" />
                  <ShimmerBlock className="h-8 w-8 rounded-lg" />
                  <ShimmerBlock className="h-8 w-8 rounded-lg" />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 3-column Store Cards shimmer skeleton */
export function StoreCardsShimmer({ count = 6 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading client workspace cards"
      className="p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-[#E2E8F0] p-4 bg-white space-y-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShimmerBlock className="w-10 h-10 rounded-lg shrink-0" />
              <div className="space-y-1.5">
                <ShimmerBlock className="h-4 w-32" />
                <ShimmerBlock className="h-2.5 w-36" />
              </div>
            </div>
            <ShimmerBlock className="h-5 w-16 rounded-full" />
          </div>
          <div className="grid grid-cols-2 gap-2 p-2.5 bg-slate-50 rounded-lg border border-[#E2E8F0]">
            <ShimmerBlock className="h-8 w-full" />
            <ShimmerBlock className="h-8 w-full" />
          </div>
          <div className="flex items-center justify-between">
            <ShimmerBlock className="h-3.5 w-32" />
            <ShimmerBlock className="h-4 w-16 rounded" />
          </div>
          <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center gap-2">
            <ShimmerBlock className="h-8 flex-1 rounded-lg" />
            <ShimmerBlock className="h-8 w-8 rounded-lg" />
            <ShimmerBlock className="h-8 w-8 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}
