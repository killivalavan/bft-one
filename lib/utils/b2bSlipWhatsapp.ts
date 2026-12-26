import { formatCafeName } from "./bakerUtils.ts";
import {
  resolveStoreWhatsAppConfig,
  sanitizeBusinessPhone,
  type WhatsAppStoreConfig,
} from "../whatsapp/whatsappConfig.ts";
import { buildWhatsAppDeepLink } from "../whatsapp/deepLink.ts";

export interface SlipItemNormalized {
  id?: string;
  productId?: string;
  name: string;
  qty: number;
  unit: string;
  rate: number;
  amount: number; // positive for delivered, negative for returned
  isReturn: boolean;
  making_cost?: number;
  has_verified_cost?: boolean;
}

export interface B2BSlipSummary {
  isLegacyPureReturn: boolean;
  deliveredItems: SlipItemNormalized[];
  returnedItems: SlipItemNormalized[];
  allItems: SlipItemNormalized[];
  deliveredQty: number;
  returnedQty: number;
  grossDelivered: number;
  returnDeduction: number;
  netTotal: number;
  hasDeliveries: boolean;
  hasReturns: boolean;
  isMixed: boolean;
  isPureReturn: boolean;
  isZeroReplacement: boolean;
}

/**
 * Single source of truth for partitioning any B2B dispatch slip (legacy pure delivery,
 * legacy RET-* return, mixed delivery + return, 1-for-1 replacement, or net-credit slip)
 * into delivered vs returned line items and exact rupee totals.
 */
export function summarizeB2BSlip(inv: any): B2BSlipSummary {
  const invoiceNumber = String(inv?.invoiceNumber || inv?.slip_number || inv?.invoice_number || "");
  const titleUpper = String(inv?.title || "").toUpperCase();
  const rawTotal = Number(
    inv?.totalAmount !== undefined && inv?.totalAmount !== null
      ? inv.totalAmount
      : (inv?.total_amount ?? 0)
  );
  const safeRawTotal = Number.isFinite(rawTotal) ? rawTotal : 0;

  const rawItems: any[] = Array.isArray(inv?.items) ? inv.items : [];
  const hasExplicitItemFlags = rawItems.some(
    (it) =>
      it &&
      (typeof it.isReturn === "boolean" ||
        typeof it.is_return === "boolean" ||
        Number(it.amount) < 0)
  );

  const isLegacyPureReturn = Boolean(
    !hasExplicitItemFlags &&
      (inv?.isReturn ||
        inv?.is_return ||
        invoiceNumber.startsWith("RET-") ||
        (titleUpper.includes("RETURN") && !titleUpper.includes("DELIVERY")) ||
        safeRawTotal < 0)
  );

  const deliveredItems: SlipItemNormalized[] = [];
  const returnedItems: SlipItemNormalized[] = [];

  for (const raw of rawItems) {
    if (!raw) continue;
    const qty = Number(raw.qty) || 0;
    const rate = Number(raw.rate ?? raw.price ?? 0) || 0;
    const rawAmt =
      raw.amount !== undefined && raw.amount !== null && Number.isFinite(Number(raw.amount))
        ? Number(raw.amount)
        : qty * rate;

    const itemIsReturn = Boolean(
      raw.isReturn === true ||
        raw.is_return === true ||
        rawAmt < 0 ||
        (raw.isReturn !== false && raw.is_return !== false && isLegacyPureReturn)
    );

    const absAmt = Math.round(Math.abs(rawAmt) * 100) / 100;
    const normalized: SlipItemNormalized = {
      ...raw,
      name: String(raw.name || "Item"),
      qty: Number.isFinite(qty) ? Math.abs(qty) : 0,
      unit: String(raw.unit || "pcs"),
      rate: Number.isFinite(rate) ? Math.max(0, rate) : 0,
      amount: itemIsReturn ? -absAmt : absAmt,
      isReturn: itemIsReturn,
    };

    if (itemIsReturn) {
      returnedItems.push(normalized);
    } else {
      deliveredItems.push(normalized);
    }
  }

  let grossDelivered = Math.round(deliveredItems.reduce((s, it) => s + Math.abs(it.amount), 0) * 100) / 100;
  let returnDeduction = Math.round(returnedItems.reduce((s, it) => s + Math.abs(it.amount), 0) * 100) / 100;

  // Fallback for legacy itemless slips
  if (rawItems.length === 0) {
    if (isLegacyPureReturn) {
      returnDeduction = Math.abs(safeRawTotal);
    } else {
      grossDelivered = Math.max(0, safeRawTotal);
    }
  }

  const deliveredQty = deliveredItems.reduce((s, it) => s + it.qty, 0);
  const returnedQty = returnedItems.reduce((s, it) => s + it.qty, 0);
  const hasDeliveries = deliveredItems.length > 0 || (rawItems.length === 0 && !isLegacyPureReturn && safeRawTotal > 0);
  const hasReturns = returnedItems.length > 0 || (rawItems.length === 0 && isLegacyPureReturn);
  const isMixed = deliveredItems.length > 0 && returnedItems.length > 0;
  const isPureReturn = !hasDeliveries && hasReturns;
  const netTotal = Math.round((grossDelivered - returnDeduction) * 100) / 100;
  const isZeroReplacement = isMixed && netTotal === 0;

  return {
    isLegacyPureReturn,
    deliveredItems,
    returnedItems,
    allItems: [...deliveredItems, ...returnedItems],
    deliveredQty,
    returnedQty,
    grossDelivered,
    returnDeduction,
    netTotal,
    hasDeliveries,
    hasReturns,
    isMixed,
    isPureReturn,
    isZeroReplacement,
  };
}

