"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTenant } from "@/lib/context/TenantContext";
import { useB2CWorkspace } from "@/lib/hooks/useB2CData";
import { B2CMobileShell } from "@/components/b2c/B2CMobileShell";
import { ShieldAlert } from "lucide-react";

export default function B2CLayout({ children }: { children: React.ReactNode }) {
  const { isModuleEnabled, loading, business } = useTenant();
  const router = useRouter();

  const isB2CEnabled = isModuleEnabled ? isModuleEnabled("b2c_mode") : false;
  const bizId = business?.id || "default";

  // Pre-warm B2C workspace cache for 0ms tab switches
  useB2CWorkspace(isB2CEnabled ? bizId : undefined);

  useEffect(() => {
    if (!loading && !isB2CEnabled) {
      router.replace("/");
    }
  }, [isB2CEnabled, loading, router]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-3">
        <div className="w-9 h-9 rounded-full border-3 border-[#2563EB] border-t-transparent animate-spin" />
        <span className="text-xs font-semibold text-slate-500">Loading B2C Mobile Workspace...</span>
      </div>
    );
  }

  if (!isB2CEnabled) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 bg-[#F8FAFC]">
        <div className="max-w-md w-full p-7 rounded-3xl bg-white border border-slate-200 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] mx-auto flex items-center justify-center">
            <ShieldAlert size={24} />
          </div>
          <h2 className="text-base font-bold text-[#0F172A]">B2C Delivery Mode Disabled</h2>
          <p className="text-xs text-slate-500">
            Super Admins can enable B2C Home Delivery Mode for your store in the CounterCub Master Dashboard.
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold transition cursor-pointer"
          >
            Go Back Home
          </Link>
        </div>
      </div>
    );
  }

  return <B2CMobileShell>{children}</B2CMobileShell>;
}
