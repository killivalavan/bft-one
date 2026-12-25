"use client";

import { CreditCard } from "lucide-react";
import { MySubscriptionView } from "@/components/admin/MySubscriptionView";
import { useTenant } from "@/lib/context/TenantContext";

export default function AdminSubscriptionPage() {
  const { business } = useTenant();

  return (
    <div className="max-w-5xl mx-auto px-1 sm:px-2 py-2 sm:py-4 space-y-5">
      <div className="flex items-center gap-3.5">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-center shadow-sm shadow-blue-600/20 shrink-0">
          <CreditCard size={20} className="shrink-0" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
            My Subscription
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5 truncate">
            {business?.name || "Store Operations"} — Plan entitlements, usage limits &amp; renewal requests
          </p>
        </div>
      </div>

      <MySubscriptionView />
    </div>
  );
}

