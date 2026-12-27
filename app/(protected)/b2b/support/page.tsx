"use client";

import React from "react";
import RaiseIssueModal from "@/components/support/RaiseIssueModal";
import { ReplayTourCard } from "@/components/onboarding/ReplayTourCard";
import { InstallAppDemoCard } from "@/components/offline/MobileAppInstallPrompt";
import { LifeBuoy, ShieldCheck } from "lucide-react";
import { useTenant } from "@/lib/context/TenantContext";

export default function BakerSupportPage() {
  const { business } = useTenant();

  return (
    <div className="w-full max-w-6xl group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-4 pb-8">
      {/* Unified Page Header */}
      <div className="sticky top-14 md:top-0 z-20 w-full bg-[#F8FAFC] pt-1.5 sm:pt-2 md:pt-3 pb-2 transition-all">
        <div className="w-full px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
              <LifeBuoy size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                  Help &amp; Support
                </h1>
                {business?.name && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
                    {business.name}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 hidden sm:block mt-0.5">
                Track raised tickets, report technical issues, or request features from CounterCub engineering.
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-full border border-emerald-200 shrink-0 self-start sm:self-auto">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <ShieldCheck size={13} className="text-emerald-600 shrink-0" />
            <span>Support Desk Active</span>
          </div>
        </div>
      </div>

      {/* Main Support Workspace */}
      <div className="w-full space-y-4">
        <RaiseIssueModal isOpen={true} isInline={true} onClose={() => {}} />
        <ReplayTourCard />
        <InstallAppDemoCard />
      </div>
    </div>
  );
}
