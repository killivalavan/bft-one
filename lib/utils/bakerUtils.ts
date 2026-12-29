/**
 * Baker Mode Shared Helpers & Typography Formatters
 */
import { format } from "date-fns";

/**
 * Smart formatting for Cafe / Store names.
 * Ensures acronyms like OMR, ECR, GST, POS, B2B are uppercase,
 * and all words are capitalized properly with premium typography handling.
 * Example: "sunrise cafe omr" -> "Sunrise Cafe OMR"
 */
export function formatCafeName(str: string): string {
  if (!str) return "";
  const acronyms = new Set(["omr", "ecr", "gst", "pos", "hq", "iit", "tcs", "cts", "b2b"]);
  return str
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) => {
      // Check if word or cleaned word matches an acronym
      const clean = word.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (acronyms.has(clean)) {
        return word.toUpperCase();
      }
      // Handle hyphenated words like "Cafe-Central"
      if (word.includes("-")) {
        return word
          .split("-")
          .map((w) => {
            const c = w.toLowerCase().replace(/[^a-z0-9]/g, "");
            if (acronyms.has(c)) return w.toUpperCase();
            return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
          })
          .join("-");
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

export function toLocalIsoDate(input?: any): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  if (input) {
    const parsed = new Date(input);
    if (!isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
    }
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function computeB2BPaymentAllocations(params: {
  slips: any[];
  amount: number;
  clientName: string;
  clientId?: string;
  referenceNo?: string;
}): Array<{ id: string; amount: number; slip: any }> {
  const { slips, amount, clientName, clientId = "", referenceNo = "" } = params;
  const isRefund = amount < 0;
  const cleanTargetName = clientName.toLowerCase().trim();
  const cleanTargetId = String(clientId || "").trim();
  const targetSlips = (slips || []).filter((s: any) => {
    if (s?.channel && s.channel !== "b2b") return false;
    if (referenceNo) {
      const slipNo = String(s.slip_number || s.invoiceNumber || "").trim();
      return slipNo === referenceNo;
    }
    const rowClientId = String(s.client_id || s.clientId || "").trim();
    if (cleanTargetId && rowClientId && rowClientId === cleanTargetId) {
      return true;
    }
    const rowName = String(s.client_name || s.customerName || "").toLowerCase().trim();
    return Boolean(cleanTargetName && rowName === cleanTargetName);
  });

  const allocations: Array<{ id: string; amount: number; slip: any }> = [];
  let remaining = Math.round(Math.abs(amount) * 100) / 100;

  for (const slip of targetSlips) {
    if (remaining <= 0) break;
    const slipTotal = Number(slip.total_amount ?? slip.totalAmount ?? 0);
    const rawPaid = Math.max(0, Number(slip.paid_amount ?? slip.paidAmount ?? 0));
    const rawBal = slip.balance_due ?? slip.balanceDue;
    if (isRefund) {
      if (slipTotal >= 0) continue;
      const absDue = Math.round(Math.abs(Number(rawBal ?? (Math.abs(slipTotal) - rawPaid))) * 100) / 100;
      if (absDue <= 0) continue;
      const apply = Math.round(Math.min(remaining, absDue) * 100) / 100;
      remaining = Math.round((remaining - apply) * 100) / 100;
      allocations.push({ id: slip.id, amount: apply, slip });
    } else {
      if (slipTotal <= 0) continue;
      const slipDue = Math.round(Math.max(0, Number(rawBal ?? Math.max(0, slipTotal - rawPaid))) * 100) / 100;
      if (slipDue <= 0) continue;
      const apply = Math.round(Math.min(remaining, slipDue) * 100) / 100;
      remaining = Math.round((remaining - apply) * 100) / 100;
      allocations.push({ id: slip.id, amount: apply, slip });
    }
  }

  return allocations;
}

/**
 * Signed unsettled balance for a single B2B slip:
 * > 0 = customer still owes money; < 0 = unsettled return credit owed to customer; 0 = settled.
 */
export function getB2BSlipRemainingDue(inv: any): number {
  if (!inv) return 0;
  const status = String(inv.status || "").toLowerCase();
  if (status === "paid") return 0;
  const rawTotal = Number(inv.totalAmount ?? inv.total_amount ?? 0);
  if (!Number.isFinite(rawTotal) || rawTotal === 0) return 0;
  const absTotal = Math.abs(rawTotal);
  const paid = Math.max(0, Math.abs(Number(inv.paidAmount ?? inv.paid_amount ?? 0)));
  const isRet = Boolean(inv.isReturn || inv.is_return || rawTotal < 0);
  if (isRet && rawTotal <= 0) {
    const absCredit = Math.max(0, absTotal - paid);
    return absCredit > 0 ? -Math.round(absCredit * 100) / 100 : 0;
  }
  const explicitDue = inv.balanceDue ?? inv.balance_due;
  const due =
    explicitDue !== undefined && explicitDue !== null && Number.isFinite(Number(explicitDue))
      ? Math.max(0, Number(explicitDue))
      : Math.max(0, absTotal - paid);
  return Math.round(due * 100) / 100;
}

/**
 * Authoritative ledger aggregation across a set of B2B slips (handles partial payments & return credits).
 */
export function computeB2BLedgerTotals(slips: any[]): {
  totalBilled: number;
  collectedAmount: number;
  unpaidDues: number;
  unpaidCount: number;
  paidCount: number;
} {
  let totalBilled = 0;
  let deliveryDues = 0;
  let returnCredits = 0;
  let unpaidCount = 0;
  let paidCount = 0;

  for (const inv of slips || []) {
    const rawTotal = Number(inv?.totalAmount ?? inv?.total_amount ?? 0);
    if (Number.isFinite(rawTotal)) {
      totalBilled += rawTotal;
    }
    const signedDue = getB2BSlipRemainingDue(inv);
    if (signedDue > 0) {
      deliveryDues += signedDue;
      unpaidCount += 1;
    } else if (signedDue < 0) {
      returnCredits += Math.abs(signedDue);
    } else {
      paidCount += 1;
    }
  }

  const roundedBilled = Math.round(totalBilled * 100) / 100;
  const unpaidDues = Math.round(Math.max(0, deliveryDues - returnCredits) * 100) / 100;
  const collectedAmount = Math.round(Math.max(0, roundedBilled - unpaidDues) * 100) / 100;
  return { totalBilled: roundedBilled, collectedAmount, unpaidDues, unpaidCount, paidCount };
}

export function normalizeB2BProduct(p: any) {
  const rawPrice = Number(
    p.selling_price !== undefined && p.selling_price !== null ? p.selling_price : (p.rate ?? p.price ?? 0)
  );
  const sPrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
  const rawCost = Number(
    p.making_cost !== undefined && p.making_cost !== null ? p.making_cost : (sPrice > 0 ? Math.round(sPrice * 0.42) : 0)
  );
  const mCost = Number.isFinite(rawCost) ? Math.max(0, rawCost) : 0;
  const rawProfit = Number(p.unit_profit !== undefined && p.unit_profit !== null ? p.unit_profit : (sPrice - mCost));
  const uProfit = Math.round((Number.isFinite(rawProfit) ? rawProfit : sPrice - mCost) * 100) / 100;
  const rawMargin = Number(
    p.profit_margin_pct !== undefined && p.profit_margin_pct !== null
      ? p.profit_margin_pct
      : (sPrice > 0 ? Math.round(((uProfit / sPrice) * 100) * 10) / 10 : 0)
  );
  const mPct = Number.isFinite(rawMargin) ? rawMargin : 0;

  return {
    ...p,
    id: String(p.id || `prod-${Date.now()}`),
    name: p.name || "Bakery Item",
    category: p.category || "General",
    rate: sPrice,
    selling_price: sPrice,
    making_cost: mCost,
    unit_profit: uProfit,
    profit_margin_pct: mPct,
    unit: p.unit || "Unit",
    is_active: p.is_active !== undefined ? Boolean(p.is_active) : true,
    min_order_qty: Number(p.min_order_qty || 1),
    stock_available: Number(p.stock_available || 0),
  };
}

/**
 * Capitalize item / product names cleanly.
 */
export function capitalizeWords(str: string): string {
  if (!str) return "";
  return str
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export interface BakerCustomerStore {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  business_id?: string;
}

/**
 * Legacy sample store IDs that were previously pre-populated on new accounts.
 * Filtered out automatically so new accounts start completely clean.
 */
const LEGACY_SAMPLE_STORE_IDS = new Set(["cust-chai", "cust-corner"]);

export const DEFAULT_BAKER_SAMPLE_STORES: BakerCustomerStore[] = [];

/**
 * Validates baker customer store objects and ensures valid name and id.
 * Filters out legacy sample stores so new clients start with a clean slate.
 */
export function sanitizeBakerStores(stores: any[]): BakerCustomerStore[] {
  if (!Array.isArray(stores)) return [];
  return stores.filter((s) => {
    if (!s || typeof s !== "object") return false;
    if (!s.id || !s.name || !String(s.name).trim()) return false;
    if (LEGACY_SAMPLE_STORE_IDS.has(String(s.id))) return false;
    return true;
  });
}

/**
 * Helper to reliably extract a Date object from any slip/invoice object format.
 */
export function getSlipDate(slip: any): Date {
  if (!slip) return new Date();
  if (slip.createdAt) {
    const d = new Date(slip.createdAt);
    if (!isNaN(d.getTime())) return d;
  }
  if (slip.created_at) {
    const d = new Date(slip.created_at);
    if (!isNaN(d.getTime())) return d;
  }
  if (slip.invoice_date) {
    const d = new Date(slip.invoice_date);
    if (!isNaN(d.getTime())) return d;
  }
  if (slip.date) {
    const d = new Date(slip.date);
    if (!isNaN(d.getTime())) return d;
  }
  return new Date();
}

export interface CafeCustomer {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  business_id?: string;
  totalBilled: number;
  totalPaid: number;
  unpaidDues: number;
  slipsCount: number;
  deliverySlipsCount: number;
  returnSlipsCount: number;
  lastTransactionDate?: string;
}

/**
 * Date preset interval helper for B2B Customer Analytics and Ledger views.
 */
export function getDateRangeInterval(
  preset: "today" | "week" | "month" | "custom" | "all",
  customStart?: string,
  customEnd?: string
): { start: Date; end: Date; label: string } {
  const now = new Date();
  if (preset === "today") {
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { start: s, end: e, label: `Today (${format(now, "MMM dd, yyyy")})` };
  }
  if (preset === "week") {
    const s = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    s.setHours(0, 0, 0, 0);
    const e = new Date();
    e.setHours(23, 59, 59, 999);
    return { start: s, end: e, label: `Last 7 Days (${format(s, "MMM dd")} – ${format(e, "MMM dd, yyyy")})` };
  }
  if (preset === "month") {
    const s = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    s.setHours(0, 0, 0, 0);
    const e = new Date();
    e.setHours(23, 59, 59, 999);
    return { start: s, end: e, label: `Last 30 Days (${format(s, "MMM dd")} – ${format(e, "MMM dd, yyyy")})` };
  }
  if (preset === "custom" && customStart && customEnd) {
    const s = new Date(customStart);
    s.setHours(0, 0, 0, 0);
    const e = new Date(customEnd);
    e.setHours(23, 59, 59, 999);
    return { start: s, end: e, label: `${format(s, "MMM dd, yyyy")} – ${format(e, "MMM dd, yyyy")}` };
  }
  // All Time
  return { start: new Date(2000, 0, 1), end: new Date(2100, 0, 1), label: "All Recorded Dispatches (Lifetime)" };
}

export interface BakerProduct {
  id: string;
  name: string;
  selling_price: number;
  rate?: number;
  price?: number;
  making_cost: number;
  unit_profit: number;
  profit_margin_pct: number;
  unit: string;
  is_active: boolean;
  category?: string;
  min_order_qty?: number;
  stock_available?: number;
}

export function normalizeBakerProduct(p: any): BakerProduct {
  if (!p) {
    return {
      id: `bp-${Date.now()}`,
      name: "Product Item",
      selling_price: 0,
      rate: 0,
      making_cost: 0,
      unit_profit: 0,
      profit_margin_pct: 0,
      unit: "Pcs",
      is_active: true,
    };
  }

  const rawPrice = Number(p.selling_price !== undefined && p.selling_price !== null ? p.selling_price : (p.rate ?? p.price ?? 0));
  const validPrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;

  const rawCost = Number(p.making_cost !== undefined && p.making_cost !== null ? p.making_cost : (validPrice > 0 ? Math.round(validPrice * 0.42) : 0));
  const validCost = Number.isFinite(rawCost) ? Math.max(0, rawCost) : 0;

  const rawProfit = Number(p.unit_profit !== undefined && p.unit_profit !== null ? p.unit_profit : (validPrice - validCost));
  const validProfit = Math.round((Number.isFinite(rawProfit) ? rawProfit : validPrice - validCost) * 100) / 100;

  const rawMargin = Number(
    p.profit_margin_pct !== undefined && p.profit_margin_pct !== null
      ? p.profit_margin_pct
      : (validPrice > 0 ? Math.round(((validProfit / validPrice) * 100) * 10) / 10 : 0)
  );
  const validMargin = Number.isFinite(rawMargin) ? rawMargin : 0;

  return {
    id: String(p.id || `bp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`),
    name: capitalizeWords(String(p.name || "Bakery Item")),
    selling_price: validPrice,
    rate: validPrice,
    making_cost: validCost,
    unit_profit: validProfit,
    profit_margin_pct: validMargin,
    unit: String(p.unit || "Pcs"),
    is_active: p.is_active !== undefined ? Boolean(p.is_active) : true,
    category: p.category || "General",
    min_order_qty: Number(p.min_order_qty || 1),
    stock_available: Number(p.stock_available || 0),
  };
}

export const INITIAL_BAKER_PRODUCTS: BakerProduct[] = [];

export interface BakerExpense {
  id: string;
  name: string;
  amount: number;
  category: "Raw Materials & Supplies" | "Packaging & Boxes" | "Utilities & Energy" | "Logistics & Delivery" | "Maintenance & Repairs" | "Other Operating Costs" | string;
  date: string;
  notes?: string;
}

export const EXPENSE_CATEGORIES = [
  "Raw Materials & Supplies",
  "Packaging & Boxes",
  "Utilities & Energy",
  "Logistics & Delivery",
  "Maintenance & Repairs",
  "Other Operating Costs",
] as const;



