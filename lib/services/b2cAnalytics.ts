import type {
  B2CCustomer,
  B2CDelivery,
  B2CPayment,
  B2CProduct,
} from "./b2cEngine.ts";

export type B2CPeriodMode = "today" | "date" | "7d" | "month" | "year" | "custom";

export interface B2CDateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  label: string;
}

export interface B2CItemBreakdownRow {
  productId: string;
  name: string;
  unit: string;
  isReturnable: boolean;
  qtySold: number;
  ordersCount: number;
  avgRate: number;
  unitCost: number;
  revenue: number;
  cost: number;
  grossProfit: number;
  marginPct: number;
}

export interface B2CCustomerBreakdownRow {
  clientId: string;
  clientName: string;
  flatNo: string;
  areaZone: string;
  phone: string;
  deliveriesCount: number;
  unitsBought: number;
  containersDelivered: number;
  containersReturned: number;
  revenue: number;
  cost: number;
  grossProfit: number;
  paidAmount: number;
  unpaidInPeriod: number;
}

export interface B2CAreaBreakdownRow {
  areaZone: string;
  customersCount: number;
  deliveriesCount: number;
  unitsSold: number;
  revenue: number;
  unpaidInPeriod: number;
}

export interface B2CExpenseCategoryRow {
  category: string;
  count: number;
  amount: number;
  sharePct: number;
}

export interface B2CTrendBucket {
  key: string; // YYYY-MM or YYYY-MM-DD
  label: string;
  deliveriesCount: number;
  customersCount: number;
  unitsSold: number;
  containersDelivered: number;
  containersReturned: number;
  revenue: number;
  cost: number;
  expenses: number;
  netProfit: number;
}

export interface B2CPeriodAnalytics {
  range: B2CDateRange;
  // Sales & Collections
  totalSales: number;
  deliveriesCount: number;
  uniqueCustomersServed: number;
  cashSales: number;
  upiSales: number;
  walletUsed: number;
  khataBilledDue: number;
  khataCashCollected: number;
  khataUpiCollected: number;
  totalCashIn: number;
  totalUpiIn: number;
  totalMoneyReceived: number;
  totalPendingInMarket: number;
  // Containers & Units
  totalUnitsSold: number;
  totalContainersDelivered: number;
  totalContainersReturned: number;
  netContainersOutInPeriod: number;
  // Profit Waterfall
  totalMakingCost: number;
  unconfiguredCostItemsCount: number;
  grossProfit: number;
  grossMarginPct: number;
  totalExpenses: number;
  totalWastageLoss: number;
  netProfit: number;
  netMarginPct: number;
  netCashFlowInHand: number;
  // Filtered Records & Breakdowns
  filteredDeliveries: B2CDelivery[];
  filteredPayments: B2CPayment[];
  filteredExpenses: any[];
  itemBreakdown: B2CItemBreakdownRow[];
  customerBreakdown: B2CCustomerBreakdownRow[];
  areaBreakdown: B2CAreaBreakdownRow[];
  expenseByCategory: B2CExpenseCategoryRow[];
  trendBuckets: B2CTrendBucket[];
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Formats a Date in the device's local timezone as YYYY-MM-DD (never shifting late-evening sales to UTC).
 */
export function toLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Adds or subtracts calendar days from a YYYY-MM-DD string cleanly.
 */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return toLocalDateIso();
  const dt = new Date(y, m - 1, d + deltaDays);
  return toLocalDateIso(dt);
}

/**
 * Formats YYYY-MM-DD into a compact Indian/human label (e.g. "25 Nov 2026").
 */
