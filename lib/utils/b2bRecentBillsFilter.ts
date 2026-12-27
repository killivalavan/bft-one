import { format, parseISO, subDays, addDays } from "date-fns";
import {
  summarizeB2BSlip,
  formatDispatchNumber,
  type B2BSlipSummary,
} from "./b2bSlipWhatsapp.ts";
import {
  toLocalIsoDate,
  formatCafeName,
  capitalizeWords,
  getB2BSlipRemainingDue,
} from "./bakerUtils.ts";

export type RecentBillsDateMode = "day" | "7d" | "30d" | "custom" | "all";
export type RecentBillsPaymentFilter = "all" | "due" | "partial" | "paid" | "credit";
export type RecentBillsTypeFilter = "all" | "delivery" | "mixed" | "return";
export type RecentBillsSortBy = "newest" | "oldest" | "amount_desc" | "amount_asc";
export type BillPaymentState = "credit" | "paid" | "partial" | "due";

export interface RecentBillsFilters {
  search: string;
  dateMode: RecentBillsDateMode;
  /** Active single-day ISO date (yyyy-MM-dd) used when dateMode === "day". */
  selectedDate: string;
  /** Inclusive custom start date (yyyy-MM-dd) used when dateMode === "custom". */
  customFrom: string;
  /** Inclusive custom end date (yyyy-MM-dd) used when dateMode === "custom". */
  customTo: string;
  /** "" = all stores, "__walkin__" = walk-in/random supply, otherwise clientId or normalized store name. */
  storeKey: string;
  /** "" = all products, otherwise productId or normalized lowercase product name. */
  productKey: string;
  payment: RecentBillsPaymentFilter;
  type: RecentBillsTypeFilter;
  sortBy: RecentBillsSortBy;
}

export interface RecentBillsSummary {
  totalBilled: number;
  unpaidDues: number;
  deliveredQty: number;
  returnedQty: number;
  matchedProductDeliveredQty: number;
  matchedProductReturnedQty: number;
}

export interface RecentBillsFilterResult<T = any> {
  bills: T[];
  summary: RecentBillsSummary;
  activeFilterCount: number;
  dateWindow: {
    dateFrom?: string;
    dateTo?: string;
    label: string;
    shortChipLabel: string;
  };
}

export interface BillStoreOption {
  key: string;
  label: string;
  clientId?: string;
  isWalkin?: boolean;
}

export interface BillProductOption {
  key: string;
  label: string;
  productId?: string;
}

export const WALKIN_FILTER_KEY = "__walkin__";

export function getTodayIso(referenceDate?: Date): string {
  return toLocalIsoDate(referenceDate || new Date());
}

export function createDefaultRecentBillsFilters(todayIso?: string): RecentBillsFilters {
  const day = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : getTodayIso();
  return {
    search: "",
    dateMode: "day",
    selectedDate: day,
    customFrom: day,
    customTo: day,
    storeKey: "",
    productKey: "",
    payment: "all",
    type: "all",
    sortBy: "newest",
  };
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? parseISO(isoDate) : new Date();
  const safeBase = isNaN(base.getTime()) ? new Date() : base;
  const shifted = deltaDays >= 0 ? addDays(safeBase, deltaDays) : subDays(safeBase, Math.abs(deltaDays));
  return format(shifted, "yyyy-MM-dd");
}

/**
 * Formats an ISO date relative to today (e.g., "Today · Dec 27", "Yesterday · Dec 26", "Dec 24").
 */
export function formatRecentBillDayLabel(
  isoDate: string,
  todayIso?: string
): { label: string; shortLabel: string } {
  const resolvedToday = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : getTodayIso();
  const yesterdayIso = shiftIsoDate(resolvedToday, -1);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? parseISO(isoDate) : new Date();
  const safeDate = isNaN(parsed.getTime()) ? new Date() : parsed;
  const currentYear = Number(resolvedToday.slice(0, 4));
  const dateFmt = safeDate.getFullYear() === currentYear ? "MMM dd" : "MMM dd, yyyy";
  const formatted = format(safeDate, dateFmt);

  if (isoDate === resolvedToday) {
    return { label: `Today · ${formatted}`, shortLabel: "Today" };
  }
  if (isoDate === yesterdayIso) {
    return { label: `Yesterday · ${formatted}`, shortLabel: "Yesterday" };
  }
  return { label: formatted, shortLabel: formatted };
}

