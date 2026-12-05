"use client";

import { useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import { enqueueSyncOperation } from "@/lib/offline/syncEngine";
import { toLocalDateIso } from "@/lib/services/b2cAnalytics";
import {
  calculateNextEmptyJars,
  normalizeB2CCustomer,
  normalizeB2CDelivery,
  normalizeB2CProduct,
  settleDeliveryWithWallet,
  type B2CCustomer,
  type B2CDelivery,
  type B2CPayment,
  type B2CProduct,
  type B2CVendorPresetKey,
} from "@/lib/services/b2cEngine";

export interface B2CWorkspaceData {
  customers: B2CCustomer[];
  products: B2CProduct[];
  deliveries: B2CDelivery[];
  payments: B2CPayment[];
  expenses: any[];
  vendorPreset: B2CVendorPresetKey | null;
  source?: string;
}

const EMPTY_WORKSPACE: B2CWorkspaceData = {
  customers: [],
  products: [],
  deliveries: [],
  payments: [],
  expenses: [],
  vendorPreset: null,
};

function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isNetworkError(err: any): boolean {
  if (isBrowserOffline()) return true;
  if (err?.name === "AbortError") return true;
  if (err instanceof TypeError) return true;
  return false;
}

function getWorkspaceSnapshot(
  qc: ReturnType<typeof useQueryClient>,
  bizId: string | undefined
): B2CWorkspaceData {
  if (!bizId || bizId === "default") return EMPTY_WORKSPACE;
  return (
    qc.getQueryData<B2CWorkspaceData>(["b2c", bizId, "workspace"]) ||
    readCachedB2CWorkspace(bizId) ||
    EMPTY_WORKSPACE
  );
}

function updateLocalWorkspace(
  qc: ReturnType<typeof useQueryClient>,
  bizId: string | undefined,
  updater: (prev: B2CWorkspaceData) => B2CWorkspaceData
): B2CWorkspaceData {
  const next = updater(getWorkspaceSnapshot(qc, bizId));
  if (bizId && bizId !== "default") {
    qc.setQueryData(["b2c", bizId, "workspace"], next);
    writeCachedB2CWorkspace(bizId, next);
  }
  return next;
}

async function runOnlineOrOffline<T>(params: {
  url: string;
  method?: "POST" | "DELETE";
  body?: unknown;
  errorMessage: string;
  onOffline: () => Promise<T>;
}): Promise<T> {
  if (!isBrowserOffline()) {
    try {
      const headers = await getAuthHeaders();
      const method = params.method || "POST";
      const res = await fetchWithTimeout(params.url, {
        method,
        headers:
          method === "DELETE"
            ? headers
            : { ...headers, "Content-Type": "application/json" },
        ...(params.body !== undefined ? { body: JSON.stringify(params.body) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || params.errorMessage);
      return data as T;
    } catch (err: any) {
      if (!isNetworkError(err)) throw err;
    }
  }
  return await params.onOffline();
}

export function readCachedB2CWorkspace(bizId: string | undefined): B2CWorkspaceData | undefined {
  if (typeof window === "undefined" || !bizId || bizId === "default") return undefined;
  try {
    const raw = localStorage.getItem(`bftone_b2c_workspace_${bizId}`);
    if (!raw) return undefined;
    return JSON.parse(raw) as B2CWorkspaceData;
  } catch {
    return undefined;
  }
}

export function writeCachedB2CWorkspace(bizId: string | undefined, data: B2CWorkspaceData) {
  if (typeof window === "undefined" || !bizId || bizId === "default") return;
  try {
    localStorage.setItem(`bftone_b2c_workspace_${bizId}`, JSON.stringify(data));
  } catch {}
}

export function useB2CWorkspace(bizId: string | undefined) {
  const isValid = Boolean(bizId && bizId !== "default" && bizId.trim() !== "");
  const qc = useQueryClient();

  useEffect(() => {
    if (!isValid || typeof window === "undefined") return;
    const onSyncComplete = (e: Event) => {
      const detailBizId = (e as CustomEvent)?.detail?.businessId;
      if (!detailBizId || detailBizId === bizId) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
      }
    };
    window.addEventListener("b2c_sync_complete", onSyncComplete);
    return () => window.removeEventListener("b2c_sync_complete", onSyncComplete);
  }, [bizId, isValid, qc]);

  return useQuery<B2CWorkspaceData>({
    queryKey: ["b2c", bizId, "workspace"],
    queryFn: async () => {
      if (!isValid) return EMPTY_WORKSPACE;
      if (isBrowserOffline()) {
        return readCachedB2CWorkspace(bizId) || EMPTY_WORKSPACE;
      }
      try {
        const headers = await getAuthHeaders();
        const res = await fetchWithTimeout(
          `/api/b2c/workspace?business_id=${encodeURIComponent(bizId!)}`,
          { headers }
        );
        if (!res.ok) {
          const cached = readCachedB2CWorkspace(bizId);
          if (cached) return cached;
          throw new Error(`Failed to load B2C workspace: ${res.statusText}`);
        }
        const data = await res.json();
        const workspace: B2CWorkspaceData = {
          customers: data.customers || [],
          products: data.products || [],
          deliveries: data.deliveries || [],
          payments: data.payments || [],
          expenses: data.expenses || [],
          vendorPreset: data.vendorPreset || null,
          source: data.source,
        };
        writeCachedB2CWorkspace(bizId, workspace);
        return workspace;
      } catch (err) {
        const cached = readCachedB2CWorkspace(bizId);
        if (cached) return cached;
        throw err;
      }
    },
    initialData: () => readCachedB2CWorkspace(bizId),
    enabled: isValid,
    staleTime: 2 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useSaveB2CCustomerMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (customer: Partial<B2CCustomer> & { name: string }) => {
      const id =
        customer.id || `b2c-cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const payload = { ...customer, id, business_id: bizId };

      return runOnlineOrOffline<any>({
        url: "/api/b2c/customers",
        body: payload,
        errorMessage: "Failed to save customer",
        onOffline: async () => {
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          const normalized = normalizeB2CCustomer(payload);
          updateLocalWorkspace(qc, bizId, (prev) => ({
            ...prev,
            customers: prev.customers.some((c) => c.id === normalized.id)
              ? prev.customers.map((c) => (c.id === normalized.id ? normalized : c))
              : [normalized, ...prev.customers],
          }));
          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_customers",
            action: "INSERT",
            payload,
            customId: normalized.id,
          });
          return { ok: true, offline: true, customer: normalized };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}

export function useDeleteB2CCustomerMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (customerId: string) => {
      return runOnlineOrOffline<any>({
        url: `/api/b2c/customers?id=${encodeURIComponent(customerId)}&business_id=${encodeURIComponent(bizId || "")}`,
        method: "DELETE",
        errorMessage: "Failed to delete customer",
        onOffline: async () => {
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          updateLocalWorkspace(qc, bizId, (prev) => ({
            ...prev,
            customers: prev.customers.filter((c) => c.id !== customerId),
          }));
          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_customers",
            action: "DELETE",
            payload: { id: customerId },
          });
          return { ok: true, offline: true };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}

export function useSaveB2CProductMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (
      product: Partial<B2CProduct> & {
        name?: string;
        action?: string;
        presetKey?: B2CVendorPresetKey;
      }
    ) => {
      const id =
        product.id || `b2c-prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const payload = product.action === "seed_preset"
        ? { ...product, business_id: bizId }
        : { ...product, id, business_id: bizId };

      return runOnlineOrOffline<any>({
        url: "/api/b2c/products",
        body: payload,
        errorMessage: "Failed to save item",
        onOffline: async () => {
          if (product.action === "seed_preset") {
            throw new Error("Connect to internet to load starter items.");
          }
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          const normalized = normalizeB2CProduct(payload);
          updateLocalWorkspace(qc, bizId, (prev) => ({
            ...prev,
            products: prev.products.some((p) => p.id === normalized.id)
              ? prev.products.map((p) => (p.id === normalized.id ? normalized : p))
              : [normalized, ...prev.products],
          }));
          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_products",
            action: "INSERT",
            payload,
            customId: normalized.id,
          });
          return { ok: true, offline: true, product: normalized };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}

export function useDeleteB2CProductMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (productId: string) => {
      return runOnlineOrOffline<any>({
        url: `/api/b2c/products?id=${encodeURIComponent(productId)}&business_id=${encodeURIComponent(bizId || "")}`,
        method: "DELETE",
        errorMessage: "Failed to delete item",
        onOffline: async () => {
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          updateLocalWorkspace(qc, bizId, (prev) => ({
            ...prev,
            products: prev.products.filter((p) => p.id !== productId),
          }));
          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_products",
            action: "DELETE",
            payload: { id: productId },
          });
          return { ok: true, offline: true };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}

export function useCreateB2CDeliveryMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (payload: {
      client_id?: string;
      client_name?: string;
      client_phone?: string;
      client_address?: string;
      area_zone?: string;
      flat_no?: string;
      date?: string;
      items: Array<{
        product_id?: string;
        name: string;
        qty: number;
        rate: number;
        amount?: number;
        is_returnable?: boolean;
      }>;
      containers_delivered?: number;
      containers_returned?: number;
      payment_mode: "cash" | "upi" | "khata" | "wallet";
      notes?: string;
    }) => {
      const deliveryId = `b2c-del-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const slipNumber = `B2C-${Date.now().toString().slice(-5)}`;
      const date = payload.date || toLocalDateIso();
      const fullPayload = {
        ...payload,
        id: deliveryId,
        slip_number: slipNumber,
        date,
        business_id: bizId,
      };

      return runOnlineOrOffline<any>({
        url: "/api/b2c/deliveries",
        body: fullPayload,
        errorMessage: "Failed to save delivery",
        onOffline: async () => {
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          const currentWs = getWorkspaceSnapshot(qc, bizId);
          const items = Array.isArray(payload.items) ? payload.items : [];
          const totalAmount = items.reduce(
            (sum, it) => sum + (Number(it.amount) || Number(it.qty || 0) * Number(it.rate || 0)),
            0
          );
          const containersDelivered = Math.max(
            0,
            Math.round(
              payload.containers_delivered !== undefined
                ? Number(payload.containers_delivered)
                : items
                    .filter((it) => Boolean(it.is_returnable))
                    .reduce((sum, it) => sum + (Number(it.qty) || 0), 0)
            )
          );
          const containersReturned = Math.max(
            0,
            Math.round(Number(payload.containers_returned) || 0)
          );

          const clientId = String(payload.client_id || "walk-in");
          const existingCustomer =
            clientId !== "walk-in" && clientId.trim() !== ""
              ? currentWs.customers.find((c) => c.id === clientId) || null
              : null;

          const settlement = settleDeliveryWithWallet({
            totalAmount,
            paymentMode: payload.payment_mode,
            currentWalletBalance: existingCustomer?.b2c_meta.wallet_balance || 0,
          });

          const nextEmptyJars = existingCustomer
            ? calculateNextEmptyJars(
                existingCustomer.b2c_meta.empty_jars_held,
                containersDelivered,
                containersReturned
              )
            : 0;

          const delivery = normalizeB2CDelivery({
            id: deliveryId,
            slip_number: slipNumber,
            date,
            client_id: clientId,
            client_name: payload.client_name || existingCustomer?.name || "Walk-in Customer",
            client_phone: payload.client_phone || existingCustomer?.phone || "",
            client_address: payload.client_address || existingCustomer?.address || "",
            items,
            total_amount: totalAmount,
            paid_amount: settlement.paidAmount,
            balance_due: settlement.balanceDue,
            status: settlement.status,
            notes: payload.notes || "",
            created_at: new Date().toISOString(),
            b2c_meta: {
              containers_delivered: containersDelivered,
              containers_returned: containersReturned,
              paid_via_wallet: settlement.paidViaWallet,
              payment_mode:
                settlement.paidViaWallet > 0 && settlement.balanceDue <= 0
                  ? "wallet"
                  : payload.payment_mode,
              area_zone: payload.area_zone || existingCustomer?.b2c_meta.area_zone || "",
              flat_no: payload.flat_no || existingCustomer?.b2c_meta.flat_no || "",
            },
          });

          const updatedCustomer = existingCustomer
            ? {
                ...existingCustomer,
                b2c_meta: {
                  ...existingCustomer.b2c_meta,
                  empty_jars_held: nextEmptyJars,
                  wallet_balance: settlement.nextWalletBalance,
                },
              }
            : null;

          updateLocalWorkspace(qc, bizId, (prev) => ({
            ...prev,
            deliveries: [delivery, ...prev.deliveries.filter((d) => d.id !== delivery.id)],
            customers: updatedCustomer
              ? prev.customers.map((c) => (c.id === updatedCustomer.id ? updatedCustomer : c))
              : prev.customers,
          }));

          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_deliveries",
            action: "INSERT",
            payload: fullPayload,
            customId: delivery.id,
          });

          return { ok: true, offline: true, delivery, customer: updatedCustomer };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}

export function useRecordB2CPaymentMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (payload: {
      client_id: string;
      client_name: string;
      amount: number;
      payment_method: string;
      type: "khata_collection" | "wallet_topup";
      notes?: string;
      date?: string;
    }) => {
      const id = `b2c-pay-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const date = payload.date || toLocalDateIso();
      const fullPayload = { ...payload, id, date, business_id: bizId };

      return runOnlineOrOffline<any>({
        url: "/api/b2c/payments",
        body: fullPayload,
        errorMessage: "Failed to save payment",
        onOffline: async () => {
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          const amount = Math.max(0, Number(payload.amount) || 0);
          if (!payload.client_id || amount <= 0) {
            throw new Error("Valid customer and positive amount are required");
          }

          const payment: B2CPayment = {
            id,
            date,
            client_id: payload.client_id,
            client_name: payload.client_name || "Customer",
            amount,
            payment_method: payload.payment_method || "UPI",
            type: payload.type,
            notes: payload.notes || "",
            created_at: new Date().toISOString(),
          };

          updateLocalWorkspace(qc, bizId, (prev) => {
            let nextDeliveries = [...prev.deliveries];
            let walletAdd = payload.type === "wallet_topup" ? amount : 0;

            if (payload.type === "khata_collection") {
              let remaining = amount;
              const sortedIds = prev.deliveries
                .filter(
                  (d) =>
                    d.client_id === payload.client_id &&
                    d.status !== "paid" &&
                    Number(d.balance_due) > 0
                )
                .sort((a, b) => String(a.date).localeCompare(String(b.date)))
                .map((d) => d.id);

              const updatesMap = new Map<string, B2CDelivery>();
              for (const dId of sortedIds) {
                if (remaining <= 0) break;
                const found = prev.deliveries.find((d) => d.id === dId);
                if (!found) continue;
                const apply = Math.min(remaining, found.balance_due);
                const nextDue = Math.max(0, found.balance_due - apply);
                remaining -= apply;
                updatesMap.set(found.id, {
                  ...found,
                  paid_amount: found.paid_amount + apply,
                  balance_due: nextDue,
                  status: nextDue <= 0 ? "paid" : "unpaid",
                });
              }
              if (remaining > 0) walletAdd += remaining;
              nextDeliveries = prev.deliveries.map((d) => updatesMap.get(d.id) || d);
            }

            const nextCustomers =
              walletAdd > 0
                ? prev.customers.map((c) =>
                    c.id === payload.client_id
                      ? {
                          ...c,
                          b2c_meta: {
                            ...c.b2c_meta,
                            wallet_balance: c.b2c_meta.wallet_balance + walletAdd,
                          },
                        }
                      : c
                  )
                : prev.customers;

            return {
              ...prev,
              deliveries: nextDeliveries,
              customers: nextCustomers,
              payments: [payment, ...prev.payments],
            };
          });

          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_payments",
            action: "INSERT",
            payload: fullPayload,
            customId: id,
          });

          return { ok: true, offline: true, payment };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}

export function useRecordB2CExpenseMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (expense: {
      name: string;
      amount: number;
      category: string;
      date?: string;
      notes?: string;
    }) => {
      const id = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const date = expense.date || toLocalDateIso();
      const fullPayload = { ...expense, id, date, business_id: bizId };

      return runOnlineOrOffline<any>({
        url: "/api/b2b/expenses",
        body: fullPayload,
        errorMessage: "Failed to save expense",
        onOffline: async () => {
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          updateLocalWorkspace(qc, bizId, (prev) => ({
            ...prev,
            expenses: [fullPayload, ...prev.expenses],
          }));
          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_expenses",
            action: "INSERT",
            payload: fullPayload,
            customId: id,
          });
          return { ok: true, offline: true, expense: fullPayload };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}

export function useDeleteB2CExpenseMutation(bizId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (expenseId: string) => {
      return runOnlineOrOffline<any>({
        url: `/api/b2b/expenses?id=${encodeURIComponent(expenseId)}&business_id=${encodeURIComponent(bizId || "")}`,
        method: "DELETE",
        errorMessage: "Failed to delete expense",
        onOffline: async () => {
          if (!bizId || bizId === "default") throw new Error("Business ID not loaded");
          updateLocalWorkspace(qc, bizId, (prev) => ({
            ...prev,
            expenses: prev.expenses.filter((e: any) => e.id !== expenseId),
          }));
          await enqueueSyncOperation({
            businessId: bizId,
            tableName: "b2c_expenses",
            action: "DELETE",
            payload: { id: expenseId },
          });
          return { ok: true, offline: true };
        },
      });
    },
    onSuccess: (data) => {
      if (bizId && !data?.offline && !isBrowserOffline()) {
        qc.invalidateQueries({ queryKey: ["b2c", bizId, "workspace"] });
        qc.invalidateQueries({ queryKey: ["channel-inventory", bizId, "b2c"] });
      }
    },
  });
}