export function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return `${String(d).padStart(2, "0")} ${MONTH_SHORT[m - 1] || ""} ${y}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  return `${MONTH_FULL[m - 1] || monthKey} ${y}`;
}

export function resolveB2CDateRange(params: {
  mode: B2CPeriodMode;
  selectedDate?: string;
  selectedMonth?: string; // YYYY-MM
  selectedYear?: string; // YYYY
  customStart?: string;
  customEnd?: string;
  referenceDate?: Date;
}): B2CDateRange {
  const todayIso = toLocalDateIso(params.referenceDate || new Date());

  switch (params.mode) {
    case "today":
      return {
        startDate: todayIso,
        endDate: todayIso,
        label: `Today (${formatDisplayDate(todayIso)})`,
      };

    case "date": {
      const target = (params.selectedDate || todayIso).slice(0, 10);
      return {
        startDate: target,
        endDate: target,
        label: formatDisplayDate(target),
      };
    }

    case "7d": {
      const start = shiftIsoDate(todayIso, -6);
      return {
        startDate: start,
        endDate: todayIso,
        label: `Last 7 Days (${formatDisplayDate(start)} – ${formatDisplayDate(todayIso)})`,
      };
    }

    case "month": {
      const ym = (params.selectedMonth || todayIso.slice(0, 7)).slice(0, 7);
      const [y, m] = ym.split("-").map(Number);
      const safeY = y || Number(todayIso.slice(0, 4));
      const safeM = m || Number(todayIso.slice(5, 7));
      const lastDay = new Date(safeY, safeM, 0).getDate();
      const startDate = `${safeY}-${String(safeM).padStart(2, "0")}-01`;
      const endDate = `${safeY}-${String(safeM).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
      return {
        startDate,
        endDate,
        label: formatMonthLabel(`${safeY}-${String(safeM).padStart(2, "0")}`),
      };
    }

    case "year": {
      const yr = (params.selectedYear || todayIso.slice(0, 4)).slice(0, 4);
      const safeY = /^\d{4}$/.test(yr) ? yr : todayIso.slice(0, 4);
      return {
        startDate: `${safeY}-01-01`,
        endDate: `${safeY}-12-31`,
        label: `Year ${safeY}`,
      };
    }

    case "custom": {
      const rawStart = (params.customStart || todayIso).slice(0, 10);
      const rawEnd = (params.customEnd || rawStart).slice(0, 10);
      const [startDate, endDate] = rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart];
      return {
        startDate,
        endDate,
        label:
          startDate === endDate
            ? formatDisplayDate(startDate)
            : `${formatDisplayDate(startDate)} – ${formatDisplayDate(endDate)}`,
      };
    }
  }
}

export function isDateInB2CRange(
  dateStr: string | undefined,
  startDate: string,
  endDate: string
): boolean {
  const d = String(dateStr || "").slice(0, 10);
  if (!d) return false;
  return d >= startDate && d <= endDate;
}

