"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useIsStoreAdmin } from "@/lib/hooks/useIsStoreAdmin";
import { useB2CWorkspace } from "@/lib/hooks/useB2CData";
import { buildDailyRunSheet } from "@/lib/services/b2cEngine";
import { toLocalDateIso } from "@/lib/services/b2cAnalytics";
import { SyncStatusBadge } from "@/components/offline/SyncStatusBadge";
import { getBusinessStoreId } from "@/lib/utils/storeIdGenerator";
import { cn } from "@/lib/utils/cn";
import { BoldFilledLock } from "@/components/ui/BoldFilledLock";
import { AdminOnlyLockModal } from "@/components/ui/AdminOnlyLockModal";
import {
  ClipboardCheck,
  PlusCircle,
  Users,
  Package,
  Wallet,
  Menu,
  ArrowLeftRight,
} from "lucide-react";

export function B2CMobileShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { business, isModuleEnabled } = useTenant();
  const { isAdmin } = useIsStoreAdmin();
  const [lockedTabName, setLockedTabName] = useState<string | null>(null);
  const bizId = business?.id || "default";
  const { data: workspace } = useB2CWorkspace(bizId);

  const isBillingEnabled = isModuleEnabled ? isModuleEnabled("billing") : false;
  const isBakerEnabled = isModuleEnabled ? isModuleEnabled("baker_mode") : false;
  const hasOtherModes = isBillingEnabled || isBakerEnabled;

  const { storeId } = getBusinessStoreId(business);

  const pendingDropsCount = useMemo(() => {
    if (!workspace) return 0;
    const todayIso = toLocalDateIso();
    const sheet = buildDailyRunSheet(workspace.customers || [], workspace.deliveries || [], todayIso);
    return sheet.filter((row) => !row.deliveredToday).length;
  }, [workspace]);

  const handleQuickSwitchMode = () => {
    const nextMode = isBillingEnabled ? "cafe" : "baker";
    try {
      localStorage.setItem("seyalpro_app_mode", nextMode);
      localStorage.setItem("countercub_app_mode", nextMode);
      window.dispatchEvent(new CustomEvent("seyalpro_mode_change", { detail: { mode: nextMode } }));
    } catch {}
    router.push(nextMode === "baker" ? "/b2b" : "/");
  };

  const handleOpenMobileMenu = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("countercub_open_mobile_drawer"));
    }
  };

  const tabs = [
    {
      href: "/b2c",
      label: "Route",
      icon: ClipboardCheck,
      badge: pendingDropsCount > 0 ? pendingDropsCount : undefined,
      active: pathname === "/b2c",
    },
    {
      href: "/b2c/customers",
      label: "Customers",
      icon: Users,
      active: pathname.startsWith("/b2c/customers"),
    },
    {
      href: "/b2c/sell",
      label: "Quick Sale",
      icon: PlusCircle,
      isCenter: true,
      active: pathname.startsWith("/b2c/sell"),
    },
    {
      href: "/b2c/products",
      label: "Items",
      icon: Package,
      adminOnly: true,
      active: pathname.startsWith("/b2c/products"),
    },
    {
      href: "/b2c/money",
      label: "Sales",
      icon: Wallet,
      adminOnly: true,
      active: pathname.startsWith("/b2c/money"),
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      {/* Compact Mobile-First Header (hidden on md+ where AdminSidebar is shown) */}
      <header className="md:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] pt-[env(safe-area-inset-top)] shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-3.5 h-[60px] flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={handleOpenMobileMenu}
              aria-label="Open Navigation Menu"
              title="Open Navigation Menu"
              className="w-11 h-11 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 text-[#0F172A] flex items-center justify-center border border-[#E2E8F0] shadow-2xs shrink-0 cursor-pointer transition-colors"
            >
              <Menu size={19} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <Link href="/b2c" className="min-w-0 flex-1 group">
              <div className="text-[14px] font-extrabold text-[#0F172A] tracking-tight truncate leading-tight">
                {business?.name || "B2C Delivery"}
              </div>
              {storeId && (
                <div className="text-[11px] font-semibold text-[#64748B] truncate leading-tight mt-0.5">
                  {storeId}
                </div>
              )}
            </Link>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <SyncStatusBadge variant="compact" />
            {hasOtherModes && (
              <button
                type="button"
                onClick={handleQuickSwitchMode}
                className="h-9 min-w-[44px] px-2.5 rounded-full bg-[#EFF6FF] hover:bg-blue-100 active:bg-blue-200/60 text-[#1D4ED8] text-[11px] font-extrabold inline-flex items-center justify-center gap-1 border border-[#BFDBFE] cursor-pointer transition-colors"
                title="Switch Operating Mode"
              >
                <ArrowLeftRight size={13} aria-hidden="true" />
                <span>{isBillingEnabled ? "POS" : "B2B"}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 md:px-6 pt-3 sm:pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-6">
        {children}
      </div>

      {/* Mobile Sticky 5-Tab Thumb-Zone Bottom Bar */}
      <nav
        aria-label="B2C Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/98 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] pb-[max(0.25rem,env(safe-area-inset-bottom))]"
      >
        <div className={cn("grid items-center h-16 px-1", isAdmin ? "grid-cols-5" : "grid-cols-3")}>
          {tabs.filter((tab) => !tab.adminOnly || isAdmin).map((tab) => {
            const Icon = tab.icon;
            if (tab.isCenter) {
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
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
                    <Icon size={22} aria-hidden="true" />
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
                className={cn(
                  "h-full flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors relative",
                  tab.active ? "text-[#2563EB]" : "text-slate-500 hover:text-slate-800"
                )}
              >
                <div className="relative">
                  <Icon size={20} strokeWidth={tab.active ? 2.4 : 2} aria-hidden="true" />
                  {tab.badge !== undefined && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center ring-2 ring-white">
                      {tab.badge > 99 ? "99+" : tab.badge}
                    </span>
                  )}
                </div>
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
    </div>
  );
}