export interface WhatsAppSlipParams {
  slip: {
    invoiceNumber: string;
    date?: string;
    customerName: string;
    customerPhone?: string;
    totalAmount: number;
    paidAmount?: number;
    balanceDue?: number;
    status?: string;
    isReturn?: boolean;
    title?: string;
    items: Array<{
      name: string;
      qty: number;
      rate: number;
      amount?: number;
      isReturn?: boolean;
    }>;
  };
  business?: {
    id?: string;
    name?: string;
    phone?: string | null;
    upi_id?: string | null;
    enabled_modules?: Record<string, unknown> | null;
  } | null;
  isReturn?: boolean;
  whatsappConfigOverride?: Partial<WhatsAppStoreConfig>;
}

export function formatSlipDisplayDate(dateStr?: string): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = d.getDate();
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = months[d.getMonth()] || d.toLocaleString("en-US", { month: "short" });
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

export function formatContactNumber(phoneStr?: string): string {
  if (!phoneStr || !phoneStr.trim()) return "";
  const digits = phoneStr.replace(/[^0-9]/g, "");
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return phoneStr;
}

export function generateWhatsAppSlipMessage(params: WhatsAppSlipParams): { message: string; waUrl: string } {
  const { slip, business, isReturn, whatsappConfigOverride } = params;

  const baseWaConfig = resolveStoreWhatsAppConfig(business);
  const waConfig: WhatsAppStoreConfig = whatsappConfigOverride
    ? { ...baseWaConfig, ...whatsappConfigOverride }
    : baseWaConfig;

  // Resolve store contact and payment details from business profile & tenant cache
  let businessPhone = sanitizeBusinessPhone(
    waConfig.whatsapp_phone || business?.phone,
    business?.id
  );
  let businessUpi = (business as any)?.upi_id?.trim() || "";

  if (typeof window !== "undefined" && business?.id) {
    try {
      const extraStr = localStorage.getItem(`bftone_tenant_extra_${business.id}`);
      if (extraStr) {
        const extra = JSON.parse(extraStr);
        if (!businessPhone && extra.phone) {
          businessPhone = sanitizeBusinessPhone(extra.phone, business.id);
        }
        if (!businessUpi && extra.upi_id) businessUpi = extra.upi_id.trim();
      }
    } catch {}
  }

  const bizDisplayName = (business?.name || "Your Business").toUpperCase();

  const contactFormatted = formatContactNumber(businessPhone);
  const divider = "━━━━━━━━━━━━━━━━━━";
  const displayDate = formatSlipDisplayDate(slip.date);
  const formattedStore = formatCafeName(slip.customerName);

  const summary = summarizeB2BSlip({
    ...slip,
    isReturn: isReturn ?? slip.isReturn,
  });

  const isPureReturn = summary.isPureReturn || (Boolean(isReturn) && !summary.hasDeliveries);
  const isMixed = summary.isMixed;
  const absTotal = Math.abs(
    isMixed ? summary.netTotal : (slip.totalAmount || summary.netTotal || 0)
  );

  const deliveredLines = summary.deliveredItems.map((it) => {
    const itAmt = Math.abs(it.amount !== undefined ? it.amount : it.qty * it.rate);
    const rateSegment = waConfig.include_item_rates ? ` @ ₹${it.rate}` : "";
    return `📦 ${it.qty} × ${it.name}${rateSegment} = ₹${itAmt.toLocaleString("en-IN")}`;
  });

  const returnedLines = summary.returnedItems.map((it) => {
    const itAmt = Math.abs(it.amount !== undefined ? it.amount : it.qty * it.rate);
    const rateSegment = waConfig.include_item_rates ? ` @ ₹${it.rate}` : "";
    return `🔄 ${it.qty} × ${it.name}${rateSegment} = -₹${itAmt.toLocaleString("en-IN")}`;
  });

  const legacyItemsLines = (slip.items || []).map((it) => {
    const itAmt = Math.abs(it.amount !== undefined ? it.amount : it.qty * it.rate);
    const rateSegment = waConfig.include_item_rates ? ` @ ₹${it.rate}` : "";
    return `📦 ${it.qty} × ${it.name}${rateSegment} = ${isPureReturn ? "-" : ""}₹${itAmt.toLocaleString("en-IN")}`;
  });

  const paymentLines: string[] = [];
  if (waConfig.include_upi && businessUpi) {
    paymentLines.push(`💳 *UPI ID:* \`${businessUpi}\``);
  }
  if (waConfig.include_contact_phone && contactFormatted) {
    paymentLines.push(`📞 *Contact:* ${contactFormatted}`);
  }
  const paymentBlock = paymentLines.length > 0 ? `\n\n${paymentLines.join("\n")}` : "";

  const formatPositivePaymentLines = (payable: number) => {
    const rawPaid = Number(slip.paidAmount ?? 0);
    const safePaid = Number.isFinite(rawPaid) && rawPaid > 0 ? Math.round(rawPaid * 100) / 100 : 0;
    if (slip.status === "paid" || (safePaid > 0 && safePaid >= payable)) {
      return `📌 *Payment Status:* ✅ Settled (Paid)`;
    }
    if (safePaid > 0 && safePaid < payable) {
      const due =
        slip.balanceDue !== undefined && Number.isFinite(Number(slip.balanceDue))
          ? Math.max(0, Math.round(Number(slip.balanceDue) * 100) / 100)
          : Math.max(0, Math.round((payable - safePaid) * 100) / 100);
      return (
        `💵 *Paid on Delivery:* ₹${safePaid.toLocaleString("en-IN")}\n` +
        `📌 *Balance Due:* ₹${due.toLocaleString("en-IN")} (Pending Settlement)`
      );
    }
    return `📌 *Payment Status:* ⏳ Pending Settlement`;
  };

  const defaultDeliveryFooter = "🙏 Thank you for your business and continued support! 🤝✨";
  const defaultReturnFooter = "🙏 Thank you! Items successfully received & credited. 🤝✨";
  const customFooter = waConfig.custom_footer?.trim();
  const deliveryFooter = customFooter || defaultDeliveryFooter;
  const returnFooter = customFooter || defaultReturnFooter;

  let message: string;
  if (isMixed) {
    const netLine = summary.netTotal > 0
      ? `💰 *Net Payable: ₹${summary.netTotal.toLocaleString("en-IN")}*\n` +
        formatPositivePaymentLines(summary.netTotal)
      : summary.netTotal === 0
        ? `⚖️ *Net Payable: ₹0 (1-for-1 Replacement)*\n` +
          `📌 *Payment Status:* ✅ Settled (Zero Balance)`
        : `📉 *Net Credit Deducted: -₹${Math.abs(summary.netTotal).toLocaleString("en-IN")}*\n` +
          `📌 *Balance Adjustment:* Credited against outstanding due balance`;

    message =
      `🧾 *DELIVERY & RETURN SLIP – ${bizDisplayName}* 🍰\n\n` +
      `📅 *Date:* ${displayDate}\n` +
      `🏪 *Store:* ${formattedStore}\n` +
      `🔖 *Slip No:* ${slip.invoiceNumber}\n\n` +
      `📦 *Dispatched Items:*\n\n` +
      `${deliveredLines.join("\n")}\n\n` +
      `🔄 *Returned / Expired (Deducted):*\n\n` +
      `${returnedLines.join("\n")}\n\n` +
      `${divider}\n` +
      `🧾 *Gross Delivered:* ₹${summary.grossDelivered.toLocaleString("en-IN")}\n` +
      `📉 *Less Returns:* -₹${summary.returnDeduction.toLocaleString("en-IN")}\n` +
      `${netLine}\n` +
      `${divider}` +
      paymentBlock +
      `\n\n${deliveryFooter}`;
  } else if (isPureReturn) {
    message =
      `🔄 *RETURN & CREDIT SLIP – ${bizDisplayName}* 🧾\n\n` +
      `📅 *Date:* ${displayDate}\n` +
      `🏪 *Store:* ${formattedStore}\n` +
      `🔖 *Slip No:* ${slip.invoiceNumber}\n\n` +
      `📦 *Returned / Expired Items Taken Back:*\n\n` +
      `${(returnedLines.length > 0 ? returnedLines : legacyItemsLines).join("\n")}\n\n` +
      `${divider}\n` +
      `📉 *Total Deducted Amount: -₹${absTotal.toLocaleString("en-IN")}*\n` +
      `📌 *Balance Adjustment:* Deducted from outstanding due balance\n` +
      `${divider}` +
      paymentBlock +
      `\n\n${returnFooter}`;
  } else {
    message =
      `🧾 *DELIVERY SLIP – ${bizDisplayName}* 🍰\n\n` +
      `📅 *Date:* ${displayDate}\n` +
      `🏪 *Store:* ${formattedStore}\n` +
      `🔖 *Slip No:* ${slip.invoiceNumber}\n\n` +
      `📦 *Dispatched Items:*\n\n` +
      `${(deliveredLines.length > 0 ? deliveredLines : legacyItemsLines).join("\n")}\n\n` +
      `${divider}\n` +
      `💰 *Total Amount: ₹${absTotal.toLocaleString("en-IN")}*\n` +
      `${formatPositivePaymentLines(absTotal)}\n` +
      `${divider}` +
      paymentBlock +
      `\n\n${deliveryFooter}`;
  }

  // Direct api.whatsapp.com URL avoids wa.me 302 HTTP redirect which causes emoji character corruption
  const waUrl = buildWhatsAppDeepLink(
    slip.customerPhone,
    message,
    waConfig.default_country_code
  );

  return { message, waUrl };
}