export function computeB2CPeriodAnalytics(params: {
  deliveries: B2CDelivery[];
  payments: B2CPayment[];
  expenses: any[];
  products: B2CProduct[];
  customers: B2CCustomer[];
  range: B2CDateRange;
  mode: B2CPeriodMode;
  costOverridesByProductId?: Record<string, number>;
  wasteLogs?: Array<{ date?: string; cost_loss?: number }>;
}): B2CPeriodAnalytics {
  const {
    deliveries,
    payments,
    expenses,
    products,
    customers,
    range,
    mode,
    costOverridesByProductId,
    wasteLogs,
  } = params;

  // Build fast product lookup by id and lowercased name
  const productById = new Map<string, B2CProduct>();
  const productByName = new Map<string, B2CProduct>();
  for (const p of products) {
    if (p.id) productById.set(p.id, p);
    if (p.name) productByName.set(p.name.trim().toLowerCase(), p);
  }

  const customerById = new Map<string, B2CCustomer>();
  for (const c of customers) {
    if (c.id) customerById.set(c.id, c);
  }

  // Overall outstanding khata in market across all dates
  let totalPendingInMarket = 0;
  for (const d of deliveries) {
    if (d.status !== "paid" && d.balance_due > 0 && d.client_id && d.client_id !== "walk-in") {
      totalPendingInMarket += Number(d.balance_due) || 0;
    }
  }

  const filteredDeliveries = deliveries
    .filter((d) => isDateInB2CRange(d.date, range.startDate, range.endDate))
    .sort((a, b) => {
      const dateCmp = String(b.date).localeCompare(String(a.date));
      if (dateCmp !== 0) return dateCmp;
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });

  const filteredPayments = payments
    .filter((p) => isDateInB2CRange(p.date, range.startDate, range.endDate))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const filteredExpenses = expenses
    .filter((e) => isDateInB2CRange(e?.date, range.startDate, range.endDate))
    .sort((a, b) => String(b?.date || "").localeCompare(String(a?.date || "")));

  let totalSales = 0;
  let cashSales = 0;
  let upiSales = 0;
  let walletUsed = 0;
  let khataBilledDue = 0;
  let totalUnitsSold = 0;
  let totalContainersDelivered = 0;
  let totalContainersReturned = 0;
  let totalMakingCost = 0;

  const unconfiguredCostSet = new Set<string>();
  const servedCustomerKeys = new Set<string>();

  const itemMap = new Map<string, B2CItemBreakdownRow & { _orderIds: Set<string> }>();
  const custMap = new Map<string, B2CCustomerBreakdownRow>();
  const areaMap = new Map<string, B2CAreaBreakdownRow & { _customers: Set<string> }>();

  // Trend buckets
  const dailyMap = new Map<
    string,
    B2CTrendBucket & { _customers: Set<string> }
  >();

  for (const d of filteredDeliveries) {
    const dSales = Number(d.total_amount) || 0;
    const dPaid = Number(d.paid_amount) || 0;
    const dDue = Math.max(0, Number(d.balance_due) || 0);
    const dMode = d.b2c_meta?.payment_mode || (d.status === "paid" ? "cash" : "khata");
    const dWallet = Number(d.b2c_meta?.paid_via_wallet) || 0;
    const dDeliv = Number(d.b2c_meta?.containers_delivered) || 0;
    const dRet = Number(d.b2c_meta?.containers_returned) || 0;

    totalSales += dSales;
    walletUsed += dWallet;
    khataBilledDue += dDue;
    totalContainersDelivered += dDeliv;
    totalContainersReturned += dRet;

    if (dMode === "cash") cashSales += dPaid;
    else if (dMode === "upi") upiSales += dPaid;

    const custId = d.client_id || "walk-in";
    const regCust = custId !== "walk-in" ? customerById.get(custId) : undefined;
    const custKey = custId === "walk-in" ? `walk-in:${d.client_name || "Walk-in"}` : custId;
    servedCustomerKeys.add(custKey);

    let deliveryCost = 0;
    let deliveryUnits = 0;

    const lineItems =
      Array.isArray(d.items) && d.items.length > 0
        ? d.items
        : [{ name: "Daily Supply", qty: 1, rate: dSales, amount: dSales, is_returnable: false }];

    for (const it of lineItems) {
      const qty = Math.max(0, Number(it.qty) || 0);
      const amount = Number(it.amount ?? qty * (Number(it.rate) || 0)) || 0;
      const itemName = String(it.name || "Item").trim();
      const matchedProd =
        (it.product_id ? productById.get(it.product_id) : undefined) ||
        productByName.get(itemName.toLowerCase());

      const hasCostOverride = Boolean(
        matchedProd &&
          costOverridesByProductId &&
          Object.prototype.hasOwnProperty.call(costOverridesByProductId, matchedProd.id)
      );
      const unitCost = hasCostOverride
        ? Math.max(0, Number(costOverridesByProductId![matchedProd!.id]) || 0)
        : matchedProd
          ? Math.max(0, Number(matchedProd.making_cost) || 0)
          : 0;
      if (unitCost === 0 && qty > 0) {
        unconfiguredCostSet.add(itemName.toLowerCase());
      }
      const lineCost = qty * unitCost;
      deliveryCost += lineCost;
      deliveryUnits += qty;
      totalMakingCost += lineCost;
      totalUnitsSold += qty;

      const itemKey = matchedProd?.id || itemName.toLowerCase();
      const existingItem = itemMap.get(itemKey);
      if (existingItem) {
        existingItem.qtySold += qty;
        existingItem.revenue += amount;
        existingItem.cost += lineCost;
        existingItem.grossProfit += amount - lineCost;
        existingItem._orderIds.add(d.id);
        existingItem.ordersCount = existingItem._orderIds.size;
      } else {
        itemMap.set(itemKey, {
          productId: matchedProd?.id || itemKey,
          name: matchedProd?.name || itemName,
          unit: matchedProd?.unit || (it.is_returnable ? "Can" : "Unit"),
          isReturnable: Boolean(
            it.is_returnable || matchedProd?.b2c_meta?.is_returnable_container
          ),
          qtySold: qty,
          ordersCount: 1,
          avgRate: qty > 0 ? amount / qty : Number(it.rate) || 0,
          unitCost,
          revenue: amount,
          cost: lineCost,
          grossProfit: amount - lineCost,
          marginPct: 0,
          _orderIds: new Set([d.id]),
        });
      }
    }

    // Customer breakdown
    const flatNo = d.b2c_meta?.flat_no || regCust?.b2c_meta?.flat_no || "";
    const areaZone =
      d.b2c_meta?.area_zone || regCust?.b2c_meta?.area_zone || "Walk-in / General";
    const existingCust = custMap.get(custKey);
    if (existingCust) {
      existingCust.deliveriesCount += 1;
      existingCust.unitsBought += deliveryUnits;
      existingCust.containersDelivered += dDeliv;
      existingCust.containersReturned += dRet;
      existingCust.revenue += dSales;
      existingCust.cost += deliveryCost;
      existingCust.grossProfit += dSales - deliveryCost;
      existingCust.paidAmount += dPaid;
      existingCust.unpaidInPeriod += dDue;
    } else {
      custMap.set(custKey, {
        clientId: custId,
        clientName: regCust?.name || d.client_name || "Walk-in Customer",
        flatNo,
        areaZone,
        phone: d.client_phone || regCust?.phone || "",
        deliveriesCount: 1,
        unitsBought: deliveryUnits,
        containersDelivered: dDeliv,
        containersReturned: dRet,
        revenue: dSales,
        cost: deliveryCost,
        grossProfit: dSales - deliveryCost,
        paidAmount: dPaid,
        unpaidInPeriod: dDue,
      });
    }

    // Area breakdown
    const existingArea = areaMap.get(areaZone);
    if (existingArea) {
      existingArea._customers.add(custKey);
      existingArea.customersCount = existingArea._customers.size;
      existingArea.deliveriesCount += 1;
      existingArea.unitsSold += deliveryUnits;
      existingArea.revenue += dSales;
      existingArea.unpaidInPeriod += dDue;
    } else {
      areaMap.set(areaZone, {
        areaZone,
        customersCount: 1,
        deliveriesCount: 1,
        unitsSold: deliveryUnits,
        revenue: dSales,
        unpaidInPeriod: dDue,
        _customers: new Set([custKey]),
      });
    }

    // Daily/Monthly Trend Bucket
    const bucketKey = mode === "year" ? String(d.date).slice(0, 7) : String(d.date).slice(0, 10);
    const existingBucket = dailyMap.get(bucketKey);
    if (existingBucket) {
      existingBucket.deliveriesCount += 1;
      existingBucket._customers.add(custKey);
      existingBucket.customersCount = existingBucket._customers.size;
      existingBucket.unitsSold += deliveryUnits;
      existingBucket.containersDelivered += dDeliv;
      existingBucket.containersReturned += dRet;
      existingBucket.revenue += dSales;
      existingBucket.cost += deliveryCost;
      existingBucket.netProfit += dSales - deliveryCost;
    } else {
      dailyMap.set(bucketKey, {
        key: bucketKey,
        label: mode === "year" ? MONTH_SHORT[Number(bucketKey.slice(5, 7)) - 1] || bucketKey : formatDisplayDate(bucketKey),
        deliveriesCount: 1,
        customersCount: 1,
        unitsSold: deliveryUnits,
        containersDelivered: dDeliv,
        containersReturned: dRet,
        revenue: dSales,
        cost: deliveryCost,
        expenses: 0,
        netProfit: dSales - deliveryCost,
        _customers: new Set([custKey]),
      });
    }
  }

  // Khata & Wallet collections
  let khataCashCollected = 0;
  let khataUpiCollected = 0;
  for (const p of filteredPayments) {
    const amt = Number(p.amount) || 0;
    const method = String(p.payment_method || "").toLowerCase();
    if (method.includes("cash")) khataCashCollected += amt;
    else khataUpiCollected += amt;
  }

  // Expenses & Category Breakdown
  let totalExpenses = 0;
  const expCatMap = new Map<string, { count: number; amount: number }>();
  for (const e of filteredExpenses) {
    const amt = Math.max(0, Number(e?.amount) || 0);
    const cat = String(e?.category || "Other").trim() || "Other";
    totalExpenses += amt;

    const prevCat = expCatMap.get(cat);
    if (prevCat) {
      prevCat.count += 1;
      prevCat.amount += amt;
    } else {
      expCatMap.set(cat, { count: 1, amount: amt });
    }

    const expBucketKey =
      mode === "year" ? String(e?.date || "").slice(0, 7) : String(e?.date || "").slice(0, 10);
    if (expBucketKey) {
      const existingBucket = dailyMap.get(expBucketKey);
      if (existingBucket) {
        existingBucket.expenses += amt;
        existingBucket.netProfit -= amt;
      } else {
        dailyMap.set(expBucketKey, {
          key: expBucketKey,
          label:
            mode === "year"
              ? MONTH_SHORT[Number(expBucketKey.slice(5, 7)) - 1] || expBucketKey
              : formatDisplayDate(expBucketKey),
          deliveriesCount: 0,
          customersCount: 0,
          unitsSold: 0,
          containersDelivered: 0,
          containersReturned: 0,
          revenue: 0,
          cost: 0,
          expenses: amt,
          netProfit: -amt,
          _customers: new Set<string>(),
        });
      }
    }
  }

  let totalWastageLoss = 0;
  for (const w of wasteLogs || []) {
    if (isDateInB2CRange(w?.date, range.startDate, range.endDate)) {
      totalWastageLoss += Math.max(0, Number(w?.cost_loss) || 0);
    }
  }

  const totalCashIn = cashSales + khataCashCollected;
  const totalUpiIn = upiSales + khataUpiCollected;
  const totalMoneyReceived = totalCashIn + totalUpiIn;

  const grossProfit = totalSales - totalMakingCost;
  const grossMarginPct = totalSales > 0 ? Math.round((grossProfit / totalSales) * 100) : 0;
  const netProfit = grossProfit - totalExpenses - totalWastageLoss;
  const netMarginPct = totalSales > 0 ? Math.round((netProfit / totalSales) * 100) : 0;
  const netCashFlowInHand = totalMoneyReceived - totalExpenses;

  const itemBreakdown: B2CItemBreakdownRow[] = Array.from(itemMap.values())
    .map(({ _orderIds, ...rest }) => ({
      ...rest,
      avgRate: rest.qtySold > 0 ? Math.round((rest.revenue / rest.qtySold) * 100) / 100 : rest.avgRate,
      marginPct: rest.revenue > 0 ? Math.round((rest.grossProfit / rest.revenue) * 100) : 0,
    }))
    .sort((a, b) => b.grossProfit - a.grossProfit || b.revenue - a.revenue);

  const customerBreakdown: B2CCustomerBreakdownRow[] = Array.from(custMap.values()).sort(
    (a, b) => b.revenue - a.revenue || b.unitsBought - a.unitsBought
  );

  const areaBreakdown: B2CAreaBreakdownRow[] = Array.from(areaMap.values())
    .map(({ _customers, ...rest }) => rest)
    .sort((a, b) => b.revenue - a.revenue);

  const expenseByCategory: B2CExpenseCategoryRow[] = Array.from(expCatMap.entries())
    .map(([category, info]) => ({
      category,
      count: info.count,
      amount: info.amount,
      sharePct: totalExpenses > 0 ? Math.round((info.amount / totalExpenses) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  let trendBuckets: B2CTrendBucket[];
  if (mode === "year") {
    const yr = range.startDate.slice(0, 4);
    trendBuckets = Array.from({ length: 12 }, (_, idx) => {
      const mKey = `${yr}-${String(idx + 1).padStart(2, "0")}`;
      const found = dailyMap.get(mKey);
      if (found) {
        const { _customers, ...clean } = found;
        return clean;
      }
      return {
        key: mKey,
        label: MONTH_SHORT[idx],
        deliveriesCount: 0,
        customersCount: 0,
        unitsSold: 0,
        containersDelivered: 0,
        containersReturned: 0,
        revenue: 0,
        cost: 0,
        expenses: 0,
        netProfit: 0,
      };
    });
  } else {
    trendBuckets = Array.from(dailyMap.values())
      .map(({ _customers, ...clean }) => clean)
      .sort((a, b) => b.key.localeCompare(a.key));
  }

  return {
    range,
    totalSales,
    deliveriesCount: filteredDeliveries.length,
    uniqueCustomersServed: servedCustomerKeys.size,
    cashSales,
    upiSales,
    walletUsed,
    khataBilledDue,
    khataCashCollected,
    khataUpiCollected,
    totalCashIn,
    totalUpiIn,
    totalMoneyReceived,
    totalPendingInMarket,
    totalUnitsSold,
    totalContainersDelivered,
    totalContainersReturned,
    netContainersOutInPeriod: totalContainersDelivered - totalContainersReturned,
    totalMakingCost,
    unconfiguredCostItemsCount: unconfiguredCostSet.size,
    grossProfit,
    grossMarginPct,
    totalExpenses,
    totalWastageLoss,
    netProfit,
    netMarginPct,
    netCashFlowInHand,
    filteredDeliveries,
    filteredPayments,
    filteredExpenses,
    itemBreakdown,
    customerBreakdown,
    areaBreakdown,
    expenseByCategory,
    trendBuckets,
  };
}

import { sanitizeCsvCell } from "../utils/csv.ts";

function escapeCsvCell(value: unknown): string {
  return sanitizeCsvCell(value);
}

export function buildB2CReportCsv(params: {
  businessName: string;
  currencySymbol: string;
  analytics: B2CPeriodAnalytics;
}): string {
  const { businessName, currencySymbol, analytics } = params;
  const rows: string[] = [];

  rows.push(
    [
      "Business",
      businessName,
      "Period",
      analytics.range.label,
      "Start",
      analytics.range.startDate,
      "End",
      analytics.range.endDate,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  rows.push("");
  rows.push(["Metric", `Amount (${currencySymbol})`].map(escapeCsvCell).join(","));
  rows.push(["Total Sales", analytics.totalSales].map(escapeCsvCell).join(","));
  rows.push(["Total Units / Cans Sold", analytics.totalUnitsSold].map(escapeCsvCell).join(","));
  rows.push(["Item Making Cost", analytics.totalMakingCost].map(escapeCsvCell).join(","));
  rows.push(["Gross Profit", analytics.grossProfit].map(escapeCsvCell).join(","));
  rows.push(["Operating Expenses", analytics.totalExpenses].map(escapeCsvCell).join(","));
  rows.push(["Net Take-Home Profit", analytics.netProfit].map(escapeCsvCell).join(","));
  rows.push(["Cash + UPI Received", analytics.totalMoneyReceived].map(escapeCsvCell).join(","));
  rows.push(["Pending Billed in Period", analytics.khataBilledDue].map(escapeCsvCell).join(","));

  rows.push("");
  rows.push(
    [
      "Date",
      "Slip #",
      "Customer",
      "Flat / Door",
      "Area Zone",
      "Items",
      "Qty / Cans",
      "Delivered Cans",
      "Returned Cans",
      "Total",
      "Paid",
      "Balance Due",
      "Payment Mode",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  for (const d of analytics.filteredDeliveries) {
    const itemsSummary = (d.items || []).map((it) => `${it.name} x${it.qty}`).join(" | ");
    const qtyTotal = (d.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
    rows.push(
      [
        d.date,
        d.slip_number,
        d.client_name,
        d.b2c_meta?.flat_no || "",
        d.b2c_meta?.area_zone || "",
        itemsSummary,
        qtyTotal,
        d.b2c_meta?.containers_delivered || 0,
        d.b2c_meta?.containers_returned || 0,
        d.total_amount,
        d.paid_amount,
        d.balance_due,
        (d.b2c_meta?.payment_mode || d.status || "").toUpperCase(),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  return "\uFEFF" + rows.join("\r\n");
}

export function buildB2CWhatsappSummaryText(params: {
  businessName: string;
  currencySymbol: string;
  analytics: B2CPeriodAnalytics;
}): string {
  const { businessName, currencySymbol: sym, analytics } = params;
  const topItems = analytics.itemBreakdown
    .slice(0, 4)
    .map((it) => `• ${it.name}: ${it.qtySold} ${it.unit} (${sym}${Math.round(it.revenue)})`)
    .join("\n");

  return [
    `*${businessName} — Sales & Profit Summary*`,
    `📅 Period: ${analytics.range.label}`,
    `━━━━━━━━━━━━━━━━━━`,
    `📦 *Total Sales:* ${sym}${Math.round(analytics.totalSales).toLocaleString("en-IN")} (${analytics.deliveriesCount} drops)`,
    `🧴 *Units / Cans Sold:* ${analytics.totalUnitsSold} (Empty Returned: ${analytics.totalContainersReturned})`,
    `💵 *Cash + UPI Received:* ${sym}${Math.round(analytics.totalMoneyReceived).toLocaleString("en-IN")}`,
    `🏭 *Item Making Cost:* ${sym}${Math.round(analytics.totalMakingCost).toLocaleString("en-IN")}`,
    `🧾 *Operating Expenses:* ${sym}${Math.round(analytics.totalExpenses).toLocaleString("en-IN")}`,
    `📈 *Net Profit:* ${sym}${Math.round(analytics.netProfit).toLocaleString("en-IN")} (${analytics.netMarginPct}%)`,
    topItems ? `\n*Top Items:*\n${topItems}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
