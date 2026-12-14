export type LoyaltyChannel = "pos" | "b2c" | "b2b";

export interface LoyaltyConfig {
  enabled: boolean;
  auto_earn: boolean;
  rupees_per_point: number; // default 10 => 1 pt per ₹10 spent
  rupee_value_per_point: number; // default 1 => 1 pt = ₹1 discount
  min_redeem_points: number; // default 10
  max_staff_discount_pct?: number; // default 10%
}

export const DEFAULT_LOYALTY_CONFIG: LoyaltyConfig = {
  enabled: true,
  auto_earn: true,
  rupees_per_point: 10,
  rupee_value_per_point: 1,
  min_redeem_points: 10,
  max_staff_discount_pct: 10,
};

export interface CustomerProfileRecord {
  id: string;
  business_id?: string;
  channel: LoyaltyChannel;
  phone: string;
  name: string;
  email?: string | null;
  notes: string;
  tags: string[];
  points_balance: number;
  lifetime_points_earned: number;
  lifetime_points_redeemed: number;
  created_at?: string;
  updated_at?: string;
}

export interface LoyaltyLedgerEntry {
  id: string;
  customer_id: string;
  channel: LoyaltyChannel;
  order_id?: string | null;
  entry_type: "earn" | "redeem" | "bonus" | "adjust";
  points_delta: number;
  balance_after: number;
  bill_amount: number;
  note: string;
  created_by?: string | null;
  created_at: string;
}

export interface CustomerOrderLineItem {
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface CustomerOrderHistoryItem {
  id: string;
  order_code: string;
  order_number?: string | null;
  token_number?: number | null;
  created_at: string; // ISO timestamp (exact date & time)
  payment_mode: string;
  status: string;
  table_number?: string | null;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  points_earned?: number;
  points_redeemed?: number;
  items: CustomerOrderLineItem[];
}

export interface EnrichedCustomerSummary extends CustomerProfileRecord {
  visit_count: number;
  total_spend: number;
  avg_bill: number;
  first_visit_at: string | null;
  last_visit_at: string | null;
  top_items: Array<{ name: string; qty: number }>;
  is_derived_only?: boolean;
}

/**
 * Normalizes mobile numbers to a stable lookup key:
 * - Strips spaces, dashes, brackets, leading '+'
 * - Strips leading '91' on 12-digit Indian numbers or leading '0' on 11-digit numbers
 */
export function normalizeCustomerPhone(raw: string | null | undefined): string {
  const str = String(raw || "").trim();
  if (!str) return "";
  if (str.startsWith("ext:")) return str;
  let digits = str.replace(/[^0-9]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 15);
}

export interface MobileValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

/**
 * Validates Indian 10-digit WhatsApp / mobile numbers (starting with 6-9).
 * Strips spaces, dashes, brackets, leading +91/91 (12-digit), or 0 (11-digit).
 */
export function validateIndianMobile(
  raw: string | null | undefined,
  opts?: { required?: boolean }
): MobileValidationResult {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    if (opts?.required) {
      return {
        valid: false,
        normalized: "",
        error: "Mobile number is required (10 digits starting with 6–9).",
      };
    }
    return { valid: true, normalized: "", error: null };
  }

  let digits = trimmed.replace(/[^0-9]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      normalized: digits,
      error: "Enter a valid 10-digit mobile number (starting with 6–9).",
    };
  }

  return { valid: true, normalized: digits, error: null };
}

/**
 * Sanitizes live input for mobile number fields: keeps digits only (strips
 * leading 91/+91 if pasted as 12 digits or 0 if 11 digits) and caps at 10 digits.
 */
