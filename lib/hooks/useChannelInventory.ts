"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import type {
  ChannelMaterial,
  ChannelProductRecipe,
  ChannelWasteLog,
  InventoryChannel,
  ProductTrackingMode,
  RecipeExtraCharge,
  RecipeIngredientLine,
} from "@/lib/services/channelInventoryEngine";

export interface ChannelInventoryResponse {
  ok: boolean;
  channel: InventoryChannel;
  enabled: boolean;
  source?: string;
  materials: ChannelMaterial[];
  recipes: ChannelProductRecipe[];
  wasteLogs: ChannelWasteLog[];
}

const EMPTY_DATA: ChannelInventoryResponse = {
  ok: true,
  channel: "b2b",
  enabled: false,
  materials: [],
  recipes: [],
  wasteLogs: [],
};

export function useChannelInventory(
  bizId: string | undefined,
  channel: InventoryChannel
) {
  const isValid = Boolean(bizId && bizId !== "default" && bizId.trim() !== "");

  return useQuery<ChannelInventoryResponse>({
    queryKey: ["channel-inventory", bizId, channel],
    queryFn: async () => {
      if (!isValid) return { ...EMPTY_DATA, channel };
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/channel-inventory?channel=${channel}&business_id=${encodeURIComponent(bizId!)}`,
        { headers }
      );
      if (!res.ok) {
        return { ...EMPTY_DATA, channel };
      }
      return res.json();
    },
    enabled: isValid,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

async function postInventoryAction(body: Record<string, unknown>) {
  const headers = await getAuthHeaders();
  const res = await fetch("/api/channel-inventory", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Inventory request failed");
  }
  return data;
}

export function useChannelInventoryActions(
  bizId: string | undefined,
  channel: InventoryChannel
) {
  const qc = useQueryClient();
  const invalidate = () => {
    if (bizId) {
      qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, channel] });
      if (channel === "b2b") {
        qc.invalidateQueries({ queryKey: ["b2b", bizId, "expenses"] });
        qc.invalidateQueries({ queryKey: ["b2b", bizId, "workspace"] });
      }
    }
  };

  const toggleMode = useMutation({
    mutationFn: (enabled: boolean) =>
      postInventoryAction({ action: "toggle_mode", channel, enabled }),
    onSuccess: invalidate,
  });

  const saveMaterial = useMutation({
    mutationFn: (payload: Partial<ChannelMaterial> & { record_expense?: boolean }) => {
      const { record_expense, ...material } = payload;
      return postInventoryAction({ action: "upsert_material", channel, material, record_expense });
    },
    onSuccess: invalidate,
  });

  const restockMaterial = useMutation({
    mutationFn: (payload: {
      material_id: string;
      added_qty: number;
      total_bill?: number;
      unit_cost?: number;
      record_expense?: boolean;
    }) => postInventoryAction({ action: "restock_material", channel, ...payload }),
    onSuccess: invalidate,
  });

  const saveProductSetup = useMutation({
    mutationFn: (payload: {
      product_id: string;
      product_name?: string;
      product_unit?: string;
      tracking_mode: ProductTrackingMode;
      batch_yield?: number;
      ingredients?: RecipeIngredientLine[];
      extra_charges?: RecipeExtraCharge[];
      ready_stock?: number;
      ready_cost?: number;
      ready_low_level?: number;
    }) => postInventoryAction({ action: "save_product_setup", channel, ...payload }),
    onSuccess: invalidate,
  });

  const logWaste = useMutation({
    mutationFn: (payload: {
      target_type: "material" | "product";
      target_id: string;
      quantity: number;
      reason: string;
      date?: string;
      notes?: string;
    }) => postInventoryAction({ action: "log_waste", channel, ...payload }),
    onSuccess: invalidate,
  });

  const deleteRecord = useMutation({
    mutationFn: async (params: { kind: "material" | "waste"; id: string }) => {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/channel-inventory?channel=${channel}&kind=${params.kind}&id=${encodeURIComponent(params.id)}`,
        { method: "DELETE", headers }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Delete failed");
      return data;
    },
    onSuccess: invalidate,
  });

  return {
    toggleMode,
    saveMaterial,
    restockMaterial,
    saveProductSetup,
    logWaste,
    deleteRecord,
  };
}
