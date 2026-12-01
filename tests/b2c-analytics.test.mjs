import test from "node:test";
import assert from "node:assert/strict";
import {
  buildB2CReportCsv,
  buildB2CWhatsappSummaryText,
  computeB2CPeriodAnalytics,
  resolveB2CDateRange,
} from "../lib/services/b2cAnalytics.ts";

const PRODUCTS = [
  {
    id: "prod-can",
    name: "20L Water Can",
    category: "Water Cans",
    selling_price: 40,
    making_cost: 15,
    unit: "Can",
    is_active: true,
    b2c_meta: { is_returnable_container: true, container_label: "Can", default_deposit: 150 },
  },
  {
    id: "prod-bottle",
    name: "1L Bottle Case",
    category: "Bottles",
    selling_price: 160,
    making_cost: 110,
    unit: "Case",
    is_active: true,
    b2c_meta: { is_returnable_container: false, container_label: "Case", default_deposit: 0 },
  },
];

const CUSTOMERS = [
  {
    id: "cust-1",
    name: "Priya Sharma",
    phone: "9876543210",
    address: "",
    b2c_meta: {
      flat_no: "B-402",
      area_zone: "Prestige Tower",
      empty_jars_held: 2,
      security_deposit_paid: 150,
      wallet_balance: 0,
      schedule_type: "daily",
      default_items: [],
      is_paused: false,
      paused_until: null,
      anchor_date: "2026-01-01",
    },
  },
  {
    id: "cust-2",
    name: "Arjun Rao",
    phone: "9876500001",
    address: "",
    b2c_meta: {
      flat_no: "A-101",
      area_zone: "MG Road",
      empty_jars_held: 1,
      security_deposit_paid: 0,
      wallet_balance: 0,
      schedule_type: "daily",
      default_items: [],
      is_paused: false,
      paused_until: null,
      anchor_date: "2026-01-01",
    },
  },
];

const DELIVERIES = [
  {
    id: "del-1",
    slip_number: "B2C-001",
    date: "2026-11-25",
    client_id: "cust-1",
    client_name: "Priya Sharma",
    client_phone: "9876543210",
    items: [{ product_id: "prod-can", name: "20L Water Can", qty: 3, rate: 40, amount: 120, is_returnable: true }],
    total_amount: 120,
    paid_amount: 120,
    balance_due: 0,
    status: "paid",
    b2c_meta: {
      containers_delivered: 3,
      containers_returned: 2,
      paid_via_wallet: 0,
      payment_mode: "upi",
      area_zone: "Prestige Tower",
      flat_no: "B-402",
    },
  },
  {
    id: "del-2",
    slip_number: "B2C-002",
    date: "2026-11-25",
    client_id: "cust-2",
    client_name: "Arjun Rao",
    client_phone: "9876500001",
    items: [
      { product_id: "prod-can", name: "20L Water Can", qty: 2, rate: 40, amount: 80, is_returnable: true },
      { product_id: "prod-bottle", name: "1L Bottle Case", qty: 1, rate: 160, amount: 160, is_returnable: false },
    ],
    total_amount: 240,
    paid_amount: 0,
    balance_due: 240,
    status: "unpaid",
    b2c_meta: {
      containers_delivered: 2,
      containers_returned: 1,
      paid_via_wallet: 0,
      payment_mode: "khata",
      area_zone: "MG Road",
      flat_no: "A-101",
    },
  },
  {
    id: "del-3",
    slip_number: "B2C-003",
    date: "2026-03-10",
    client_id: "walk-in",
    client_name: "Walk-in Customer",
    items: [{ product_id: "prod-can", name: "20L Water Can", qty: 5, rate: 40, amount: 200, is_returnable: true }],
    total_amount: 200,
    paid_amount: 200,
    balance_due: 0,
    status: "paid",
    b2c_meta: {
      containers_delivered: 5,
      containers_returned: 5,
      paid_via_wallet: 0,
      payment_mode: "cash",
      area_zone: "",
      flat_no: "",
    },
  },
];

const PAYMENTS = [
  {
    id: "pay-1",
    date: "2026-11-25",
    client_id: "cust-2",
    client_name: "Arjun Rao",
    amount: 100,
    payment_method: "Cash",
    type: "khata_collection",
  },
];

const EXPENSES = [
  { id: "exp-1", date: "2026-11-25", name: "Petrol", category: "Fuel & Delivery", amount: 50 },
  { id: "exp-2", date: "2026-03-10", name: "Jar Wash", category: "Stock & Refill", amount: 25 },
];

