"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useIsStoreAdmin } from "@/lib/hooks/useIsStoreAdmin";
import {
  Building2,
  CreditCard,
  LayoutDashboard,
  Send,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { runClientDataMigration } from "@/lib/services/dataMigrationService";
import { useB2BWorkspace } from "@/lib/hooks/useB2BData";
import { cn } from "@/lib/utils/cn";
import { BoldFilledLock } from "@/components/ui/BoldFilledLock";
import { AdminOnlyLockModal } from "@/components/ui/AdminOnlyLockModal";

export default function BakerLayout({ children }: { children: React.ReactNode }) {
  const { isModuleEnabled, loading, business } = useTenant();
  const { isAdmin } = useIsStoreAdmin();
  const [lockedTabName, setLockedTabName] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname() || "";

  const mobileTabs = [
    {
      href: "/b2b",
      label: "Hub",
      icon: LayoutDashboard,
      active: pathname === "/b2b" || pathname === "/baker",
    },
    {
      href: "/b2b/customers",
      label: "Clients",
      icon: Building2,
      adminOnly: true,
      active: pathname.startsWith("/b2b/customers"),
    },
    {
      href: "/b2b/dispatch",
      label: "Dispatch",
      icon: Send,
      active: pathname.startsWith("/b2b/dispatch"),
      isCenter: true,
    },
    {
      href: "/b2b/payments",
      label: "Payments",
      icon: CreditCard,
      active: pathname.startsWith("/b2b/payments"),
    },
    {
      href: "/b2b/reports",
      label: "Reports",
      icon: TrendingUp,
      adminOnly: true,
      active: pathname.startsWith("/b2b/reports"),
    },
  ];

  const isBakerEnabled = isModuleEnabled ? isModuleEnabled("baker_mode") : false;
  const activeBizId = business?.id || "default";

  // Pre-warm TanStack Query cache for instant child page navigation
  const { data: workspaceData } = useB2BWorkspace(activeBizId);

  // Background migration: non-destructively backs up and migrates any local storage data to Supabase
  useEffect(() => {
    if (typeof window !== "undefined" && activeBizId && activeBizId !== "default") {
      runClientDataMigration(activeBizId);
    }
  }, [activeBizId]);

  // Synchronize cloud state into local storage cache for instant 0ms offline rendering
  useEffect(() => {
    if (typeof window !== "undefined" && workspaceData && activeBizId && activeBizId !== "default") {
      try {
        if (Array.isArray(workspaceData.invoices)) {
          localStorage.setItem(`bftone_b2b_dispatches_${activeBizId}`, JSON.stringify(workspaceData.invoices));
          localStorage.setItem(`bftone_invoices_${activeBizId}`, JSON.stringify(workspaceData.invoices));
        }
        if (Array.isArray(workspaceData.products)) {
          localStorage.setItem(`bftone_baker_products_${activeBizId}`, JSON.stringify(workspaceData.products));
        }
        if (Array.isArray(workspaceData.stores)) {
          localStorage.setItem(`bftone_customers_${activeBizId}`, JSON.stringify(workspaceData.stores));
        }
        if (Array.isArray(workspaceData.payments)) {
          localStorage.setItem(`bftone_baker_payments_${activeBizId}`, JSON.stringify(workspaceData.payments));
        }
        if (Array.isArray(workspaceData.expenses)) {
          localStorage.setItem(`bftone_baker_expenses_${activeBizId}`, JSON.stringify(workspaceData.expenses));
        }
        if (Array.isArray(workspaceData.broadcasts)) {
          localStorage.setItem(`bftone_baker_broadcasts_${activeBizId}`, JSON.stringify(workspaceData.broadcasts));
        }
      } catch {}
    }
  }, [workspaceData, activeBizId]);

  useEffect(() => {
    if (!loading && !isBakerEnabled) {
      router.replace("/");
    }
  }, [isBakerEnabled, loading, router]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-3">
        <div className="w-9 h-9 rounded-full border-3 border-blue-600 border-t-transparent animate-spin" />
        <span className="text-xs font-semibold text-slate-500 tracking-tight">Loading B2B Supply Workspace...</span>
      </div>
    );
  }

  if (!isBakerEnabled) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 bg-[#F8FAFC]">
        <div className="max-w-md w-full p-8 rounded-3xl bg-white border border-slate-200 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 mx-auto flex items-center justify-center">
            <ShieldAlert size={24} />
          </div>
          <h2 className="text-base font-bold text-[#0F172A]">B2B Supply Restricted</h2>
          <p className="text-xs text-slate-500">
            This module is currently disabled for your store. Super Admins can enable B2B Supply Mode from the CounterCub Master Dashboard.
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
          >
            Return to Cafe Command Center
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </div>

      <nav
        aria-label="B2B Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/98 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] pb-[max(0.25rem,env(safe-area-inset-bottom))]"
      >
        <div className={cn("grid items-center h-16 px-1", isAdmin ? "grid-cols-5" : "grid-cols-3")}>
          {mobileTabs.filter((tab) => !tab.adminOnly || isAdmin).map((tab) => {
            const Icon = tab.icon;
            if (tab.isCenter) {
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={tab.active ? "page" : undefined}
                  className="h-full min-h-[48px] flex flex-col items-center justify-center -mt-6"
                >
                  <span
                    className={cn(
                      "w-11 h-11 rounded-2xl flex items-center justify-center shadow-md transition-transform active:scale-95",
                      tab.active
                        ? "bg-[#1D4ED8] text-white ring-4 ring-blue-100"
                        : "bg-[#2563EB] text-white"
                    )}
                  >
                    <Icon size={20} strokeWidth={2.4} aria-hidden="true" />
                  </span>
                  <span
                    className={cn(
                      "text-[10px] mt-1 leading-none whitespace-nowrap",
                      tab.active ? "text-[#2563EB] font-extrabold" : "text-slate-600 font-bold"
                    )}
                  >
                    {tab.label}
                  </span>
                </Link>
              );
            }

            const isLocked = Boolean(tab.adminOnly && !isAdmin);

            if (isLocked) {
              return (
                <button
                  key={tab.href}
                  type="button"
                  onClick={() => setLockedTabName(tab.label)}
                  className="h-full flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors relative text-slate-400 cursor-pointer"
                >
                  <div className="relative">
                    <Icon size={20} strokeWidth={2} aria-hidden="true" />
                    <span className="absolute -top-1 -right-2 w-3.5 h-3.5 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center ring-1 ring-amber-300">
                      <BoldFilledLock size={8} />
                    </span>
                  </div>
                  <span className="text-[10px] mt-1 leading-none whitespace-nowrap font-semibold">
                    {tab.label}
                  </span>
                </button>
              );
            }

            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={tab.active ? "page" : undefined}
                className={cn(
                  "h-full flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors relative",
                  tab.active ? "text-[#2563EB]" : "text-slate-500 hover:text-slate-800"
                )}
              >
                <Icon size={20} strokeWidth={tab.active ? 2.4 : 2} aria-hidden="true" />
                <span
                  className={cn(
                    "text-[10px] mt-1 leading-none whitespace-nowrap",
                    tab.active ? "font-extrabold" : "font-semibold"
                  )}
                >
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
      <AdminOnlyLockModal
        isOpen={Boolean(lockedTabName)}
        onClose={() => setLockedTabName(null)}
        sectionName={lockedTabName || undefined}
      />
    </>
  );
}
