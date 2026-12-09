"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function B2CInventoryRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/b2c/products");
  }, [router]);

  return null;
}