test("resolveB2CDateRange supports today, date, 7d, month, year, and custom", () => {
  const ref = new Date(2026, 10, 25); // 2026-11-25
  assert.deepEqual(
    resolveB2CDateRange({ mode: "today", referenceDate: ref }),
    { startDate: "2026-11-25", endDate: "2026-11-25", label: "Today (25 Nov 2026)" }
  );
  assert.deepEqual(
    resolveB2CDateRange({ mode: "date", selectedDate: "2026-03-10", referenceDate: ref }),
    { startDate: "2026-03-10", endDate: "2026-03-10", label: "10 Mar 2026" }
  );
  assert.equal(resolveB2CDateRange({ mode: "7d", referenceDate: ref }).startDate, "2026-11-19");
  assert.equal(resolveB2CDateRange({ mode: "month", selectedMonth: "2026-02", referenceDate: ref }).endDate, "2026-02-28");
  assert.deepEqual(
    resolveB2CDateRange({ mode: "year", selectedYear: "2026", referenceDate: ref }),
    { startDate: "2026-01-01", endDate: "2026-12-31", label: "Year 2026" }
  );
  assert.deepEqual(
    resolveB2CDateRange({ mode: "custom", customStart: "2026-11-20", customEnd: "2026-11-10", referenceDate: ref }),
    { startDate: "2026-11-10", endDate: "2026-11-20", label: "10 Nov 2026 – 20 Nov 2026" }
  );
});

test("computeB2CPeriodAnalytics calculates particular-date cans sold, buyers, and profit waterfall", () => {
  const range = resolveB2CDateRange({ mode: "date", selectedDate: "2026-11-25" });
  const res = computeB2CPeriodAnalytics({
    deliveries: DELIVERIES,
    payments: PAYMENTS,
    expenses: EXPENSES,
    products: PRODUCTS,
    customers: CUSTOMERS,
    range,
    mode: "date",
  });

  // Sold 5 cans + 1 case = 6 units; cans delivered = 5, empty returned = 3
  assert.equal(res.deliveriesCount, 2);
  assert.equal(res.uniqueCustomersServed, 2);
  assert.equal(res.totalUnitsSold, 6);
  assert.equal(res.totalContainersDelivered, 5);
  assert.equal(res.totalContainersReturned, 3);
  assert.equal(res.totalSales, 360);
  // COGS = 5*15 + 1*110 = 185; Gross = 175; Expense = 50; Net = 125
  assert.equal(res.totalMakingCost, 185);
  assert.equal(res.grossProfit, 175);
  assert.equal(res.totalExpenses, 50);
  assert.equal(res.netProfit, 125);
  // Collections: UPI sale 120 + Cash Khata 100 = 220; Pocket cash flow = 220 - 50 = 170
  assert.equal(res.totalUpiIn, 120);
  assert.equal(res.totalCashIn, 100);
  assert.equal(res.totalMoneyReceived, 220);
  assert.equal(res.netCashFlowInHand, 170);
  assert.equal(res.customerBreakdown[0].clientName, "Arjun Rao");
  assert.equal(res.customerBreakdown[0].unitsBought, 3);
});

test("computeB2CPeriodAnalytics builds 12 monthly buckets in year mode and formats CSV/WhatsApp", () => {
  const range = resolveB2CDateRange({ mode: "year", selectedYear: "2026" });
  const res = computeB2CPeriodAnalytics({
    deliveries: DELIVERIES,
    payments: PAYMENTS,
    expenses: EXPENSES,
    products: PRODUCTS,
    customers: CUSTOMERS,
    range,
    mode: "year",
  });

  assert.equal(res.trendBuckets.length, 12);
  assert.equal(res.totalSales, 560); // 120 + 240 + 200
  assert.equal(res.totalExpenses, 75);
  // March bucket (index 2) and November bucket (index 10)
  assert.equal(res.trendBuckets[2].revenue, 200);
  assert.equal(res.trendBuckets[2].unitsSold, 5);
  assert.equal(res.trendBuckets[10].revenue, 360);
  assert.equal(res.trendBuckets[10].netProfit, 125);

  const csv = buildB2CReportCsv({
    businessName: "Royal Water",
    currencySymbol: "₹",
    analytics: res,
  });
  assert.match(csv, /Total Sales,560/);
  assert.match(csv, /Priya Sharma/);

  const wa = buildB2CWhatsappSummaryText({
    businessName: "Royal Water",
    currencySymbol: "₹",
    analytics: res,
  });
  assert.match(wa, /Year 2026/);
  assert.match(wa, /Net Profit/);
});
