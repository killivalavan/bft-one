import { supabaseClient } from "@/lib/supabaseClient";

function readCachedSupabaseAuth(): { token: string | null; userId: string | null } {
  if (typeof window === "undefined") return { token: null, userId: null };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          const sessionObj = Array.isArray(parsed) ? parsed[0] : parsed;
          const token = sessionObj?.access_token || null;
          const userId = sessionObj?.user?.id || null;
          if (token || userId) return { token, userId };
        }
      }
    }
  } catch {}
  return { token: null, userId: null };
}

/**
 * Returns the cached user ID locally without hitting the network when offline.
 */
export async function getLocalUserId(): Promise<string | null> {
  const cached = readCachedSupabaseAuth();
  if (cached.userId) return cached.userId;
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  try {
    const {
      data: { session },
    } = await supabaseClient.auth.getSession();
    return session?.user?.id || null;
  } catch {
    return null;
  }
}

/**
 * Returns headers with Authorization: Bearer <session.access_token>
 * if the user is currently signed in to Supabase.
 */
export async function getAuthHeaders(customHeaders: Record<string, string> = {}): Promise<Record<string, string>> {
  try {
    let token: string | null = null;
    const isOffline = typeof navigator !== "undefined" && !navigator.onLine;

    if (!isOffline) {
      const {
        data: { session },
      } = await supabaseClient.auth.getSession();
      token = session?.access_token || null;
    }

    if (!token) {
      token = readCachedSupabaseAuth().token;
    }

    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...customHeaders,
    };
  } catch {
    const fallbackToken = readCachedSupabaseAuth().token;
    return {
      "Content-Type": "application/json",
      ...(fallbackToken ? { Authorization: `Bearer ${fallbackToken}` } : {}),
      ...customHeaders,
    };
  }
}
