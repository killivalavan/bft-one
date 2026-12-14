/**
 * Shared Cafe POS order integrity helpers:
 * - Canonical cancellation check (handles both "cancelled" and legacy "canceled")
 * - Server-authoritative order pricing, GST, loyalty + role-capped manual discounts
 * - Split Cash + UPI validation
 */

export const DEFAULT_MAX_STAFF_DISCOUNT_PCT = 10;

/**
 * Recognizes both canonical "cancelled" and legacy "canceled" regardless of case.
 */
export function isOrderCancelled(status: string | null | undefined): boolean {
  const s = String(status || "").trim().toLowerCase();
  return s === "cancelled" || s === "canceled";
}

export interface OrderPricingLine {
  product_id: string;
  qty: number;
}

export interface VerifiedTotalsInput {
  catalogPriceById: Map<string, number>;
  items: OrderPricingLine[];
  applyGst: boolean;
  loyaltyDiscountCents?: number;
  manualDiscountCents?: number;
  maxStaffDiscountPct?: number;
  isAdmin: boolean;
}

export interface VerifiedTotalsResult {
  valid: boolean;
  error?: string;
  subtotalCents: number;
  taxCents: number;
  loyaltyDiscountCents: number;
  manualDiscountCents: number;
  totalDiscountCents: number;
  totalCents: number;
  pricedItems: Array<{ product_id: string; qty: number; price_cents: number }>;
}

/**
 * Computes authoritative totals from catalog DB prices and enforces role-based
 * manual discount caps so client requests cannot tamper with prices or totals.
 */
export function computeVerifiedOrderTotals(
  input: VerifiedTotalsInput
): VerifiedTotalsResult {
  const pricedItems: Array<{ product_id: string; qty: number; price_cents: number }> = [];
  let subtotalCents = 0;

  for (const item of input.items) {
    const pid = String(item?.product_id || "").trim();
    const qty = Math.floor(Number(item?.qty) || 0);
    if (!pid || qty <= 0) continue;
    const catalogPrice = input.catalogPriceById.get(pid);
    if (catalogPrice === undefined || !Number.isFinite(catalogPrice) || catalogPrice < 0) {
      return {
        valid: false,
        error: `Product ${pid} not found in active catalog.`,
        subtotalCents: 0,
        taxCents: 0,
        loyaltyDiscountCents: 0,
        manualDiscountCents: 0,
        totalDiscountCents: 0,
        totalCents: 0,
        pricedItems: [],
      };
    }
    const unitPrice = Math.round(catalogPrice);
    subtotalCents += unitPrice * qty;
    pricedItems.push({ product_id: pid, qty, price_cents: unitPrice });
  }

  if (pricedItems.length === 0) {
    return {
      valid: false,
      error: "Order must contain at least one valid item.",
      subtotalCents: 0,
      taxCents: 0,
      loyaltyDiscountCents: 0,
      manualDiscountCents: 0,
      totalDiscountCents: 0,
      totalCents: 0,
      pricedItems: [],
    };
  }

  const taxCents = input.applyGst ? Math.round(subtotalCents * 0.05) : 0;
  const grossCents = subtotalCents + taxCents;

  const requestedLoyalty = Math.max(0, Math.round(Number(input.loyaltyDiscountCents) || 0));
  const loyaltyDiscountCents = Math.min(requestedLoyalty, grossCents);
  const remainingAfterLoyalty = Math.max(0, grossCents - loyaltyDiscountCents);

  const requestedManual = Math.max(0, Math.round(Number(input.manualDiscountCents) || 0));
  const maxStaffPct =
    Number.isFinite(Number(input.maxStaffDiscountPct))
      ? Math.min(100, Math.max(0, Number(input.maxStaffDiscountPct)))
      : DEFAULT_MAX_STAFF_DISCOUNT_PCT;

  if (!input.isAdmin && requestedManual > 0) {
    const maxAllowedCents = Math.round((subtotalCents * maxStaffPct) / 100);
    if (requestedManual > maxAllowedCents) {
      return {
        valid: false,
        error: `Staff manual discount cannot exceed ${maxStaffPct}% of subtotal.`,
        subtotalCents,
        taxCents,
        loyaltyDiscountCents,
        manualDiscountCents: 0,
        totalDiscountCents: loyaltyDiscountCents,
        totalCents: remainingAfterLoyalty,
        pricedItems,
      };
    }
  }

  const manualDiscountCents = Math.min(requestedManual, remainingAfterLoyalty);
  const totalDiscountCents = loyaltyDiscountCents + manualDiscountCents;
  const totalCents = Math.max(0, grossCents - totalDiscountCents);

  return {
    valid: true,
    subtotalCents,
    taxCents,
    loyaltyDiscountCents,
    manualDiscountCents,
    totalDiscountCents,
    totalCents,
    pricedItems,
  };
}

export interface PaymentSplitValidation {
  valid: boolean;
  cashCents: number;
  upiCents: number;
  error?: string;
}

export function validatePaymentSplit(params: {
  totalCents: number;
  cashCents: number;
  upiCents: number;
}): PaymentSplitValidation {
  const total = Math.max(0, Math.round(Number(params.totalCents) || 0));
  const cash = Math.round(Number(params.cashCents) || 0);
  const upi = Math.round(Number(params.upiCents) || 0);

  if (cash < 0 || upi < 0) {
    return { valid: false, cashCents: 0, upiCents: 0, error: "Split amounts cannot be negative." };
  }
  if (cash + upi !== total) {
    return {
      valid: false,
      cashCents: cash,
      upiCents: upi,
      error: "Split Cash + UPI must equal the payable total.",
    };
  }
  return { valid: true, cashCents: cash, upiCents: upi };
}

/**
 * Extracts the exact missing column name from a PostgREST PGRST204 schema-cache error
 * (e.g. "Could not find the 'order_type' column of 'orders' in the schema cache").
 */
export function extractMissingColumnFromPgrstError(
  error: { code?: string | null; message?: string | null } | null | undefined
): string | null {
  if (!error) return null;
  const msg = String(error.message || "");
  if (error.code !== "PGRST204" && !msg.includes("column") && !msg.includes("schema cache")) {
    return null;
  }
  const match = msg.match(/Could not find the '([^']+)' column/i);
  if (match?.[1]) return match[1];
  const pgMatch = msg.match(/column "([^"]+)" of relation/i);
  return pgMatch?.[1] || null;
}
