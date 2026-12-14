"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import {
  STORES,
  bulkPutItems,
  type LocalCategory,
  type LocalProduct,
} from "@/lib/offline/db";

export interface PosCategory {
  id: string;
  business_id?: string;
  name: string;
  icon_emoji: string;
  icon_url?: string | null;
}

export interface PosProduct {
  id: string;
  business_id?: string;
  name: string;
  price_cents: number;
  selling_price: number;
  making_cost?: number;
  unit_profit?: number;
  profit_margin_pct?: number;
  category_id: string | null;
  unit_label: string;
  unit: string;
  subtitle: string;
  image_url?: string | null;
  active: boolean;
  is_active: boolean;
}

export interface PosCatalogResponse {
  ok: boolean;
  products: PosProduct[];
  categories: PosCategory[];
}

const EMPTY_CATALOG: PosCatalogResponse = {
  ok: true,
  products: [],
  categories: [],
};

function isValidBizId(bizId: string | undefined): bizId is string {
  return Boolean(bizId && bizId !== "default" && bizId.trim() !== "");
}

export function usePosCatalog(
  bizId: string | undefined,
  options?: { includeInactive?: boolean }
) {
  const valid = isValidBizId(bizId);
  const includeInactive = Boolean(options?.includeInactive);

  return useQuery<PosCatalogResponse>({
    queryKey: ["pos-catalog", bizId, includeInactive ? "all" : "active"],
    queryFn: async () => {
      if (!valid) return EMPTY_CATALOG;
      const headers = await getAuthHeaders();
      const qs = new URLSearchParams({
        business_id: bizId,
        ...(includeInactive ? { include_inactive: "1" } : {}),
      });
      const res = await fetch(`/api/pos/products?${qs.toString()}`, { headers });
      if (!res.ok) {
        return EMPTY_CATALOG;
      }
      const data = (await res.json()) as PosCatalogResponse;

      // Mirror active catalog into IndexedDB for instant offline POS warm-start
      try {
        const localCats: LocalCategory[] = (data.categories || []).map((c) => ({
          id: c.id,
          business_id: bizId,
          name: c.name,
          icon_emoji: c.icon_emoji || "☕",
          icon_url: c.icon_url ?? null,
        }));
        const localProds: LocalProduct[] = (data.products || [])
          .filter((p) => p.active !== false)
          .map((p) => ({
            id: p.id,
            business_id: bizId,
            name: p.name,
            price_cents: p.price_cents,
            category_id: p.category_id || "",
            unit_label: p.unit_label || "Pcs",
            subtitle: p.subtitle || null,
            image_url: null,
            active: true,
          }));
        if (localCats.length > 0) void bulkPutItems(STORES.categories, localCats);
        if (localProds.length > 0) void bulkPutItems(STORES.products, localProds);
      } catch {
        // IndexedDB cache mirror is best-effort
      }

      return data;
    },
    enabled: valid,
    staleTime: 60 * 1000,
    gcTime: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useSavePosProductMutation(bizId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id?: string;
      name: string;
      selling_price: number;
      making_cost: number;
      category_id: string | null;
      unit_label: string;
      subtitle?: string;
      active?: boolean;
    }) => {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/pos/products", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...payload, business_id: bizId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        product?: PosProduct;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to save menu item");
      }
      return json.product!;
    },
    onSuccess: (savedProduct) => {
      if (savedProduct) {
        queryClient.setQueriesData<PosCatalogResponse>(
          { queryKey: ["pos-catalog", bizId] },
          (old) => {
            if (!old) return old;
            const exists = old.products.some((p) => p.id === savedProduct.id);
            const nextProducts = exists
              ? old.products.map((p) => (p.id === savedProduct.id ? savedProduct : p))
              : [savedProduct, ...old.products];
            return { ...old, products: nextProducts };
          }
        );
      }
      queryClient.invalidateQueries({ queryKey: ["pos-catalog", bizId] });
    },
  });
}

export function useDeletePosProductMutation(bizId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/pos/products?id=${encodeURIComponent(id)}&business_id=${encodeURIComponent(bizId || "")}`,
        { method: "DELETE", headers }
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        archived?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete menu item");
      }
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pos-catalog", bizId] });
      queryClient.invalidateQueries({ queryKey: ["channel-inventory", bizId, "pos"] });
    },
  });
}

export function useSavePosCategoryMutation(bizId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { id?: string; name: string; icon_emoji: string }) => {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/pos/categories", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...payload, business_id: bizId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        category?: PosCategory;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to save category");
      }
      return json.category!;
    },
    onSuccess: (savedCategory) => {
      if (savedCategory) {
        queryClient.setQueriesData<PosCatalogResponse>(
          { queryKey: ["pos-catalog", bizId] },
          (old) => {
            if (!old) return old;
            const exists = old.categories.some((c) => c.id === savedCategory.id);
            const nextCats = exists
              ? old.categories.map((c) => (c.id === savedCategory.id ? savedCategory : c))
              : [...old.categories, savedCategory];
            return { ...old, categories: nextCats };
          }
        );
      }
      queryClient.invalidateQueries({ queryKey: ["pos-catalog", bizId] });
    },
  });
}

export function useDeletePosCategoryMutation(bizId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/pos/categories?id=${encodeURIComponent(id)}`,
        { method: "DELETE", headers }
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete category");
      }
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pos-catalog", bizId] });
    },
  });
}
