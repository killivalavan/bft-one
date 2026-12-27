import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  createDefaultRecentBillsFilters,
  filterAndSortRecentBills,
  extractBillFilterOptions,
  getBillIsoDate,
  getBillPaymentState,
  resolveDateWindow,
  formatRecentBillDayLabel,
  shiftIsoDate,
  WALKIN_FILTER_KEY,
} from "../../lib/utils/b2bRecentBillsFilter.ts";

const TODAY = "2026-12-27";

const sampleBills = [
  {
    id: "bill-today-1",
    invoiceNumber: "DSP-1001",
    date: "Dec 27, 2026",
    dateIso: "2026-12-27",
    createdAt: "2026-12-27T08:00:00.000Z",
    clientId: "st-chai",
    customerName: "Chai Galli Cafe",
    customerPhone: "+91 9876543210",
    totalAmount: 1000,
    paidAmount: 0,
    balanceDue: 1000,
    status: "unpaid",
    items: [
      { productId: "p-sourdough", name: "Sourdough Bread", qty: 4, rate: 250, amount: 1000, isReturn: false },
    ],
  },
  {
    id: "bill-today-partial",
    invoiceNumber: "SLIP-1002",
    date: "2026-12-27",
    createdAt: "2026-12-27T10:30:00.000Z",
    clientId: "st-roast",
    customerName: "Corner Roast",
    customerPhone: "9123456789",
    totalAmount: 1500,
    paidAmount: 500,
    balanceDue: 1000,
    status: "unpaid",
    items: [
      { productId: "p-croissant", name: "Butter Croissant", qty: 10, rate: 150, amount: 1500, isReturn: false },
    ],
  },
  {
    id: "bill-yesterday-backdated",
    invoiceNumber: "DSP-1003",
    date: "2026-12-26",
    dateIso: "2026-12-26",
    // Created today, backdated to yesterday
    createdAt: "2026-12-27T07:00:00.000Z",
    clientId: "walkin",
    customerName: "Walk-in / Random Supply",
    customerPhone: "",
    totalAmount: 600,
    paidAmount: 600,
    balanceDue: 0,
    status: "paid",
    items: [
      { productId: "p-croissant", name: "Butter Croissant", qty: 4, rate: 150, amount: 600, isReturn: false },
    ],
  },
  {
    id: "bill-mixed-5d",
    invoiceNumber: "DSP-1004",
    date: "2026-12-22",
    createdAt: "2026-12-22T09:00:00.000Z",
    clientId: "st-chai",
    customerName: "Chai Galli Cafe",
    customerPhone: "+91 9876543210",
    totalAmount: 750,
    paidAmount: 750,
    balanceDue: 0,
    status: "paid",
    items: [
      { productId: "p-sourdough", name: "Sourdough Bread", qty: 4, rate: 250, amount: 1000, isReturn: false },
      { productId: "p-sourdough", name: "Sourdough Bread", qty: 1, rate: 250, amount: -250, isReturn: true },
    ],
  },
  {
    id: "bill-return-15d",
    invoiceNumber: "RET-1005",
    date: "2026-12-12",
    createdAt: "2026-12-12T12:00:00.000Z",
    clientId: "st-roast",
    customerName: "Corner Roast",
    totalAmount: -300,
    paidAmount: 0,
    balanceDue: -300,
    status: "unpaid",
    isReturn: true,
    items: [
      { productId: "p-croissant", name: "Butter Croissant", qty: 2, rate: 150, amount: -300, isReturn: true },
    ],
  },
];

