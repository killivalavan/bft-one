/**
 * Pure formatting and offline-safe daily sequence helpers for Cafe POS
 * daily-resetting Token # (#01, #02, ...) and sequential Order # (ORD-YYMMDD-001).
 */

export interface PosOrderSequenceNumbers {
  token_number: number;
  order_number: string;
  date_key: string;
  is_offline?: boolean;
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (IST) so daily token counters reset
 * cleanly at midnight local store time.
 */
export function getISTDateKey(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC+5:30 offset calculation
  }
  const istMs = date.getTime() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * Formats daily token number as `#01`, `#02`, ..., `#99`, `#100`.
 */
export function formatTokenNumber(tokenNumber: number | null | undefined): string {
  const n = Math.max(1, Math.floor(Number(tokenNumber) || 0));
  if (!tokenNumber || !Number.isFinite(Number(tokenNumber)) || Number(tokenNumber) <= 0) {
    return "";
  }
  return `#${String(n).padStart(2, "0")}`;
}

/**
 * Formats sequential Order # using Option B: `ORD-YYMMDD-001` (or `OFF-YYMMDD-001` offline).
 */
export function formatSequentialOrderNumber(
  dailySeq: number,
  dateKey: string,
  prefix: "ORD" | "OFF" = "ORD"
): string {
  const cleanKey = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : getISTDateKey();
  const yymmdd = cleanKey.slice(2, 4) + cleanKey.slice(5, 7) + cleanKey.slice(8, 10);
  const seqNum = Math.max(1, Math.floor(Number(dailySeq) || 1));
  return `${prefix}-${yymmdd}-${String(seqNum).padStart(3, "0")}`;
}

const STORAGE_KEY_PREFIX = "bftone_pos_seq_";

interface StoredLocalSequence {
  date_key: string;
  daily_token_seq: number;
}

/**
 * Records the latest online token number locally so an offline fallback
 * later in the same day continues after it without repeating earlier tokens.
 */
export function syncLocalOrderCounterFloor(
  businessId: string,
  dateKey: string,
  tokenNumber: number
): void {
  if (typeof window === "undefined" || !businessId) return;
  try {
    const key = `${STORAGE_KEY_PREFIX}${businessId}`;
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as Partial<StoredLocalSequence>) : null;
    const prevSeq = parsed?.date_key === dateKey ? Math.max(0, Number(parsed.daily_token_seq) || 0) : 0;
    const nextSeq = Math.max(prevSeq, Math.max(0, Math.floor(tokenNumber)));
    window.localStorage.setItem(key, JSON.stringify({ date_key: dateKey, daily_token_seq: nextSeq }));
  } catch {
    // Ignore storage quota/private mode errors
  }
}

/**
 * Allocates a daily-resetting token and `OFF-YYMMDD-001` order number locally
 * when offline or when the server counter endpoint is unreachable.
 */
export function allocateLocalOfflineOrderNumbers(
  businessId: string,
  dateKey: string = getISTDateKey()
): PosOrderSequenceNumbers {
  let nextSeq = 1;
  if (typeof window !== "undefined" && businessId) {
    try {
      const key = `${STORAGE_KEY_PREFIX}${businessId}`;
      const raw = window.localStorage.getItem(key);
      const parsed = raw ? (JSON.parse(raw) as Partial<StoredLocalSequence>) : null;
      if (parsed?.date_key === dateKey) {
        nextSeq = Math.max(1, (Number(parsed.daily_token_seq) || 0) + 1);
      }
      window.localStorage.setItem(key, JSON.stringify({ date_key: dateKey, daily_token_seq: nextSeq }));
    } catch {
      nextSeq = 1;
    }
  }
  return {
    token_number: nextSeq,
    order_number: formatSequentialOrderNumber(nextSeq, dateKey, "OFF"),
    date_key: dateKey,
    is_offline: true,
  };
}