/**
 * Extracts the bill's business date as local ISO yyyy-MM-dd.
 * Prioritizes explicit slip date (dateIso / invoice_date / date) over createdAt
 * so backdated bills always appear under the day they belong to.
 */
export function getBillIsoDate(slip: any): string {
  if (!slip) return "";
  const candidates = [slip.dateIso, slip.invoice_date, slip.date, slip.createdAt, slip.created_at];
  for (const raw of candidates) {
    if (!raw) continue;
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
      const parsed = new Date(trimmed);
      if (!isNaN(parsed.getTime())) return toLocalIsoDate(parsed);
    } else if (raw instanceof Date && !isNaN(raw.getTime())) {
      return toLocalIsoDate(raw);
    }
  }
  return "";
}

/**
 * Resolves exact creation timestamp (ms) for newest/oldest sorting,
 * falling back to the bill date if no createdAt timestamp exists.
 */
export function getBillSortMs(slip: any): number {
  const ts = slip?.createdAt || slip?.created_at || slip?.updated_at;
  if (ts && typeof ts === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(ts.trim())) {
    const ms = new Date(ts).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  const iso = getBillIsoDate(slip);
  if (iso) {
    const ms = parseISO(iso).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

export function isWalkinBill(slip: any): boolean {
  if (!slip) return false;
  const cid = String(slip.clientId || slip.client_id || "").trim().toLowerCase();
  if (cid === "walkin" || cid === "__walkin_random__") return true;
  const name = String(slip.customerName || slip.client_name || "").trim().toLowerCase();
  return name === "walk-in / random supply" || name === "walk-in customer";
}

export function getBillPaymentState(slip: any, summary?: B2BSlipSummary): BillPaymentState {
  const resolvedSummary = summary || summarizeB2BSlip(slip);
  const rawTotal = Number(
    slip?.totalAmount !== undefined && slip?.totalAmount !== null
      ? slip.totalAmount
      : (slip?.total_amount ?? resolvedSummary.netTotal ?? 0)
  );
  const isRet = Boolean(resolvedSummary.isPureReturn || rawTotal < 0);
  if (isRet) return "credit";

  const status = String(slip?.status || "").toLowerCase();
  if (status === "paid" || rawTotal === 0) return "paid";

  const paid = Math.max(0, Number(slip?.paidAmount ?? slip?.paid_amount ?? 0));
  const remainingDue = getB2BSlipRemainingDue(slip);
  if (remainingDue <= 0) return "paid";
  if (paid > 0) return "partial";
  return "due";
}

export function resolveDateWindow(
  filters: Pick<RecentBillsFilters, "dateMode" | "selectedDate" | "customFrom" | "customTo">,
  todayIso?: string
): { dateFrom?: string; dateTo?: string; label: string; shortChipLabel: string } {
  const resolvedToday = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : getTodayIso();

  if (filters.dateMode === "day") {
    const target =
      filters.selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.selectedDate)
        ? filters.selectedDate
        : resolvedToday;
    const { label, shortLabel } = formatRecentBillDayLabel(target, resolvedToday);
    return { dateFrom: target, dateTo: target, label, shortChipLabel: shortLabel };
  }

  if (filters.dateMode === "7d") {
    const from = shiftIsoDate(resolvedToday, -6);
    return {
      dateFrom: from,
      dateTo: resolvedToday,
      label: "Last 7 Days",
      shortChipLabel: "7D",
    };
  }

  if (filters.dateMode === "30d") {
    const from = shiftIsoDate(resolvedToday, -29);
    return {
      dateFrom: from,
      dateTo: resolvedToday,
      label: "Last 30 Days",
      shortChipLabel: "30D",
    };
  }

  if (filters.dateMode === "custom") {
    const rawFrom = /^\d{4}-\d{2}-\d{2}$/.test(filters.customFrom || "") ? filters.customFrom : "";
    const rawTo = /^\d{4}-\d{2}-\d{2}$/.test(filters.customTo || "") ? filters.customTo : "";
    const dateFrom = rawFrom && rawTo && rawFrom > rawTo ? rawTo : rawFrom || undefined;
    const dateTo = rawFrom && rawTo && rawFrom > rawTo ? rawFrom : rawTo || undefined;

    if (dateFrom && dateTo) {
      const f = format(parseISO(dateFrom), "MMM dd");
      const t = format(parseISO(dateTo), "MMM dd");
      const label = dateFrom === dateTo ? formatRecentBillDayLabel(dateFrom, resolvedToday).label : `${f} – ${t}`;
      return { dateFrom, dateTo, label, shortChipLabel: dateFrom === dateTo ? f : `${f}–${t}` };
    }
    if (dateFrom) {
      const f = format(parseISO(dateFrom), "MMM dd");
      return { dateFrom, label: `From ${f}`, shortChipLabel: `From ${f}` };
    }
    if (dateTo) {
      const t = format(parseISO(dateTo), "MMM dd");
      return { dateTo, label: `Until ${t}`, shortChipLabel: `Until ${t}` };
    }
    return { label: "Custom Range", shortChipLabel: "Custom" };
  }

  return { label: "All Time", shortChipLabel: "All" };
}

function normalizeToken(value?: string | null): string {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function extractBillFilterOptions(
  slips: any[],
  stores: Array<{ id?: string; name?: string }> = [],
  products: Array<{ id?: string; name?: string }> = []
): { stores: BillStoreOption[]; products: BillProductOption[] } {
  const storeMap = new Map<string, BillStoreOption>();
  const storeNameToKey = new Map<string, string>();

  for (const s of stores || []) {
    if (!s?.name || !String(s.name).trim()) continue;
    const normName = normalizeToken(s.name);
    const key = s.id ? `id:${s.id}` : `name:${normName}`;
    if (!storeMap.has(key)) {
      storeMap.set(key, {
        key,
        label: formatCafeName(s.name),
        clientId: s.id,
      });
      storeNameToKey.set(normName, key);
    }
  }

  const productMap = new Map<string, BillProductOption>();
  const productNameToKey = new Map<string, string>();

  for (const p of products || []) {
    if (!p?.name || !String(p.name).trim()) continue;
    const normName = normalizeToken(p.name);
    const key = p.id ? `id:${p.id}` : `name:${normName}`;
    if (!productMap.has(key)) {
      productMap.set(key, {
        key,
        label: capitalizeWords(p.name),
        productId: p.id,
      });
      productNameToKey.set(normName, key);
    }
  }

  let hasWalkin = false;
  for (const slip of slips || []) {
    if (!slip) continue;
    if (isWalkinBill(slip)) {
      hasWalkin = true;
    } else {
      const cName = String(slip.customerName || slip.client_name || "").trim();
      const cid = String(slip.clientId || slip.client_id || "").trim();
      if (cName) {
        const normName = normalizeToken(cName);
        if (!storeNameToKey.has(normName)) {
          const key = cid ? `id:${cid}` : `name:${normName}`;
          if (!storeMap.has(key)) {
            storeMap.set(key, {
              key,
              label: formatCafeName(cName),
              clientId: cid || undefined,
            });
          }
          storeNameToKey.set(normName, key);
        }
      }
    }

    const items = Array.isArray(slip.items) ? slip.items : [];
    for (const it of items) {
      if (!it?.name) continue;
      const normName = normalizeToken(it.name);
      const pid = String(it.productId || "").trim();
      if (!productNameToKey.has(normName)) {
        const key = pid ? `id:${pid}` : `name:${normName}`;
        if (!productMap.has(key)) {
          productMap.set(key, {
            key,
            label: capitalizeWords(String(it.name)),
            productId: pid || undefined,
          });
        }
        productNameToKey.set(normName, key);
      }
    }
  }

  const sortedStores = [...storeMap.values()].sort((a, b) => a.label.localeCompare(b.label));
  if (hasWalkin || sortedStores.length > 0) {
    sortedStores.unshift({
      key: WALKIN_FILTER_KEY,
      label: "Walk-in / Random Supply",
      isWalkin: true,
    });
  }

  const sortedProducts = [...productMap.values()].sort((a, b) => a.label.localeCompare(b.label));
  return { stores: sortedStores, products: sortedProducts };
}

function matchesStoreFilter(slip: any, storeKey: string): boolean {
  if (!storeKey) return true;
  if (storeKey === WALKIN_FILTER_KEY) {
    return isWalkinBill(slip);
  }

  const cid = String(slip?.clientId || slip?.client_id || "").trim();
  const cName = normalizeToken(slip?.customerName || slip?.client_name);

  if (storeKey.startsWith("id:")) {
    const targetId = storeKey.slice(3).trim();
    if (cid && cid === targetId) return true;
    // Allow fallback matching by name when client IDs differ between legacy/cloud records
    return false;
  }
  if (storeKey.startsWith("name:")) {
    const targetName = normalizeToken(storeKey.slice(5));
    return Boolean(targetName && cName === targetName);
  }

  // Raw ID or raw store name (used by API query params)
  const rawNorm = normalizeToken(storeKey);
  if (cid && cid === storeKey) return true;
  return Boolean(rawNorm && cName === rawNorm);
}

function getMatchingProductItems(
  summary: B2BSlipSummary,
  productKey: string
): { matched: boolean; deliveredQty: number; returnedQty: number } {
  if (!productKey) return { matched: true, deliveredQty: 0, returnedQty: 0 };

  let targetId = "";
  let targetName = "";

  if (productKey.startsWith("id:")) {
    targetId = productKey.slice(3).trim();
  } else if (productKey.startsWith("name:")) {
    targetName = normalizeToken(productKey.slice(5));
  } else {
    targetId = productKey.trim();
    targetName = normalizeToken(productKey);
  }

  let matched = false;
  let deliveredQty = 0;
  let returnedQty = 0;

  for (const it of summary.allItems) {
    const itemId = String(it.productId || "").trim();
    const itemName = normalizeToken(it.name);
    const hit =
      (targetId && itemId && itemId === targetId) ||
      (targetName && itemName === targetName) ||
      (targetName && !productKey.startsWith("id:") && itemName.includes(targetName));

    if (!hit) continue;
    matched = true;
    if (it.isReturn) {
      returnedQty += it.qty;
    } else {
      deliveredQty += it.qty;
    }
  }

  return { matched, deliveredQty, returnedQty };
}

export function countActiveSecondaryFilters(filters: RecentBillsFilters): number {
  let count = 0;
  if (filters.productKey) count += 1;
  if (filters.payment !== "all") count += 1;
  if (filters.type !== "all") count += 1;
  if (filters.sortBy !== "newest") count += 1;
  return count;
}

export function countActiveRecentBillsFilters(
  filters: RecentBillsFilters,
  todayIso?: string
): number {
  const resolvedToday = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : getTodayIso();
  let count = countActiveSecondaryFilters(filters);
  if (filters.search.trim()) count += 1;
  if (filters.storeKey) count += 1;
  if (filters.dateMode !== "day" || filters.selectedDate !== resolvedToday) count += 1;
  return count;
}

/**
 * Pure filtering, sorting, and aggregation engine shared by both the server API
 * (`/api/b2b/dispatches?paginated=true`) and client offline fallback.
 */
export function filterAndSortRecentBills<T = any>(
  slips: T[],
  filters: RecentBillsFilters,
  options?: {
    todayIso?: string;
    /** Optional fallback store name when filtering by store key `id:...` across legacy records. */
    storeLabelHint?: string;
    /** Optional fallback product name when filtering by product key `id:...` across legacy records. */
    productLabelHint?: string;
  }
): RecentBillsFilterResult<T> {
  const todayIso = options?.todayIso || getTodayIso();
  const dateWindow = resolveDateWindow(filters, todayIso);
  const query = normalizeToken(filters.search);
  const storeNameHint = normalizeToken(options?.storeLabelHint);
  const productNameHint = normalizeToken(options?.productLabelHint);

  let totalBilled = 0;
  let deliveryDues = 0;
  let returnCredits = 0;
  let deliveredQty = 0;
  let returnedQty = 0;
  let matchedProductDeliveredQty = 0;
  let matchedProductReturnedQty = 0;

  const matched: Array<{ bill: T; sortMs: number; amount: number }> = [];

  for (const bill of slips || []) {
    if (!bill) continue;
    const raw = bill as any;

    // 1. Date window filter (uses business date, not createdAt)
    if (dateWindow.dateFrom || dateWindow.dateTo) {
      const billIso = getBillIsoDate(raw);
      if (dateWindow.dateFrom && (!billIso || billIso < dateWindow.dateFrom)) continue;
      if (dateWindow.dateTo && (!billIso || billIso > dateWindow.dateTo)) continue;
    }

    // 2. Store filter
    if (filters.storeKey) {
      const directMatch = matchesStoreFilter(raw, filters.storeKey);
      const hintMatch =
        !directMatch &&
        Boolean(storeNameHint) &&
        !isWalkinBill(raw) &&
        normalizeToken(raw.customerName || raw.client_name) === storeNameHint;
      if (!directMatch && !hintMatch) continue;
    }

    // Summarize once per surviving candidate
    const summary = summarizeB2BSlip(raw);

    // 3. Bill type filter
    if (filters.type !== "all") {
      if (filters.type === "return" && !summary.isPureReturn) continue;
      if (filters.type === "mixed" && !summary.isMixed) continue;
      if (filters.type === "delivery" && (summary.isPureReturn || summary.isMixed)) continue;
    }

    // 4. Payment state filter
    if (filters.payment !== "all") {
      const pState = getBillPaymentState(raw, summary);
      if (pState !== filters.payment) continue;
    }

    // 5. Product filter
    let prodMatchDelivered = 0;
    let prodMatchReturned = 0;
    if (filters.productKey) {
      let prodRes = getMatchingProductItems(summary, filters.productKey);
      if (!prodRes.matched && productNameHint) {
        prodRes = getMatchingProductItems(summary, `name:${productNameHint}`);
      }
      if (!prodRes.matched) continue;
      prodMatchDelivered = prodRes.deliveredQty;
      prodMatchReturned = prodRes.returnedQty;
    }

    // 6. Text search (bill #, store name, phone, or line-item product name)
    if (query) {
      const invNo = normalizeToken(raw.invoiceNumber || raw.slip_number || raw.invoice_number);
      const displayNo = normalizeToken(formatDispatchNumber(raw.invoiceNumber || raw.slip_number || ""));
      const cName = normalizeToken(raw.customerName || raw.client_name);
      const cPhone = String(raw.customerPhone || raw.client_phone || "").replace(/\D/g, "");
      const qDigits = query.replace(/\D/g, "");
      const matchesBill =
        invNo.includes(query) ||
        displayNo.includes(query) ||
        cName.includes(query) ||
        (qDigits.length >= 3 && cPhone.includes(qDigits)) ||
        summary.allItems.some((it) => normalizeToken(it.name).includes(query));
      if (!matchesBill) continue;
    }

    // Aggregate summary metrics for matching bill
    const rawTotal = Number(
      raw.totalAmount !== undefined && raw.totalAmount !== null
        ? raw.totalAmount
        : (raw.total_amount ?? summary.netTotal ?? 0)
    );
    const safeTotal = Number.isFinite(rawTotal) ? rawTotal : 0;
    totalBilled += safeTotal;

    const signedDue = getB2BSlipRemainingDue(raw);
    if (signedDue > 0) {
      deliveryDues += signedDue;
    } else if (signedDue < 0) {
      returnCredits += Math.abs(signedDue);
    }

    deliveredQty += summary.deliveredQty;
    returnedQty += summary.returnedQty;
    matchedProductDeliveredQty += prodMatchDelivered;
    matchedProductReturnedQty += prodMatchReturned;

    matched.push({
      bill,
      sortMs: getBillSortMs(raw),
      amount: safeTotal,
    });
  }

  // Sort
  matched.sort((a, b) => {
    switch (filters.sortBy) {
      case "oldest":
        return a.sortMs - b.sortMs;
      case "amount_desc":
        return b.amount - a.amount || b.sortMs - a.sortMs;
      case "amount_asc":
        return a.amount - b.amount || b.sortMs - a.sortMs;
      case "newest":
      default:
        return b.sortMs - a.sortMs;
    }
  });

  return {
    bills: matched.map((m) => m.bill),
    summary: {
      totalBilled: Math.round(totalBilled * 100) / 100,
      unpaidDues: Math.round(Math.max(0, deliveryDues - returnCredits) * 100) / 100,
      deliveredQty,
      returnedQty,
      matchedProductDeliveredQty,
      matchedProductReturnedQty,
    },
    activeFilterCount: countActiveRecentBillsFilters(filters, todayIso),
    dateWindow,
  };
}