/**
 * Normalizes a raw dispatch record (whether from relational b2b_dispatches or JSONB _b2b_data)
 * into a consistent, robust B2B dispatch contract with balance calculation and return detection.
 */
export function normalizeDispatch(inv: any) {
  if (!inv) return inv;
  const invoiceNumber = inv.invoiceNumber || inv.slip_number || inv.invoice_number || `SLIP-${inv.id || "0"}`;
  const hasRawTotal =
    (inv.totalAmount !== undefined && inv.totalAmount !== null) ||
    (inv.total_amount !== undefined && inv.total_amount !== null);
  const rawTotal = Number(
    inv.totalAmount !== undefined && inv.totalAmount !== null ? inv.totalAmount : (inv.total_amount ?? 0)
  );
  const rawPaid = Number(
    inv.paidAmount !== undefined && inv.paidAmount !== null ? inv.paidAmount : (inv.paid_amount ?? 0)
  );
  const paidAmount = Number.isFinite(rawPaid) ? rawPaid : 0;

  const summary = summarizeB2BSlip(inv);
  const isMixed = summary.isMixed;

  // For mixed slips or slips without an explicit total, derive net total from normalized line items;
  // for non-mixed legacy slips with explicit totalAmount, preserve rawTotal for full backward compatibility.
  const effectiveTotal = isMixed || !hasRawTotal
    ? summary.netTotal
    : (summary.isPureReturn ? -Math.abs(Number.isFinite(rawTotal) ? rawTotal : 0) : (Number.isFinite(rawTotal) ? rawTotal : 0));

  const isReturn = Boolean(summary.isPureReturn || effectiveTotal < 0);
  const totalAmount = isReturn ? -Math.abs(effectiveTotal) : effectiveTotal;

  const rawDue = Number(
    inv.balanceDue !== undefined && inv.balanceDue !== null
      ? inv.balanceDue
      : (inv.balance_due ?? (isReturn ? -(Math.abs(totalAmount) - paidAmount) : Math.max(0, totalAmount - paidAmount)))
  );

  const balanceDue = isReturn
    ? (paidAmount >= Math.abs(totalAmount) ? 0 : -Math.abs(Number.isFinite(rawDue) && rawDue !== 0 ? rawDue : Math.max(0, Math.abs(totalAmount) - paidAmount)))
    : (Number.isFinite(rawDue) ? Math.max(0, rawDue) : Math.max(0, totalAmount - paidAmount));

  const customerName = inv.customerName || inv.client_name || inv.customer_name || "Partner Store";
  const customerPhone = inv.customerPhone || inv.client_phone || inv.customer_phone || "";
  const customerAddress = inv.customerAddress || inv.client_address || inv.customer_address || "";
  const clientId = inv.clientId || inv.client_id || "";

  const rawStatus = String(inv.status || "").toLowerCase();
  const status = isReturn
    ? (rawStatus === "paid" || paidAmount >= Math.abs(totalAmount) ? "paid" : "unpaid")
    : (rawStatus === "paid" || balanceDue <= 0 ? "paid" : "unpaid");

  const finalPaidAmount = status === "paid" ? Math.max(paidAmount, Math.abs(totalAmount)) : paidAmount;
  const finalBalanceDue = status === "paid" ? 0 : balanceDue;

  const defaultTitle = isMixed
    ? (summary.isZeroReplacement
        ? "DELIVERY & REPLACEMENT SLIP"
        : isReturn
          ? "DELIVERY & RETURN CREDIT SLIP"
          : "DELIVERY & RETURN SLIP")
    : isReturn
      ? "RETURN & CREDIT SLIP"
      : "DELIVERY SLIP";

  return {
    ...inv,
    id: inv.id || invoiceNumber,
    invoiceNumber,
    slip_number: invoiceNumber,
    customerName,
    client_name: customerName,
    customerPhone,
    client_phone: customerPhone,
    customerAddress,
    client_address: customerAddress,
    clientId,
    client_id: clientId,
    items: Array.isArray(inv.items) ? summary.allItems : inv.items,
    grossDelivered: summary.grossDelivered,
    returnDeduction: summary.returnDeduction,
    isMixed,
    hasReturns: summary.hasReturns,
    hasDeliveries: summary.hasDeliveries,
    totalAmount,
    total_amount: totalAmount,
    paidAmount: finalPaidAmount,
    paid_amount: finalPaidAmount,
    balanceDue: finalBalanceDue,
    balance_due: finalBalanceDue,
    status,
    isReturn,
    is_return: isReturn,
    title: inv.title || defaultTitle,
    date: inv.date || inv.invoice_date || (inv.created_at ? inv.created_at.split("T")[0] : new Date().toISOString().split("T")[0]),
  };
}