export function sanitizeMobileInput(raw: string): string {
  let digits = String(raw || "").replace(/[^0-9]/g, "");
  if (digits.length >= 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length >= 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

export function normalizeLoyaltyConfig(raw: unknown): LoyaltyConfig {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rpp = Number(obj.rupees_per_point);
  const rvpp = Number(obj.rupee_value_per_point);
  const minRedeem = Number(obj.min_redeem_points);
  const maxStaffDisc = Number(obj.max_staff_discount_pct);
  return {
    enabled: obj.enabled !== undefined ? Boolean(obj.enabled) : DEFAULT_LOYALTY_CONFIG.enabled,
    auto_earn: obj.auto_earn !== undefined ? Boolean(obj.auto_earn) : DEFAULT_LOYALTY_CONFIG.auto_earn,
    rupees_per_point: Number.isFinite(rpp) && rpp > 0 ? Math.min(10000, rpp) : DEFAULT_LOYALTY_CONFIG.rupees_per_point,
    rupee_value_per_point:
      Number.isFinite(rvpp) && rvpp > 0 ? Math.min(1000, rvpp) : DEFAULT_LOYALTY_CONFIG.rupee_value_per_point,
    min_redeem_points:
      Number.isFinite(minRedeem) && minRedeem >= 0 ? Math.floor(minRedeem) : DEFAULT_LOYALTY_CONFIG.min_redeem_points,
    max_staff_discount_pct:
      Number.isFinite(maxStaffDisc) && maxStaffDisc >= 0 && maxStaffDisc <= 100
        ? Math.round(maxStaffDisc)
        : 10,
  };
}

export function computeEarnedPoints(netBillRupees: number, config: LoyaltyConfig): number {
  if (!config.enabled || !config.auto_earn) return 0;
  if (!Number.isFinite(netBillRupees) || netBillRupees <= 0) return 0;
  if (!Number.isFinite(config.rupees_per_point) || config.rupees_per_point <= 0) return 0;
  return Math.max(0, Math.floor(netBillRupees / config.rupees_per_point));
}

export function computeRedeemDiscountCents(params: {
  requestedPoints: number;
  availableBalance: number;
  subtotalCents: number;
  config: LoyaltyConfig;
}): { pointsUsed: number; discountCents: number } {
  const { requestedPoints, availableBalance, subtotalCents, config } = params;
  if (!config.enabled || subtotalCents <= 0 || availableBalance <= 0) {
    return { pointsUsed: 0, discountCents: 0 };
  }
  const cleanReq = Math.max(0, Math.floor(Number(requestedPoints) || 0));
  if (cleanReq <= 0 || cleanReq < config.min_redeem_points) {
    return { pointsUsed: 0, discountCents: 0 };
  }
  const centsPerPoint = Math.max(1, Math.round(config.rupee_value_per_point * 100));
  const maxPointsForBill = Math.floor(subtotalCents / centsPerPoint);
  const pointsUsed = Math.min(cleanReq, Math.max(0, Math.floor(availableBalance)), maxPointsForBill);
  return {
    pointsUsed,
    discountCents: pointsUsed * centsPerPoint,
  };
}

export interface OrderForAggregation {
  id: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  total_rupees: number;
  created_at: string;
  status?: string | null;
  items?: Array<{ name: string; qty: number }>;
}

/**
 * Merges saved customer profiles with historical orders so past customers
 * (even before the directory existed) appear with full visit counts, spend,
 * exact last visit timestamp, and favorite items.
 */
export function aggregateCustomerMetrics(params: {
  channel: LoyaltyChannel;
  savedCustomers: CustomerProfileRecord[];
  orders: OrderForAggregation[];
}): EnrichedCustomerSummary[] {
  const { channel, savedCustomers, orders } = params;

  const byKey = new Map<string, EnrichedCustomerSummary>();
  const itemCountsByKey = new Map<string, Map<string, number>>();

  for (const c of savedCustomers) {
    const key = normalizeCustomerPhone(c.phone) || `name:${c.name.trim().toLowerCase()}`;
    byKey.set(key, {
      ...c,
      phone: normalizeCustomerPhone(c.phone) || c.phone,
      visit_count: 0,
      total_spend: 0,
      avg_bill: 0,
      first_visit_at: null,
      last_visit_at: null,
      top_items: [],
      is_derived_only: false,
    });
    itemCountsByKey.set(key, new Map());
  }

  for (const ord of orders) {
    const st = String(ord.status || "").trim().toLowerCase();
    if (st === "cancelled" || st === "canceled") continue;
    const normPhone = normalizeCustomerPhone(ord.customer_phone);
    const cleanName = String(ord.customer_name || "").trim();
    const isGenericGuest =
      !cleanName ||
      cleanName.toLowerCase() === "walk-in guest" ||
      cleanName.toLowerCase() === "walk-in customer" ||
      cleanName.toLowerCase() === "guest";

    if (!normPhone && isGenericGuest) continue;

    const key = normPhone || `name:${cleanName.toLowerCase()}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        id: `derived:${key}`,
        channel,
        phone: normPhone,
        name: cleanName || (normPhone ? `Customer ${normPhone.slice(-4)}` : "Guest"),
        email: null,
        notes: "",
        tags: [],
        points_balance: 0,
        lifetime_points_earned: 0,
        lifetime_points_redeemed: 0,
        created_at: ord.created_at,
        updated_at: ord.created_at,
        visit_count: 0,
        total_spend: 0,
        avg_bill: 0,
        first_visit_at: null,
        last_visit_at: null,
        top_items: [],
        is_derived_only: true,
      };
      byKey.set(key, entry);
      itemCountsByKey.set(key, new Map());
    } else if (entry.name.startsWith("Customer ") && !isGenericGuest) {
      entry.name = cleanName;
    }

    entry.visit_count += 1;
    entry.total_spend = Math.round((entry.total_spend + (Number(ord.total_rupees) || 0)) * 100) / 100;
    if (!entry.first_visit_at || ord.created_at < entry.first_visit_at) {
      entry.first_visit_at = ord.created_at;
    }
    if (!entry.last_visit_at || ord.created_at > entry.last_visit_at) {
      entry.last_visit_at = ord.created_at;
    }

    const itemMap = itemCountsByKey.get(key)!;
    for (const it of ord.items || []) {
      const iName = String(it.name || "").trim();
      if (!iName) continue;
      itemMap.set(iName, (itemMap.get(iName) || 0) + Math.max(1, Number(it.qty) || 1));
    }
  }

  const results: EnrichedCustomerSummary[] = [];
  for (const [key, entry] of byKey.entries()) {
    entry.avg_bill =
      entry.visit_count > 0
        ? Math.round((entry.total_spend / entry.visit_count) * 100) / 100
        : 0;
    const itemMap = itemCountsByKey.get(key);
    if (itemMap) {
      entry.top_items = Array.from(itemMap.entries())
        .map(([name, qty]) => ({ name, qty }))
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 3);
    }
    results.push(entry);
  }

  return results.sort((a, b) => {
    const tA = a.last_visit_at || a.updated_at || "";
    const tB = b.last_visit_at || b.updated_at || "";
    return tB.localeCompare(tA);
  });
}