describe("B2B Recent Bills Filter Engine", () => {
  it("defaults to single-day Today filtering and respects backdated business date", () => {
    const filters = createDefaultRecentBillsFilters(TODAY);
    const res = filterAndSortRecentBills(sampleBills, filters, { todayIso: TODAY });

    assert.equal(res.bills.length, 2);
    assert.deepEqual(
      res.bills.map((b) => b.id),
      ["bill-today-partial", "bill-today-1"]
    );
    assert.equal(res.summary.totalBilled, 2500);
    assert.equal(res.summary.unpaidDues, 2000);
    assert.equal(res.dateWindow.shortChipLabel, "Today");
  });

  it("places backdated bill under Yesterday even though createdAt is Today", () => {
    const yesterdayIso = shiftIsoDate(TODAY, -1);
    const filters = {
      ...createDefaultRecentBillsFilters(TODAY),
      dateMode: "day",
      selectedDate: yesterdayIso,
    };
    const res = filterAndSortRecentBills(sampleBills, filters, { todayIso: TODAY });

    assert.equal(getBillIsoDate(sampleBills[2]), "2026-12-26");
    assert.equal(res.bills.length, 1);
    assert.equal(res.bills[0].id, "bill-yesterday-backdated");
    assert.equal(formatRecentBillDayLabel(yesterdayIso, TODAY).shortLabel, "Yesterday");
  });

  it("supports 7d, 30d, custom inclusive date range, and all time", () => {
    const base = createDefaultRecentBillsFilters(TODAY);

    const r7 = filterAndSortRecentBills(sampleBills, { ...base, dateMode: "7d" }, { todayIso: TODAY });
    assert.equal(r7.bills.length, 4);

    const r30 = filterAndSortRecentBills(sampleBills, { ...base, dateMode: "30d" }, { todayIso: TODAY });
    assert.equal(r30.bills.length, 5);

    const rCustom = filterAndSortRecentBills(
      sampleBills,
      { ...base, dateMode: "custom", customFrom: "2026-12-26", customTo: "2026-12-22" },
      { todayIso: TODAY }
    );
    // Automatically normalizes reversed from/to bounds
    assert.equal(rCustom.bills.length, 2);
    assert.equal(resolveDateWindow({ dateMode: "custom", selectedDate: TODAY, customFrom: "2026-12-26", customTo: "2026-12-22" }, TODAY).dateFrom, "2026-12-22");

    const rAll = filterAndSortRecentBills(sampleBills, { ...base, dateMode: "all" }, { todayIso: TODAY });
    assert.equal(rAll.bills.length, 5);
  });

  it("filters by search across bill number (incl. legacy SLIP->DSP), store, phone, and product", () => {
    const allBase = { ...createDefaultRecentBillsFilters(TODAY), dateMode: "all" };

    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, search: "dsp-1002" }, { todayIso: TODAY }).bills.length, 1);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, search: "slip-1002" }, { todayIso: TODAY }).bills.length, 1);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, search: "chai galli" }, { todayIso: TODAY }).bills.length, 2);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, search: "912345" }, { todayIso: TODAY }).bills.length, 1);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, search: "sourdough" }, { todayIso: TODAY }).bills.length, 2);
  });

  it("filters store-wise (partner + walk-in) and product-wise with exact qty summary", () => {
    const allBase = { ...createDefaultRecentBillsFilters(TODAY), dateMode: "all" };

    const walkin = filterAndSortRecentBills(sampleBills, { ...allBase, storeKey: WALKIN_FILTER_KEY }, { todayIso: TODAY });
    assert.equal(walkin.bills.length, 1);
    assert.equal(walkin.bills[0].id, "bill-yesterday-backdated");

    const chai = filterAndSortRecentBills(sampleBills, { ...allBase, storeKey: "id:st-chai" }, { todayIso: TODAY });
    assert.equal(chai.bills.length, 2);

    const sourdough = filterAndSortRecentBills(sampleBills, { ...allBase, productKey: "id:p-sourdough" }, { todayIso: TODAY });
    assert.equal(sourdough.bills.length, 2);
    assert.equal(sourdough.summary.matchedProductDeliveredQty, 8);
    assert.equal(sourdough.summary.matchedProductReturnedQty, 1);
  });

  it("classifies payment state (paid, partial, due, credit) and bill type accurately", () => {
    assert.equal(getBillPaymentState(sampleBills[0]), "due");
    assert.equal(getBillPaymentState(sampleBills[1]), "partial");
    assert.equal(getBillPaymentState(sampleBills[2]), "paid");
    assert.equal(getBillPaymentState(sampleBills[4]), "credit");

    const allBase = { ...createDefaultRecentBillsFilters(TODAY), dateMode: "all" };

    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, payment: "partial" }, { todayIso: TODAY }).bills.length, 1);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, payment: "credit" }, { todayIso: TODAY }).bills.length, 1);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, type: "mixed" }, { todayIso: TODAY }).bills.length, 1);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, type: "return" }, { todayIso: TODAY }).bills.length, 1);
    assert.equal(filterAndSortRecentBills(sampleBills, { ...allBase, type: "delivery" }, { todayIso: TODAY }).bills.length, 3);
  });

  it("supports all 4 sort orders cleanly", () => {
    const allBase = { ...createDefaultRecentBillsFilters(TODAY), dateMode: "all" };

    const oldest = filterAndSortRecentBills(sampleBills, { ...allBase, sortBy: "oldest" }, { todayIso: TODAY });
    assert.equal(oldest.bills[0].id, "bill-return-15d");

    const high = filterAndSortRecentBills(sampleBills, { ...allBase, sortBy: "amount_desc" }, { todayIso: TODAY });
    assert.equal(high.bills[0].id, "bill-today-partial");

    const low = filterAndSortRecentBills(sampleBills, { ...allBase, sortBy: "amount_asc" }, { todayIso: TODAY });
    assert.equal(low.bills[0].id, "bill-return-15d");
  });

  it("extracts deduplicated store and product options including historical bill entries", () => {
    const options = extractBillFilterOptions(
      sampleBills,
      [{ id: "st-chai", name: "Chai Galli Cafe" }],
      [{ id: "p-sourdough", name: "Sourdough Bread" }]
    );

    assert.ok(options.stores.some((s) => s.key === WALKIN_FILTER_KEY));
    assert.ok(options.stores.some((s) => s.key === "id:st-roast"));
    assert.ok(options.products.some((p) => p.key === "id:p-croissant"));
  });
});
