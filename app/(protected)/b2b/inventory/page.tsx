"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function B2BInventoryRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/b2b/products");
  }, [router]);

  return null;
}
