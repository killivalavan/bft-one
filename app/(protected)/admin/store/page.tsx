"use client";

import { Store } from "lucide-react";
import { StoreSettings } from "@/components/admin/StoreSettings";
import { useTenant } from "@/lib/context/TenantContext";

export default function AdminStoreSettingsPage() {
  const { business } = useTenant();

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-8">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shadow-2xs shrink-0">
          <Store size={20} className="shrink-0" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-black text-[#0F172A] tracking-tight leading-tight">
            Business Profile
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5 truncate">
            {business?.name || "Store Operations"} · Branding, billing details &amp; store geofence
          </p>
        </div>
      </div>

      <StoreSettings />
    </div>
  );
}
