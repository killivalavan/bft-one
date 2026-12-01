"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useB2CWorkspace } from "@/lib/hooks/useB2CData";
import { buildDailyRunSheet } from "@/lib/services/b2cEngine";
import { toLocalDateIso } from "@/lib/services/b2cAnalytics";
import { SyncStatusBadge } from "@/components/offline/SyncStatusBadge";
import { cn } from "@/lib/utils/cn";
import {
  ClipboardCheck,
  PlusCircle,
  Users,
  Package,
  Wallet,
  PanelLeftOpen,
  ArrowLeftRight,
} from "lucide-react";

export function B2CMobileShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { business, isModuleEnabled } = useTenant();
  const bizId = business?.id || "default";
  const { data: workspace } = useB2CWorkspace(bizId);

  const isBillingEnabled = isModuleEnabled ? isModuleEnabled("billing") : false;
  const isBakerEnabled = isModuleEnabled ? isModuleEnabled("baker_mode") : false;
  const hasOtherModes = isBillingEnabled || isBakerEnabled;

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
      label: "Today",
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
      active: pathname.startsWith("/b2c/products"),
    },
    {
      href: "/b2c/money",
      label: "Money",
      icon: Wallet,
      active: pathname.startsWith("/b2c/money"),
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      {/* Compact Mobile-First Header (hidden on md+ where AdminSidebar is shown) */}
      <header className="md:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-3 h-14 flex items-center justify-between gap-2 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleOpenMobileMenu}
            aria-label="Open Navigation Menu"
            title="Open Navigation Menu"
            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-[#2563EB] flex items-center justify-center border border-slate-200/80 shadow-2xs shrink-0 cursor-pointer transition"
          >
            <PanelLeftOpen size={18} aria-hidden="true" />
          </button>
          <Link href="/b2c" className="min-w-0 flex-1">
            <div className="text-sm font-black text-[#0F172A] truncate leading-tight">
              {business?.name || "B2C Delivery"}
            </div>
          </Link>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <SyncStatusBadge />
          {hasOtherModes && (
            <button
              type="button"
              onClick={handleQuickSwitchMode}
              className="h-9 px-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#1E40AF] text-[11px] font-extrabold inline-flex items-center gap-1 border border-blue-200 cursor-pointer"
              title="Switch Operating Mode"
            >
              <ArrowLeftRight size={13} aria-hidden="true" />
              <span>{isBillingEnabled ? "POS" : "B2B"}</span>
            </button>
          )}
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
        <div className="grid grid-cols-5 items-center h-16 px-1">
          {tabs.map((tab) => {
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
    </div>
  );
}
