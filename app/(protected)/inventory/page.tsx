"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function InventoryRedirectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const qs = searchParams?.toString();
    router.replace(qs ? `/products?${qs}` : "/products");
  }, [router, searchParams]);

  return (
    <div className="min-h-[50vh] flex flex-col items-center justify-center gap-2 text-slate-500">
      <Loader2 size={22} className="animate-spin text-[#2563EB]" />
      <p className="text-xs font-bold">Opening Menu &amp; Inventory...</p>
    </div>
  );
}
