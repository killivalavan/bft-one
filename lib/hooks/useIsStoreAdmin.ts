"use client";

import { useProfile } from "@/lib/hooks/useProfile";

export function useIsStoreAdmin() {
  const { flags, loading } = useProfile();
  return {
    isAdmin: Boolean(flags?.isAdmin || flags?.isSuperAdmin),
    loading,
  };
}
