"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import {
  DEFAULT_LOYALTY_CONFIG,
  type CustomerOrderHistoryItem,
  type CustomerProfileRecord,
  type EnrichedCustomerSummary,
  type LoyaltyChannel,
  type LoyaltyConfig,
  type LoyaltyLedgerEntry,
} from "@/lib/services/customerLoyaltyEngine";

export interface CustomerDirectoryResponse {
  ok: boolean;
  channel: LoyaltyChannel;
  loyaltyConfig: LoyaltyConfig;
  customers: EnrichedCustomerSummary[];
}

export interface CustomerDetailResponse {
  ok: boolean;
  channel: LoyaltyChannel;
  loyaltyConfig: LoyaltyConfig;
  customer: CustomerProfileRecord | null;
  history: CustomerOrderHistoryItem[];
  ledger: LoyaltyLedgerEntry[];
}

export interface PosCustomerLookupMatch {
  id: string;
  name: string;
  phone: string;
  points_balance: number;
}

export interface PosCustomerLookupResponse {
  ok: boolean;
  loyaltyConfig: LoyaltyConfig;
  matches: PosCustomerLookupMatch[];
}

function isValidBiz(bizId: string | undefined): bizId is string {
  return Boolean(bizId && bizId !== "default" && bizId.trim() !== "");
}

export function useCustomerDirectory(bizId: string | undefined, channel: LoyaltyChannel) {
  const valid = isValidBiz(bizId);
  return useQuery<CustomerDirectoryResponse>({
    queryKey: ["customer-directory", bizId, channel],
    queryFn: async () => {
      if (!valid) {
        return {
          ok: true,
          channel,
          loyaltyConfig: DEFAULT_LOYALTY_CONFIG,
          customers: [],
        };
      }
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/pos/customers?channel=${channel}&business_id=${encodeURIComponent(bizId)}`,
        { headers }
      );
      if (!res.ok) {
        return {
          ok: true,
          channel,
          loyaltyConfig: DEFAULT_LOYALTY_CONFIG,
          customers: [],
        };
      }
      return res.json();
    },
    enabled: valid,
    staleTime: 10 * 1000,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
}

export function useCustomerDetail(params: {
  bizId: string | undefined;
  channel: LoyaltyChannel;
  customerId?: string;
  phone?: string;
  name?: string;
  enabled: boolean;
}) {
  const { bizId, channel, customerId, phone, name, enabled } = params;
  const valid = isValidBiz(bizId) && enabled && Boolean(customerId || phone || name);

  return useQuery<CustomerDetailResponse>({
    queryKey: ["customer-detail", bizId, channel, customerId || "", phone || "", name || ""],
    queryFn: async () => {
      const headers = await getAuthHeaders();
      const qs = new URLSearchParams({
        channel,
        business_id: bizId!,
        ...(customerId && !customerId.startsWith("derived:") ? { customer_id: customerId } : {}),
        ...(phone ? { phone } : {}),
        ...(name ? { name } : {}),
      });
      const res = await fetch(`/api/pos/customers?${qs.toString()}`, { headers });
      if (!res.ok) {
        return {
          ok: true,
          channel,
          loyaltyConfig: DEFAULT_LOYALTY_CONFIG,
          customer: null,
          history: [],
          ledger: [],
        };
      }
      return res.json();
    },
    enabled: valid,
    staleTime: 20 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function usePosCustomerLookup(bizId: string | undefined, queryText: string) {
  const valid = isValidBiz(bizId);
  const trimmed = queryText.trim();

  return useQuery<PosCustomerLookupResponse>({
    queryKey: ["pos-customer-lookup", bizId, trimmed],
    queryFn: async () => {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/pos/customers/lookup?q=${encodeURIComponent(trimmed)}`,
        { headers }
      );
      if (!res.ok) {
        return { ok: true, loyaltyConfig: DEFAULT_LOYALTY_CONFIG, matches: [] };
      }
      return res.json();
    },
    enabled: valid,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useCustomerDirectoryMutations(
  bizId: string | undefined,
  channel: LoyaltyChannel
) {
  const queryClient = useQueryClient();
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["customer-directory", bizId, channel] });
    queryClient.invalidateQueries({ queryKey: ["customer-detail", bizId, channel] });
    queryClient.invalidateQueries({ queryKey: ["pos-customer-lookup", bizId] });
  };

  const upsertCustomer = useMutation({
    mutationFn: async (payload: {
      id?: string;
      name: string;
      phone: string;
      email?: string;
      notes?: string;
      tags?: string[];
      backfill_name?: string;
    }) => {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/pos/customers", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "upsert_customer", channel, ...payload }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; customer?: CustomerProfileRecord };
      if (!res.ok) throw new Error(json.error || "Failed to save customer");
      return json.customer;
    },
    onSuccess: invalidate,
  });

  const adjustPoints = useMutation({
    mutationFn: async (payload: {
      customer_id?: string;
      phone?: string;
      name?: string;
      points_delta: number;
      note?: string;
    }) => {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/pos/customers", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "adjust_points", channel, ...payload }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        customer?: CustomerProfileRecord;
        ledgerEntry?: LoyaltyLedgerEntry;
      };
      if (!res.ok) throw new Error(json.error || "Failed to update points");
      return json;
    },
    onSuccess: invalidate,
  });

  const saveLoyaltySettings = useMutation({
    mutationFn: async (config: LoyaltyConfig) => {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/pos/customers", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "save_loyalty_settings", channel, config }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; loyaltyConfig?: LoyaltyConfig };
      if (!res.ok) throw new Error(json.error || "Failed to save loyalty settings");
      return json.loyaltyConfig!;
    },
    onSuccess: invalidate,
  });

  const deleteCustomer = useMutation({
    mutationFn: async (id: string) => {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/pos/customers?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers,
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to delete customer");
      return json;
    },
    onSuccess: invalidate,
  });

  return { upsertCustomer, adjustPoints, saveLoyaltySettings, deleteCustomer };
}
