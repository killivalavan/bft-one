import { BakerCustomerStore, sanitizeBakerStores } from "@/lib/utils/bakerUtils";
import { getAuthHeaders } from "@/lib/auth/clientAuth";

export const B2B_CUSTOMERS_UPDATED_EVENT = "bftone_customers_updated";

/**
 * Fetch B2B clients from server, with fallback to local storage cache.
 * Automatically synchronizes any locally-created clients to the cloud.
 */
export async function fetchB2BClients(bizId: string): Promise<BakerCustomerStore[]> {
  if (!bizId || bizId === "default") {
    return [];
  }

  // 1. Read existing local storage cache
  let localList: BakerCustomerStore[] = [];
  try {
    const raw = typeof window !== "undefined" ? localStorage.getItem(`bftone_customers_${bizId}`) : null;
    if (raw) {
      localList = sanitizeBakerStores(JSON.parse(raw)).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    }
  } catch {}

  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/b2b/clients?business_id=${bizId}`, { headers });
    if (res.ok) {
      const data = await res.json();
      const serverClients: BakerCustomerStore[] = sanitizeBakerStores(data.clients || []).sort((a, b) => (a.name || "").localeCompare(b.name || ""));

      if (serverClients.length > 0) {
        // Server has clients: update local cache and mark initial sync done
        if (typeof window !== "undefined") {
          localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(serverClients));
          localStorage.setItem(`bftone_clients_synced_once_${bizId}`, "1");
        }
        return serverClients;
      }

      // If server is empty, only auto-upload local clients ONCE for legacy pre-cloud migration
      // (never re-upload clients that were intentionally deleted on the server)
      const alreadySyncedOnce =
        typeof window !== "undefined" &&
        localStorage.getItem(`bftone_clients_synced_once_${bizId}`) === "1";

      if (localList.length > 0 && !alreadySyncedOnce) {
        if (typeof window !== "undefined") {
          localStorage.setItem(`bftone_clients_synced_once_${bizId}`, "1");
        }
        fetch(`/api/b2b/clients`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            business_id: bizId,
            action: "sync",
            clients: localList,
          }),
        }).catch(() => {});
        return localList;
      }

      if (typeof window !== "undefined") {
        localStorage.setItem(`bftone_customers_${bizId}`, "[]");
        localStorage.setItem(`bftone_clients_synced_once_${bizId}`, "1");
      }
      return [];
    }
  } catch (err) {
    console.warn("fetchB2BClients error, using local fallback:", err);
  }

  // Fallback to local cache, or empty array for fresh accounts
  return localList;
}

/**
 * Save a newly added B2B client to server and update local storage.
 */
export async function saveB2BClient(
  bizId: string,
  client: { name: string; phone?: string; address?: string; linked_business_id?: string; id?: string }
): Promise<BakerCustomerStore> {
  const newClient: BakerCustomerStore = {
    id: client.id || `store-${Date.now()}`,
    name: client.name.trim(),
    phone: client.phone || "",
    address: client.address || "",
    business_id: client.linked_business_id || undefined,
  };

  // Immediate optimistic local storage update
  if (typeof window !== "undefined" && bizId && bizId !== "default") {
    try {
      const existingRaw = localStorage.getItem(`bftone_customers_${bizId}`);
      const existing = existingRaw ? sanitizeBakerStores(JSON.parse(existingRaw)) : [];
      const updated = [newClient, ...existing.filter((s) => s.id !== newClient.id)];
      localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent(B2B_CUSTOMERS_UPDATED_EVENT, { detail: { clients: updated } }));
    } catch {}
  }

  // Persist to server
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/b2b/clients`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        business_id: bizId,
        id: newClient.id,
        name: newClient.name,
        phone: newClient.phone,
        address: newClient.address,
        linked_business_id: newClient.business_id,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data.client) {
        return data.client;
      }
    }
  } catch (err) {
    console.error("saveB2BClient server persistence error:", err);
  }

  return newClient;
}

/**
 * Update an existing B2B client on server and update local storage.
 */
export async function updateB2BClient(
  bizId: string,
  client: { id: string; name: string; phone?: string; address?: string; linked_business_id?: string }
): Promise<BakerCustomerStore> {
  const updatedClient: BakerCustomerStore = {
    id: client.id,
    name: client.name.trim(),
    phone: client.phone || "",
    address: client.address || "",
    business_id: client.linked_business_id || undefined,
  };

  // Optimistic local storage update
  if (typeof window !== "undefined" && bizId && bizId !== "default") {
    try {
      const existingRaw = localStorage.getItem(`bftone_customers_${bizId}`);
      const existing = existingRaw ? sanitizeBakerStores(JSON.parse(existingRaw)) : [];
      const updated = existing.map((s) => (s.id === updatedClient.id ? updatedClient : s));
      localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent(B2B_CUSTOMERS_UPDATED_EVENT, { detail: { clients: updated } }));
    } catch {}
  }

  // Persist to server
  try {
    const headers = await getAuthHeaders();
    await fetch(`/api/b2b/clients`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        business_id: bizId,
        id: updatedClient.id,
        name: updatedClient.name,
        phone: updatedClient.phone,
        address: updatedClient.address,
        linked_business_id: updatedClient.business_id,
      }),
    });
  } catch (err) {
    console.error("updateB2BClient server persistence error:", err);
  }

  return updatedClient;
}

/**
 * Delete a B2B client from server and update local storage.
 */
export async function deleteB2BClient(bizId: string, clientId: string): Promise<void> {
  // Optimistic local storage update
  if (typeof window !== "undefined" && bizId && bizId !== "default") {
    try {
      const existingRaw = localStorage.getItem(`bftone_customers_${bizId}`);
      const existing = existingRaw ? sanitizeBakerStores(JSON.parse(existingRaw)) : [];
      const updated = existing.filter((s) => s.id !== clientId);
      localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent(B2B_CUSTOMERS_UPDATED_EVENT, { detail: { clients: updated } }));
    } catch {}
  }

  // Persist to server
  try {
    const headers = await getAuthHeaders();
    await fetch(`/api/b2b/clients?business_id=${bizId}&id=${clientId}`, {
      method: "DELETE",
      headers,
    });
  } catch (err) {
    console.error("deleteB2BClient server persistence error:", err);
  }
}
