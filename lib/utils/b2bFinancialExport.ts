import { format } from "date-fns";
import { sanitizeCsvCell } from "@/lib/utils/csv";
import {
  capitalizeWords,
  formatCafeName,
  getB2BSlipRemainingDue,
} from "@/lib/utils/bakerUtils";
import {
  summarizeB2BSlip,
  formatDispatchNumber,
} from "@/lib/utils/b2bSlipWhatsapp";

export interface ProductCostInfo {
  selling_price: number;
  making_cost: number;
  unit_profit: number;
  has_verified_cost?: boolean;
}

export interface B2BFinancialExportInput {
  businessName: string;
  periodLabel: string;
  periodMode: "month" | "year" | "all";
  selectedMonth: string;
  selectedYear: string;
  filteredInvoices: any[];
  expenses: any[];
  payments: any[];
  stores: any[];
  wasteLogs: any[];
  isInventoryOn: boolean;
  productCostMap: Record<string, ProductCostInfo>;
}

function num(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function r2(val: number): number {
  return Math.round(val * 100) / 100;
}

function parseAnyDate(rec: any): Date | null {
  const raw = rec?.date || rec?.dateIso || rec?.createdAt || rec?.created_at;
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

function matchesPeriod(
  rec: any,
  periodMode: "month" | "year" | "all",
  selectedMonth: string,
  selectedYear: string
): boolean {
  if (periodMode === "all") return true;
  const rawDate = String(rec?.dateIso || rec?.date || "");
  if (periodMode === "month" && rawDate.startsWith(selectedMonth)) return true;
  if (periodMode === "year" && rawDate.startsWith(selectedYear)) return true;
  const d = parseAnyDate(rec);
  if (!d) return false;
  if (periodMode === "month") return format(d, "yyyy-MM") === selectedMonth;
  if (periodMode === "year") return format(d, "yyyy") === selectedYear;
  return true;
}

function row(cells: Array<string | number>): string {
  return (
    cells
      .map((cell) => {
        if (typeof cell === "number") {
          return Number.isFinite(cell) ? String(cell) : "0";
        }
        return sanitizeCsvCell(cell);
      })
      .join(",") + "\n"
  );
}

/**
 * Generates an in-depth, multi-section Excel-compatible CSV financial & operations report
 * covering Executive P&L, Partner Store Performance, Product Profitability, Daily Trend,
 * Operating Expenses, Payment Collections, Complete Dispatch Ledger, Item-Level Lines,
 * and Wastage Logs.
 */
export function buildB2BFinancialReportCsv(input: B2BFinancialExportInput): {
  csvContent: string;
  stats: {
    dispatches: number;
    lineItems: number;
    stores: number;
    products: number;
    expenses: number;
    payments: number;
  };
} {
  const {
    businessName,
    periodLabel,
    periodMode,
    selectedMonth,
    selectedYear,
    filteredInvoices,
    expenses,
    payments,
    stores,
    wasteLogs,
    isInventoryOn,
    productCostMap,
  } = input;

  // Store phone lookup
  const storePhoneMap = new Map<string, string>();
  (stores || []).forEach((s) => {
    const key = formatCafeName(s?.name || "").toLowerCase();
    if (key && s?.phone) storePhoneMap.set(key, String(s.phone));
  });

  // Period-filtered expenses, payments, and waste logs
  const periodExpenses = (expenses || []).filter((e) =>
    matchesPeriod(e, periodMode, selectedMonth, selectedYear)
  );
  const periodPayments = (payments || []).filter((p) =>
    matchesPeriod(p, periodMode, selectedMonth, selectedYear)
  );
  const periodWasteLogs = isInventoryOn
    ? (wasteLogs || []).filter((w) =>
        matchesPeriod(w, periodMode, selectedMonth, selectedYear)
      )
    : [];

  // Aggregators
  const storeAgg = new Map<
    string,
    {
      name: string;
      phone: string;
      slipsCount: number;
      deliveredQty: number;
      returnedQty: number;
      grossDelivered: number;
      returnDeduction: number;
      netBilled: number;
      cost: number;
      profit: number;
      unpaidDues: number;
      lastDate: string;
      productQty: Record<string, number>;
    }
  >();

  const productAgg = new Map<
    string,
    {
      name: string;
      slipsCount: number;
      deliveredQty: number;
      returnedQty: number;
      sellingPrice: number;
      makingCost: number;
      revenue: number;
      cost: number;
      profit: number;
      costStatus: string;
      storeQty: Record<string, number>;
    }
  >();

  const dailyAgg = new Map<
    string,
    {
      dateKey: string;
      slipsCount: number;
      deliveredQty: number;
      returnedQty: number;
      netBilled: number;
      cost: number;
      profit: number;
      unpaidDues: number;
    }
  >();

  const dispatchRows: Array<Array<string | number>> = [];
  const lineItemRows: Array<Array<string | number>> = [];

  let totalDeliverySlips = 0;
  let totalMixedSlips = 0;
  let totalReturnSlips = 0;
  let totalDeliveredUnits = 0;
  let totalReturnedUnits = 0;
  let totalGrossDelivered = 0;
  let totalReturnDeduction = 0;
  let totalNetBilled = 0;
  let totalProductionCost = 0;
  let totalUnpaidDues = 0;

  // Sort dispatches chronologically descending for clean ledger reading
  const sortedInvoices = [...filteredInvoices].sort((a, b) => {
    const da = parseAnyDate(a)?.getTime() ?? 0;
    const db = parseAnyDate(b)?.getTime() ?? 0;
    return db - da;
  });

  sortedInvoices.forEach((inv) => {
    const dObj = parseAnyDate(inv);
    const dateKey = dObj ? format(dObj, "yyyy-MM-dd") : String(inv?.date || "");
    const displayDate = dObj ? format(dObj, "dd-MMM-yyyy") : String(inv?.date || "");
    const dispatchNo = formatDispatchNumber(
      inv?.invoiceNumber || inv?.slip_number || inv?.id || ""
    );
    const cafeName = formatCafeName(inv?.customerName || inv?.client_name || "Store");
    const cafeKey = cafeName.toLowerCase();
    const phone =
      String(inv?.customerPhone || inv?.client_phone || "") ||
      storePhoneMap.get(cafeKey) ||
      "";

    const slipSummary = summarizeB2BSlip(inv);
    const slipType = slipSummary.isMixed
      ? "Mixed (Delivery + Return)"
      : slipSummary.isPureReturn
      ? "Return Credit"
      : "Delivery";

    if (slipSummary.isMixed) totalMixedSlips += 1;
    else if (slipSummary.isPureReturn) totalReturnSlips += 1;
    else totalDeliverySlips += 1;

    const slipNetTotal = num(
      inv?.totalAmount !== undefined ? inv.totalAmount : inv?.total_amount
    );
    const slipRemainingDue = Math.max(0, r2(getB2BSlipRemainingDue(inv)));
    const slipPaidAmount =
      inv?.status === "paid"
        ? Math.max(0, r2(slipNetTotal))
        : Math.max(0, r2(Math.max(0, slipNetTotal) - slipRemainingDue));

    let slipCost = 0;
    const itemSummaries: string[] = [];

    slipSummary.allItems.forEach((it) => {
      const pName = capitalizeWords(it.name || "Product Item");
      const cleanKey = (it.name || "").trim().toLowerCase();
      const qty = num(it.qty);
      const rate = num(it.rate);
      const lineAmount = Number.isFinite(it.amount)
        ? it.amount
        : it.isReturn
        ? -(qty * rate)
        : qty * rate;

      const pInfo = productCostMap[cleanKey];
      const isUnverified =
        it.has_verified_cost === false ||
        (pInfo && pInfo.has_verified_cost === false);
      const unitCost = isUnverified
        ? num(it.making_cost ?? pInfo?.making_cost ?? 0)
        : pInfo
        ? pInfo.making_cost
        : Math.round(rate * 0.42);
      const costStatus = isUnverified
        ? "Unverified / ₹0"
        : pInfo?.has_verified_cost
        ? "Verified"
        : "Estimated (42%)";

      const lineCost = it.isReturn ? 0 : r2(qty * unitCost);
      const lineProfit = r2(lineAmount - lineCost);
      const lineMargin =
        Math.abs(lineAmount) > 0
          ? Math.round((lineProfit / Math.abs(lineAmount)) * 100)
          : 0;

      slipCost += lineCost;
      itemSummaries.push(`${it.isReturn ? "RET " : ""}${pName} x${qty}`);

      // Line-item detail row
      lineItemRows.push([
        displayDate,
        dispatchNo,
        cafeName,
        pName,
        it.isReturn ? "Return" : "Delivered",
        qty,
        it.unit || "pcs",
        r2(rate),
        r2(unitCost),
        r2(lineAmount),
        lineCost,
        lineProfit,
        `${lineMargin}%`,
      ]);

      // Product aggregator
      const pEntry = productAgg.get(cleanKey) || {
        name: pName,
        slipsCount: 0,
        deliveredQty: 0,
        returnedQty: 0,
        sellingPrice: rate || pInfo?.selling_price || 0,
        makingCost: unitCost,
        revenue: 0,
        cost: 0,
        profit: 0,
        costStatus,
        storeQty: {},
      };
      if (it.isReturn) {
        pEntry.returnedQty += qty;
      } else {
        pEntry.deliveredQty += qty;
        pEntry.slipsCount += 1;
        pEntry.storeQty[cafeName] = (pEntry.storeQty[cafeName] || 0) + qty;
      }
      pEntry.revenue += lineAmount;
      pEntry.cost += lineCost;
      pEntry.profit += lineProfit;
      productAgg.set(cleanKey, pEntry);
    });

    slipCost = r2(slipCost);
    const slipProfit = r2(slipNetTotal - slipCost);
    const slipMargin =
      slipNetTotal > 0 ? Math.round((slipProfit / slipNetTotal) * 100) : 0;

    totalDeliveredUnits += slipSummary.deliveredQty;
    totalReturnedUnits += slipSummary.returnedQty;
    totalGrossDelivered += slipSummary.grossDelivered;
    totalReturnDeduction += slipSummary.returnDeduction;
    totalNetBilled += slipNetTotal;
    totalProductionCost += slipCost;
    totalUnpaidDues += slipRemainingDue;

    const statusLabel =
      inv?.status === "paid"
        ? "Paid"
        : slipPaidAmount > 0 && slipRemainingDue > 0
        ? "Partial"
        : "Pending";

    dispatchRows.push([
      dispatchNo,
      displayDate,
      cafeName,
      phone || "-",
      slipType,
      slipSummary.deliveredQty,
      slipSummary.returnedQty,
      itemSummaries.join(" | ") || "-",
      r2(slipSummary.grossDelivered),
      r2(slipSummary.returnDeduction),
      r2(slipNetTotal),
      slipCost,
      slipProfit,
      `${slipMargin}%`,
      slipPaidAmount,
      slipRemainingDue,
      statusLabel,
      String(inv?.paymentMode || inv?.payment_mode || (inv?.status === "paid" ? "Settled" : "Credit")),
    ]);

    // Store aggregator
    const sEntry = storeAgg.get(cafeName) || {
      name: cafeName,
      phone,
      slipsCount: 0,
      deliveredQty: 0,
      returnedQty: 0,
      grossDelivered: 0,
      returnDeduction: 0,
      netBilled: 0,
      cost: 0,
      profit: 0,
      unpaidDues: 0,
      lastDate: displayDate,
      productQty: {},
    };
    sEntry.slipsCount += 1;
    sEntry.deliveredQty += slipSummary.deliveredQty;
    sEntry.returnedQty += slipSummary.returnedQty;
    sEntry.grossDelivered += slipSummary.grossDelivered;
    sEntry.returnDeduction += slipSummary.returnDeduction;
    sEntry.netBilled += slipNetTotal;
    sEntry.cost += slipCost;
    sEntry.profit += slipProfit;
    sEntry.unpaidDues += slipRemainingDue;
    if (!sEntry.phone && phone) sEntry.phone = phone;
    slipSummary.deliveredItems.forEach((it) => {
      const pName = capitalizeWords(it.name || "Item");
      sEntry.productQty[pName] = (sEntry.productQty[pName] || 0) + num(it.qty);
    });
    storeAgg.set(cafeName, sEntry);

    // Daily trend aggregator
    const dEntry = dailyAgg.get(dateKey) || {
      dateKey,
      slipsCount: 0,
      deliveredQty: 0,
      returnedQty: 0,
      netBilled: 0,
      cost: 0,
      profit: 0,
      unpaidDues: 0,
    };
    dEntry.slipsCount += 1;
    dEntry.deliveredQty += slipSummary.deliveredQty;
    dEntry.returnedQty += slipSummary.returnedQty;
    dEntry.netBilled += slipNetTotal;
    dEntry.cost += slipCost;
    dEntry.profit += slipProfit;
    dEntry.unpaidDues += slipRemainingDue;
    dailyAgg.set(dateKey, dEntry);
  });

  // Totals
  const totalOperatingExpenses = r2(
    periodExpenses.reduce((sum, e) => sum + Math.max(0, num(e?.amount)), 0)
  );
  const totalWastageLoss = r2(
    periodWasteLogs.reduce((sum, w) => sum + Math.max(0, num(w?.cost_loss)), 0)
  );
  const grossProductionProfit = r2(totalNetBilled - totalProductionCost);
  const trueNetProfit = r2(
    grossProductionProfit - totalOperatingExpenses - totalWastageLoss
  );
  const productionMarginPct =
    totalNetBilled > 0
      ? Math.round((grossProductionProfit / totalNetBilled) * 100)
      : 0;
  const trueNetMarginPct =
    totalNetBilled > 0 ? Math.round((trueNetProfit / totalNetBilled) * 100) : 0;
  const totalCollected = Math.max(0, r2(totalNetBilled - totalUnpaidDues));
  const collectionRatePct =
    totalNetBilled > 0 ? Math.round((totalCollected / totalNetBilled) * 100) : 0;

  const sortedStores = Array.from(storeAgg.values()).sort(
    (a, b) => b.profit - a.profit
  );
  const sortedProducts = Array.from(productAgg.values()).sort(
    (a, b) => b.profit - a.profit
  );
  const sortedDays = Array.from(dailyAgg.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );

  // Build CSV (UTF-8 BOM for clean Excel / Google Sheets import)
  let csv = "\uFEFF";

  // =========================================================================
  // SECTION 1: EXECUTIVE FINANCIAL SUMMARY
  // =========================================================================
  csv += row([`COMPLETE B2B FINANCIAL & OPERATIONS REPORT - ${periodLabel.toUpperCase()}`]);
  csv += row(["Business Name", formatCafeName(businessName || "B2B Supply Hub")]);
  csv += row(["Report Period", periodLabel]);
  csv += row(["Generated On", format(new Date(), "dd-MMM-yyyy hh:mm a")]);
  csv += "\n";

  csv += row(["SECTION 1: EXECUTIVE FINANCIAL SUMMARY"]);
  csv += row(["Metric", "Value", "Notes"]);
  csv += row(["Total Dispatches", filteredInvoices.length, `${totalDeliverySlips} delivery · ${totalMixedSlips} mixed · ${totalReturnSlips} return`]);
  csv += row(["Active Partner Stores", sortedStores.length, "Stores with activity in period"]);
  csv += row(["Active Product SKUs", sortedProducts.length, "Distinct items dispatched"]);
  csv += row(["Total Units Delivered (pcs)", totalDeliveredUnits, "Gross pieces delivered"]);
  csv += row(["Total Units Returned (pcs)", totalReturnedUnits, "Pieces returned / expired"]);
  csv += row(["Net Units Sold (pcs)", totalDeliveredUnits - totalReturnedUnits, "Delivered minus returned"]);
  csv += row(["Gross Delivered Value (INR)", r2(totalGrossDelivered), "Before return deductions"]);
  csv += row(["Return Credit Deductions (INR)", r2(totalReturnDeduction), "Deducted from client ledgers"]);
  csv += row(["Net Billed Revenue (INR)", r2(totalNetBilled), "Total net wholesale billing"]);
  csv += row(["Direct Production Cost (INR)", r2(totalProductionCost), "Material & making cost of delivered units"]);
  csv += row(["Gross Production Profit (INR)", grossProductionProfit, `${productionMarginPct}% production margin`]);
  csv += row(["Operating Expenses (INR)", totalOperatingExpenses, `${periodExpenses.length} expense entries in period`]);
  if (isInventoryOn) {
    csv += row(["Wastage & Spoilage Loss (INR)", totalWastageLoss, `${periodWasteLogs.length} wastage logs in period`]);
  }
  csv += row(["Net Take-Home Profit (INR)", trueNetProfit, `${trueNetMarginPct}% net margin after expenses${isInventoryOn ? " & waste" : ""}`]);
  csv += row(["Total Collected (INR)", totalCollected, `${collectionRatePct}% collection rate`]);
  csv += row(["Pending Client Dues (INR)", r2(totalUnpaidDues), "Unsettled receivables from period dispatches"]);
  csv += "\n\n";

  // =========================================================================
  // SECTION 2: PARTNER STORE / CAFE PERFORMANCE
  // =========================================================================
  csv += row(["SECTION 2: PARTNER STORE / CAFE PROFITABILITY & RECEIVABLES"]);
  csv += row([
    "Rank",
    "Store Name",
    "Phone",
    "Dispatches",
    "Delivered (pcs)",
    "Returned (pcs)",
    "Gross Billed (INR)",
    "Returns Deducted (INR)",
    "Net Billed (INR)",
    "Production Cost (INR)",
    "Net Profit (INR)",
    "Margin (%)",
    "Collected (INR)",
    "Pending Dues (INR)",
    "Collection (%)",
    "Avg Slip Value (INR)",
    "Top Product",
    "Last Dispatch Date",
  ]);
  sortedStores.forEach((s, idx) => {
    const collected = Math.max(0, r2(s.netBilled - s.unpaidDues));
    const margin = s.netBilled > 0 ? Math.round((s.profit / s.netBilled) * 100) : 0;
    const collPct = s.netBilled > 0 ? Math.round((collected / s.netBilled) * 100) : 0;
    const avgSlip = s.slipsCount > 0 ? r2(s.netBilled / s.slipsCount) : 0;
    const topProdEntry = Object.entries(s.productQty).sort((a, b) => b[1] - a[1])[0];
    const topProd = topProdEntry ? `${topProdEntry[0]} (${topProdEntry[1]} pcs)` : "-";
    csv += row([
      idx + 1,
      s.name,
      s.phone || "-",
      s.slipsCount,
      s.deliveredQty,
      s.returnedQty,
      r2(s.grossDelivered),
      r2(s.returnDeduction),
      r2(s.netBilled),
      r2(s.cost),
      r2(s.profit),
      `${margin}%`,
      collected,
      r2(s.unpaidDues),
      `${collPct}%`,
      avgSlip,
      topProd,
      s.lastDate,
    ]);
  });
  csv += row([
    "TOTAL",
    `${sortedStores.length} Stores`,
    "-",
    filteredInvoices.length,
    totalDeliveredUnits,
    totalReturnedUnits,
    r2(totalGrossDelivered),
    r2(totalReturnDeduction),
    r2(totalNetBilled),
    r2(totalProductionCost),
    grossProductionProfit,
    `${productionMarginPct}%`,
    totalCollected,
    r2(totalUnpaidDues),
    `${collectionRatePct}%`,
    filteredInvoices.length > 0 ? r2(totalNetBilled / filteredInvoices.length) : 0,
    "-",
    "-",
  ]);
  csv += "\n\n";

  // =========================================================================
  // SECTION 3: PRODUCT-WISE PROFITABILITY & VELOCITY
  // =========================================================================
  csv += row(["SECTION 3: PRODUCT-WISE PROFITABILITY & DEMAND"]);
  csv += row([
    "Rank",
    "Product Name",
    "Dispatches",
    "Delivered (pcs)",
    "Returned (pcs)",
    "Unit Selling Price (INR)",
    "Unit Making Cost (INR)",
    "Unit Profit (INR)",
    "Total Revenue (INR)",
    "Total Cost (INR)",
    "Net Profit (INR)",
    "Margin (%)",
    "Volume Share (%)",
    "Revenue Share (%)",
    "Cost Basis",
    "Top Buying Store",
  ]);
  sortedProducts.forEach((p, idx) => {
    const margin = p.revenue > 0 ? Math.round((p.profit / p.revenue) * 100) : 0;
    const volShare =
      totalDeliveredUnits > 0
        ? Math.round((p.deliveredQty / totalDeliveredUnits) * 100)
        : 0;
    const revShare =
      totalNetBilled > 0 ? Math.round((p.revenue / totalNetBilled) * 100) : 0;
    const topBuyerEntry = Object.entries(p.storeQty).sort((a, b) => b[1] - a[1])[0];
    const topBuyer = topBuyerEntry ? `${topBuyerEntry[0]} (${topBuyerEntry[1]} pcs)` : "-";
    csv += row([
      idx + 1,
      p.name,
      p.slipsCount,
      p.deliveredQty,
      p.returnedQty,
      r2(p.sellingPrice),
      r2(p.makingCost),
      r2(p.sellingPrice - p.makingCost),
      r2(p.revenue),
      r2(p.cost),
      r2(p.profit),
      `${margin}%`,
      `${volShare}%`,
      `${revShare}%`,
      p.costStatus,
      topBuyer,
    ]);
  });
  csv += row([
    "TOTAL",
    `${sortedProducts.length} Products`,
    filteredInvoices.length,
    totalDeliveredUnits,
    totalReturnedUnits,
    "-",
    "-",
    "-",
    r2(totalNetBilled),
    r2(totalProductionCost),
    grossProductionProfit,
    `${productionMarginPct}%`,
    "100%",
    "100%",
    "-",
    "-",
  ]);
  csv += "\n\n";

  // =========================================================================
  // SECTION 4: DAILY SALES & PROFIT TREND
  // =========================================================================
  csv += row(["SECTION 4: DAILY DISPATCH & PROFIT TREND"]);
  csv += row([
    "Date",
    "Dispatches",
    "Delivered (pcs)",
    "Returned (pcs)",
    "Net Billed (INR)",
    "Production Cost (INR)",
    "Net Profit (INR)",
    "Margin (%)",
    "Collected (INR)",
    "Pending Dues (INR)",
  ]);
  sortedDays.forEach((d) => {
    const collected = Math.max(0, r2(d.netBilled - d.unpaidDues));
    const margin = d.netBilled > 0 ? Math.round((d.profit / d.netBilled) * 100) : 0;
    csv += row([
      d.dateKey,
      d.slipsCount,
      d.deliveredQty,
      d.returnedQty,
      r2(d.netBilled),
      r2(d.cost),
      r2(d.profit),
      `${margin}%`,
      collected,
      r2(d.unpaidDues),
    ]);
  });
  csv += "\n\n";

  // =========================================================================
  // SECTION 5: OPERATING EXPENSES BREAKDOWN
  // =========================================================================
  csv += row(["SECTION 5: OPERATING EXPENSES"]);
  if (periodExpenses.length > 0) {
    csv += row(["Date", "Expense Name", "Category", "Amount (INR)"]);
    periodExpenses.forEach((e) => {
      const d = parseAnyDate(e);
      csv += row([
        d ? format(d, "dd-MMM-yyyy") : String(e?.date || "-"),
        String(e?.name || e?.title || "Expense"),
        String(e?.category || "General"),
        r2(num(e?.amount)),
      ]);
    });
    csv += row(["TOTAL", `${periodExpenses.length} Entries`, "-", totalOperatingExpenses]);
  } else {
    csv += row(["No operating expenses logged for this period."]);
  }
  csv += "\n\n";

  // =========================================================================
  // SECTION 6: PAYMENT COLLECTIONS LOG
  // =========================================================================
  csv += row(["SECTION 6: PAYMENT COLLECTIONS RECEIVED"]);
  if (periodPayments.length > 0) {
    csv += row(["Date", "Store Name", "Payment Mode", "Reference / Dispatch #", "Amount Received (INR)", "Notes"]);
    let paySum = 0;
    periodPayments.forEach((p) => {
      const amt = r2(num(p?.amount));
      paySum += amt;
      const d = parseAnyDate(p);
      csv += row([
        d ? format(d, "dd-MMM-yyyy") : String(p?.date || "-"),
        formatCafeName(p?.storeName || p?.client_name || "Partner Store"),
        String(p?.paymentMode || p?.payment_method || "UPI"),
        formatDispatchNumber(p?.invoiceNumber || p?.reference_no || "") || "-",
        amt,
        String(p?.notes || "-"),
      ]);
    });
    csv += row(["TOTAL", `${periodPayments.length} Receipts`, "-", "-", r2(paySum), "-"]);
  } else {
    csv += row(["No payment receipts logged for this period."]);
  }
  csv += "\n\n";

  // =========================================================================
  // SECTION 7: COMPLETE DISPATCH-LEVEL LEDGER
  // =========================================================================
  csv += row(["SECTION 7: COMPLETE DISPATCH LEDGER (ALL SLIPS)"]);
  csv += row([
    "Dispatch #",
    "Date",
    "Store Name",
    "Phone",
    "Slip Type",
    "Delivered (pcs)",
    "Returned (pcs)",
    "Items Summary",
    "Gross Delivered (INR)",
    "Return Deduction (INR)",
    "Net Slip Total (INR)",
    "Production Cost (INR)",
    "Slip Profit (INR)",
    "Margin (%)",
    "Paid Amount (INR)",
    "Remaining Due (INR)",
    "Payment Status",
    "Payment Mode",
  ]);
  dispatchRows.forEach((r) => {
    csv += row(r);
  });
  csv += "\n\n";

  // =========================================================================
  // SECTION 8: ITEM-LEVEL LINE-ITEM DETAIL
  // =========================================================================
  csv += row(["SECTION 8: ITEM-LEVEL DISPATCH DETAIL (ALL LINE ITEMS)"]);
  csv += row([
    "Date",
    "Dispatch #",
    "Store Name",
    "Product Name",
    "Type",
    "Qty",
    "Unit",
    "Unit Rate (INR)",
    "Unit Making Cost (INR)",
    "Line Revenue (INR)",
    "Line Cost (INR)",
    "Line Profit (INR)",
    "Line Margin (%)",
  ]);
  lineItemRows.forEach((r) => {
    csv += row(r);
  });

  // =========================================================================
  // SECTION 9: WASTAGE / SPOILAGE LOGS (IF INVENTORY ENABLED)
  // =========================================================================
  if (isInventoryOn && periodWasteLogs.length > 0) {
    csv += "\n\n";
    csv += row(["SECTION 9: WASTAGE & SPOILAGE LOGS"]);
    csv += row(["Date", "Material / Item", "Quantity", "Cost Loss (INR)", "Reason / Notes"]);
    periodWasteLogs.forEach((w) => {
      csv += row([
        String(w?.date || "-"),
        String(w?.material_name || w?.name || "Material"),
        num(w?.quantity),
        r2(num(w?.cost_loss)),
        String(w?.reason || w?.notes || "-"),
      ]);
    });
    csv += row(["TOTAL", `${periodWasteLogs.length} Logs`, "-", totalWastageLoss, "-"]);
  }

  return {
    csvContent: csv,
    stats: {
      dispatches: filteredInvoices.length,
      lineItems: lineItemRows.length,
      stores: sortedStores.length,
      products: sortedProducts.length,
      expenses: periodExpenses.length,
      payments: periodPayments.length,
    },
  };
}
