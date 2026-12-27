/**
 * B2B Supply & Wholesale Automation Test Suite
 * 
 * Verifies:
 * 1. Dispatch record normalization, balance arithmetic, and return slip detection (normalizeDispatch)
 * 2. WhatsApp dispatch slip formatting, itemized billing, and phone sanitization (b2bSlipWhatsapp)
 * 3. Store reorder cadence and activity classification (analyzeStoreReorderActivity)
 * 4. Typography, acronym preservation, and store sanitization (bakerUtils)
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  normalizeDispatch,
  summarizeB2BSlip,
  formatContactNumber,
  formatSlipDisplayDate,
  formatSlipTime,
  formatSlipDateWithTime,
  generateWhatsAppSlipMessage,
  buildWhatsAppPaymentLines,
} from "../../lib/utils/b2bSlipWhatsapp.ts";

import {
  formatCafeName,
  capitalizeWords,
  sanitizeBakerStores,
  getSlipDate,
  toLocalIsoDate,
  computeB2BPaymentAllocations,
  getB2BSlipRemainingDue,
  computeB2BLedgerTotals,
} from "../../lib/utils/bakerUtils.ts";

import { analyzeStoreReorderActivity } from "../../lib/utils/b2bStoreActivity.ts";
import { computeCityLayout } from "../../components/baker/city/cityLayoutEngine.ts";
import { buildB2BPrintSlipHtml } from "../../lib/utils/b2bPrintSlip.ts";

describe("B2B Supply & Wholesale Suite", () => {
  describe("Dispatch Normalization & Return Detection", () => {
    it("normalizes standard delivery dispatches with accurate balance and status", () => {
      const raw = {
        id: "disp-101",
        invoiceNumber: "SLIP-8801",
        customerName: "Chai Galli Cafe",
        customerPhone: "9876543210",
        totalAmount: 4500,
        paidAmount: 2000,
        items: [{ name: "Sourdough Bread", qty: 10, rate: 250, amount: 2500 }],
      };

      const normalized = normalizeDispatch(raw);

      assert.equal(normalized.id, "disp-101");
      assert.equal(normalized.invoiceNumber, "SLIP-8801");
      assert.equal(normalized.slip_number, "SLIP-8801");
      assert.equal(normalized.customerName, "Chai Galli Cafe");
      assert.equal(normalized.totalAmount, 4500);
      assert.equal(normalized.paidAmount, 2000);
      assert.equal(normalized.balanceDue, 2500);
      assert.equal(normalized.balance_due, 2500);
      assert.equal(normalized.status, "unpaid");
      assert.equal(normalized.isReturn, false);
      assert.equal(normalized.title, "DISPATCH NOTE");
    });

    it("marks dispatch as paid when balanceDue reaches zero", () => {
      const raw = {
        id: "disp-102",
        slip_number: "SLIP-8802",
        total_amount: 3200,
        paid_amount: 3200,
      };

      const normalized = normalizeDispatch(raw);
      assert.equal(normalized.balanceDue, 0);
      assert.equal(normalized.status, "paid");
    });

    it("classifies return slips correctly via RET- prefix", () => {
      const raw = {
        id: "ret-201",
        invoiceNumber: "RET-9001",
        customerName: "The Corner Roast",
        totalAmount: 1200,
        paidAmount: 0,
      };

      const normalized = normalizeDispatch(raw);
      assert.equal(normalized.isReturn, true);
      assert.equal(normalized.title, "RETURN CREDIT NOTE");
    });

    it("classifies return slips correctly via negative amount or title", () => {
      const negativeRaw = {
        id: "disp-neg-1",
        invoiceNumber: "SLIP-7711",
        totalAmount: -850,
      };
      assert.equal(normalizeDispatch(negativeRaw).isReturn, true);

      const titleRaw = {
        id: "disp-title-1",
        invoiceNumber: "SLIP-7712",
        title: "DAMAGE RETURN SLIP",
        totalAmount: 500,
      };
      assert.equal(normalizeDispatch(titleRaw).isReturn, true);
    });

    it("gracefully handles nullish and missing fields with safe defaults", () => {
      const normalized = normalizeDispatch({});
      assert.equal(normalized.customerName, "Partner Store");
      assert.equal(normalized.client_name, "Partner Store");
      assert.equal(normalized.totalAmount, 0);
      assert.equal(normalized.paidAmount, 0);
      assert.equal(normalized.balanceDue, 0);
      assert.equal(normalized.status, "paid");
      assert.match(normalized.invoiceNumber, /^(DSP|SLIP)-/);
    });

    it("normalizes mixed delivery + return slips on the same bill accurately", () => {
      const mixed = {
        id: "disp-mix-1",
        invoiceNumber: "SLIP-9901",
        customerName: "Chai Point OMR",
        items: [
          { name: "Brownie", qty: 20, rate: 40, amount: 800, isReturn: false },
          { name: "Brownie", qty: 3, rate: 40, amount: -120, isReturn: true },
        ],
      };

      const summary = summarizeB2BSlip(mixed);
      assert.equal(summary.isMixed, true);
      assert.equal(summary.deliveredQty, 20);
      assert.equal(summary.returnedQty, 3);
      assert.equal(summary.grossDelivered, 800);
      assert.equal(summary.returnDeduction, 120);
      assert.equal(summary.netTotal, 680);

      const normalized = normalizeDispatch(mixed);
      assert.equal(normalized.isReturn, false);
      assert.equal(normalized.isMixed, true);
      assert.equal(normalized.totalAmount, 680);
      assert.equal(normalized.balanceDue, 680);
      assert.equal(normalized.status, "unpaid");
      assert.equal(normalized.title, "DISPATCH & RETURN NOTE");
    });

    it("marks 1-for-1 replacement slips (₹0 net) as settled/paid", () => {
      const replacement = {
        id: "disp-rep-1",
        invoiceNumber: "SLIP-9902",
        customerName: "Chai Point OMR",
        items: [
          { name: "Brownie", qty: 5, rate: 40, amount: 200, isReturn: false },
          { name: "Brownie", qty: 5, rate: 40, amount: -200, isReturn: true },
        ],
      };

      const normalized = normalizeDispatch(replacement);
      assert.equal(normalized.isMixed, true);
      assert.equal(normalized.isReturn, false);
      assert.equal(normalized.totalAmount, 0);
      assert.equal(normalized.balanceDue, 0);
      assert.equal(normalized.status, "paid");
      assert.equal(normalized.title, "DISPATCH & REPLACEMENT NOTE");
    });

    it("treats net-negative mixed slips as client ledger credits while preserving delivered items", () => {
      const netCredit = {
        id: "disp-cred-1",
        invoiceNumber: "SLIP-9903",
        customerName: "Chai Point OMR",
        items: [
          { name: "Brownie", qty: 2, rate: 40, amount: 80, isReturn: false },
          { name: "Brownie", qty: 5, rate: 40, amount: -200, isReturn: true },
        ],
      };

      const normalized = normalizeDispatch(netCredit);
      assert.equal(normalized.isMixed, true);
      assert.equal(normalized.isReturn, true);
      assert.equal(normalized.grossDelivered, 80);
      assert.equal(normalized.returnDeduction, 200);
      assert.equal(normalized.totalAmount, -120);
      assert.equal(normalized.balanceDue, -120);
      assert.equal(normalized.status, "unpaid");
      assert.equal(normalized.title, "DISPATCH & RETURN CREDIT");
    });
  });

  describe("WhatsApp Dispatch Slip & Communication Formatter", () => {
    it("formats Indian phone numbers consistently to +91 format", () => {
      assert.equal(formatContactNumber("9876543210"), "+91 98765 43210");
      assert.equal(formatContactNumber("919876543210"), "+91 98765 43210");
      assert.equal(formatContactNumber("+91 98765 43210"), "+91 98765 43210");
      assert.equal(formatContactNumber(""), "");
    });

    it("formats slip display dates into readable standard format", () => {
      const formatted = formatSlipDisplayDate("2026-10-31");
      assert.match(formatted, /31\s+Oct\s+2026/);
      assert.equal(formatSlipDisplayDate(""), "");
    });

    it("generates an itemized WhatsApp delivery message with direct API URL", () => {
      const slipParams = {
        slip: {
          invoiceNumber: "SLIP-5541",
          date: "2026-10-31",
          customerName: "sunrise omr branch",
          customerPhone: "9876543210",
          totalAmount: 3600,
          status: "pending",
          items: [
            { name: "Butter Croissant", qty: 20, rate: 90, amount: 1800 },
            { name: "Almond Tart", qty: 15, rate: 120, amount: 1800 },
          ],
        },
        business: {
          id: "biz-bakery-1",
          name: "Sunrise Central Bakehouse",
          phone: "+91 91111 22222",
          upi_id: "bakehouse@okaxis",
        },
        isReturn: false,
      };

      const { message, waUrl } = generateWhatsAppSlipMessage(slipParams);

      assert.match(message, /DISPATCH NOTE – Sunrise Central Bakehouse/i);
      assert.match(message, /Sunrise OMR Branch/);
      assert.match(message, /DSP-5541/);
      assert.match(message, /Butter Croissant/);
      assert.match(message, /20 × Butter Croissant @ ₹90 = ₹1,800/);
      assert.match(message, /Almond Tart/);
      assert.match(message, /₹3,600/);
      assert.match(message, /bakehouse@okaxis/);
      assert.ok(waUrl.startsWith("https://api.whatsapp.com/send?phone=919876543210&text="));
    });

    it("generates a return & credit slip message with deducted amounts", () => {
      const returnParams = {
        slip: {
          invoiceNumber: "RET-2026-08",
          date: "2026-10-31",
          customerName: "Chai Galli",
          customerPhone: "9876543210",
          totalAmount: 800,
          items: [{ name: "Crushed Muffin Box", qty: 4, rate: 200, amount: 800 }],
        },
        business: { name: "Sunrise Central" },
        isReturn: true,
      };

      const { message } = generateWhatsAppSlipMessage(returnParams);

      assert.match(message, /RETURN CREDIT NOTE/);
      assert.match(message, /Total Deducted Amount: -₹800/);
      assert.match(message, /Items successfully received & credited/);
    });

    it("generates a unified WhatsApp message showing both dispatched and returned items with net payable", () => {
      const mixedParams = {
        slip: {
          invoiceNumber: "SLIP-9910",
          date: "2026-12-26",
          customerName: "Chai Point OMR",
          customerPhone: "9876543210",
          totalAmount: 680,
          status: "unpaid",
          items: [
            { name: "Brownie", qty: 20, rate: 40, amount: 800, isReturn: false },
            { name: "Brownie", qty: 3, rate: 40, amount: -120, isReturn: true },
          ],
        },
        business: { name: "Royal Baker", upi_id: "royalbaker@okaxis" },
      };

      const { message } = generateWhatsAppSlipMessage(mixedParams);
      assert.match(message, /DISPATCH & RETURN NOTE/);
      assert.match(message, /Dispatched Items/);
      assert.match(message, /Returned \/ Expired \(Deducted\)/);
      assert.match(message, /20 × Brownie @ ₹40 = ₹800/);
      assert.match(message, /3 × Brownie @ ₹40 = -₹120/);
      assert.match(message, /Gross Delivered:\* ₹800/);
      assert.match(message, /Less Returns:\* -₹120/);
      assert.match(message, /Net Payable: ₹680/);
    });

    it("formats partially paid partner store dispatches accurately on WhatsApp", () => {
      const partialParams = {
        slip: {
          invoiceNumber: "SLIP-9920",
          date: "2026-12-26",
          customerName: "Sunrise OMR",
          customerPhone: "9876543210",
          totalAmount: 500,
          paidAmount: 200,
          balanceDue: 300,
          status: "unpaid",
          items: [{ name: "Brownie", qty: 10, rate: 50, amount: 500, isReturn: false }],
        },
        business: { name: "Royal Baker", upi_id: "royalbaker@okaxis" },
      };

      const { message } = generateWhatsAppSlipMessage(partialParams);
      assert.match(message, /Total Amount: ₹500/);
      assert.match(message, /Paid on Delivery:\* ₹200/);
      assert.match(message, /Balance Due:\* ₹300/);
    });
  });

  describe("Baker Typography & Store Utilities", () => {
    it("capitalizes words and preserves corporate acronyms", () => {
      assert.equal(formatCafeName("sunrise omr cafe"), "Sunrise OMR Cafe");
      assert.equal(formatCafeName("omr ecr express bakery"), "OMR ECR Express Bakery");
      assert.equal(formatCafeName("b2b wholesale supply"), "B2B Wholesale Supply");
      assert.equal(formatCafeName("tea-navalur branch"), "Tea-Navalur Branch");
    });

    it("filters and sanitizes baker store collections", () => {
      const stores = [
        { id: "s1", name: "Chai Galli" },
        null,
        { id: "", name: "Invalid" },
        { id: "s2", name: "   " },
        { id: "s3", name: "The Corner Roast", phone: "+91 99999 88888" },
      ];

      const clean = sanitizeBakerStores(stores);
      assert.equal(clean.length, 2);
      assert.equal(clean[0].id, "s1");
      assert.equal(clean[1].id, "s3");
    });

    it("parses dates flexibly across different timestamp fields", () => {
      const fromCreated = getSlipDate({ createdAt: "2026-10-25T10:00:00.000Z" });
      assert.equal(fromCreated.getUTCFullYear(), 2026);
      assert.equal(fromCreated.getUTCMonth(), 9); // October is 9

      const fromInvoiceDate = getSlipDate({ invoice_date: "2026-11-01" });
      assert.equal(fromInvoiceDate.getFullYear(), 2026);

      const fromDate = getSlipDate({ date: "2026-12-15" });
      assert.equal(fromDate.getFullYear(), 2026);

      const fallback = getSlipDate({});
      assert.ok(fallback instanceof Date && !isNaN(fallback.getTime()));
    });
  });

  describe("Store Reorder Cadence & Activity Analysis", () => {
    it("identifies active stores and inactive stores based on ordering cadence", () => {
      const now = new Date();
      const recentDate = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString(); // 2 days ago
      const staleDate = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000).toISOString(); // 35 days ago

      const stores = [
        { id: "store-active", name: "Active Cafe", phone: "9876543210" },
        { id: "store-stale", name: "Inactive Cafe", phone: "9876543211" },
      ];

      const invoices = [
        // Active store ordered 2 days ago and 8 days ago
        {
          clientId: "store-active",
          customerName: "Active Cafe",
          createdAt: recentDate,
          totalAmount: 2000,
          items: [{ qty: 10 }],
        },
        {
          clientId: "store-active",
          customerName: "Active Cafe",
          createdAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString(),
          totalAmount: 2000,
          items: [{ qty: 10 }],
        },
        // Stale store last ordered 35 days ago
        {
          clientId: "store-stale",
          customerName: "Inactive Cafe",
          createdAt: staleDate,
          totalAmount: 1500,
          items: [{ qty: 5 }],
        },
      ];

      const summary = analyzeStoreReorderActivity(invoices, stores);

      assert.equal(summary.totalStoresCount, 2);
      // store-stale hasn't ordered in > 30 days and should be categorized as notOrdering
      assert.ok(summary.notOrdering.some((s) => s.storeId === "store-stale"));
      // store-active should have recent orders
      assert.ok(summary.normal.some((s) => s.storeId === "store-active"));
    });
  });

  describe("3D Supply City Layout Engine (computeCityLayout)", () => {
    it("dynamically increases 3D store buildings and shifts the Add Client plot when a new client is added", () => {
      const initialStores = [
        {
          id: "c1",
          name: "Chai Galli Cafe",
          displayName: "Chai Galli Cafe",
          phone: "9876543210",
          address: "OMR",
          healthStatus: "healthy",
          cadenceStatus: "normal",
          billedAmount: 4200,
          paidAmount: 4200,
          unpaidDues: 0,
          dispatchedUnits: 40,
          slipsCount: 3,
          topProduct: "Croissant",
          lastOrderDateStr: "Today",
          daysSinceLastOrder: 0,
          explanation: "Active partner",
        },
        {
          id: "c2",
          name: "The Corner Roast",
          displayName: "The Corner Roast",
          phone: "9876543211",
          address: "ECR",
          healthStatus: "urgent",
          cadenceStatus: "not_ordering",
          billedAmount: 6500,
          paidAmount: 3000,
          unpaidDues: 3500,
          dispatchedUnits: 65,
          slipsCount: 5,
          topProduct: "Sourdough",
          lastOrderDateStr: "12d ago",
          daysSinceLastOrder: 12,
          explanation: "Overdue order",
        },
      ];

      const layoutBefore = computeCityLayout(initialStores);
      assert.equal(layoutBefore.storePlacements.length, 2);
      assert.equal(layoutBefore.hqPlacement.kind, "hq");
      assert.equal(layoutBefore.warehousePlacement.kind, "warehouse");
      assert.equal(layoutBefore.financePlacement.kind, "finance");

      // Next available slot is currently occupied by addPlotPlacement
      const nextPlotCoords = { x: layoutBefore.addPlotPlacement.x, z: layoutBefore.addPlotPlacement.z };

      // Add a 3rd client store
      const updatedStores = [
        ...initialStores,
        {
          id: "c3",
          name: "Sunrise OMR",
          displayName: "Sunrise OMR",
          phone: "9876543212",
          address: "Navalur",
          healthStatus: "new",
          cadenceStatus: "new_or_idle",
          billedAmount: 0,
          paidAmount: 0,
          unpaidDues: 0,
          dispatchedUnits: 0,
          slipsCount: 0,
          topProduct: "Assorted Items",
          lastOrderDateStr: "No dispatches yet",
          daysSinceLastOrder: null,
          explanation: "New client",
          isNewlyAdded: true,
        },
      ];

      const layoutAfter = computeCityLayout(updatedStores);
      assert.equal(layoutAfter.storePlacements.length, 3);

      // The 3rd store takes the exact plot where "+ Add Client Store" was, and "+ Add Client Store" moves to slot #4
      const newStoreBuilding = layoutAfter.storePlacements[2];
      assert.equal(newStoreBuilding.x, nextPlotCoords.x);
      assert.equal(newStoreBuilding.z, nextPlotCoords.z);
      assert.ok(newStoreBuilding.routeWaypoints.length >= 2);
      assert.notDeepEqual(
        { x: layoutAfter.addPlotPlacement.x, z: layoutAfter.addPlotPlacement.z },
        nextPlotCoords
      );
    });
    it("renders thermal (58mm/80mm) and sheet (A5/A4) print HTML with matching @page sizes and zero dummy data", () => {
      const sampleSlip = {
        invoiceNumber: "SLIP-723298",
        date: "Dec 26, 2026",
        customerName: "sunrise omr",
        totalAmount: 160,
        paidAmount: 60,
        balanceDue: 100,
        items: [{ name: "Brownie", qty: 4, rate: 40, amount: 160, isReturn: false }],
      };

      const html57 = buildB2BPrintSlipHtml({ slip: sampleSlip, paperSize: "57x50mm", businessName: "Test Cafe" });
      assert.match(html57, /size:\s*57mm auto/);
      assert.match(html57, /Sunrise OMR/);
      assert.match(html57, /Paid on Delivery/);
      assert.match(html57, /Balance Due/);
      assert.doesNotMatch(html57, /royalbaker|Protechsoft|98765 43210|Rajiv Gandhi/i);

      const html57Mini = buildB2BPrintSlipHtml({ slip: sampleSlip, paperSize: "57x30mm", businessName: "Test Cafe" });
      assert.match(html57Mini, /size:\s*57mm auto/);

      const html80 = buildB2BPrintSlipHtml({ slip: sampleSlip, paperSize: "80x80mm", businessName: "Test Cafe" });
      assert.match(html80, /size:\s*80mm auto/);

      const html80Compact = buildB2BPrintSlipHtml({ slip: sampleSlip, paperSize: "80x50mm", businessName: "Test Cafe" });
      assert.match(html80Compact, /size:\s*80mm auto/);

      const htmlA5 = buildB2BPrintSlipHtml({ slip: sampleSlip, paperSize: "A5", businessName: "Test Cafe" });
      assert.match(htmlA5, /size:\s*A5 portrait/);
      assert.match(htmlA5, /AUTHORISED SIGNATORY/);

      const htmlA4 = buildB2BPrintSlipHtml({ slip: sampleSlip, paperSize: "A4", businessName: "Test Cafe" });
      assert.match(htmlA4, /size:\s*A4 portrait/);
      assert.match(htmlA4, /Total \(in words\)/);
      assert.doesNotMatch(htmlA4, /royalbaker|Protechsoft|98765 43210|Rajiv Gandhi/i);
    });

    it("carries forward previous unsettled due and shows UPI ID, GPay number & Store Phone across WhatsApp and print outputs", () => {
      const biz = {
        id: "biz-carry-1",
        name: "Sunrise Bakery",
        phone: "9840011223",
        gpay_number: "9840099887",
        upi_id: "sunrise@okaxis",
      };

      const { message } = generateWhatsAppSlipMessage({
        slip: {
          invoiceNumber: "SLIP-9001",
          date: "2026-12-26",
          customerName: "Sunrise OMR",
          customerPhone: "9876500001",
          totalAmount: 22,
          paidAmount: 0,
          balanceDue: 22,
          previousDue: 1156,
          status: "unpaid",
          items: [{ name: "Brownie", qty: 1, rate: 22, amount: 22 }],
        },
        business: biz,
      });

      assert.match(message, /Previous Unsettled Due:\* ₹1,156/);
      assert.match(message, /Total Payable Due: ₹1,178/);
      assert.match(message, /UPI ID:\* sunrise@okaxis/);
      assert.match(message, /GPay \/ UPI No:\* \+91 98400 99887/);
      assert.match(message, /Store Phone:\* \+91 98400 11223/);

      const reminderLines = buildWhatsAppPaymentLines({
        upiId: biz.upi_id,
        gpayNumber: biz.gpay_number,
        businessPhone: biz.phone,
      });
      assert.equal(reminderLines.length, 3);
      assert.match(reminderLines[0], /sunrise@okaxis/);
      assert.match(reminderLines[1], /98400 99887/);
      assert.match(reminderLines[2], /98400 11223/);

      // Return slip deducts against previous unsettled due
      const retWa = generateWhatsAppSlipMessage({
        slip: {
          invoiceNumber: "RET-9002",
          date: "2026-12-26",
          customerName: "Sunrise OMR",
          totalAmount: -156,
          previousDue: 1156,
          isReturn: true,
          items: [{ name: "Brownie", qty: 1, rate: 156, amount: -156, isReturn: true }],
        },
        business: biz,
        isReturn: true,
      });
      assert.match(retWa.message, /Previous Unsettled Due:\* ₹1,156/);
      assert.match(retWa.message, /Updated Balance Due: ₹1,000/);

      // Thermal & A4 print HTML include Previous Unsettled Due + UPI + GPay + Store Phone
      const carrySlip = {
        invoiceNumber: "SLIP-9001",
        date: "2026-12-26",
        customerName: "Sunrise OMR",
        totalAmount: 22,
        paidAmount: 0,
        balanceDue: 22,
        previousDue: 1156,
        status: "unpaid",
        items: [{ name: "Brownie", qty: 1, rate: 22, amount: 22 }],
      };

      const thermalHtml = buildB2BPrintSlipHtml({
        slip: carrySlip,
        paperSize: "57x50mm",
        businessName: biz.name,
        businessPhone: "+91 98400 11223",
        gpayNumber: "+91 98400 99887",
        upiId: biz.upi_id,
      });
      assert.match(thermalHtml, /Prev\. Unsettled Due/);
      assert.match(thermalHtml, /1,156/);
      assert.match(thermalHtml, /1,178/);
      assert.match(thermalHtml, /UPI:.*sunrise@okaxis/);
      assert.match(thermalHtml, /GPay:.*\+91 98400 99887/);
      assert.match(thermalHtml, /Ph:.*\+91 98400 11223/);

      const sheetHtml = buildB2BPrintSlipHtml({
        slip: carrySlip,
        paperSize: "A4",
        businessName: biz.name,
        businessPhone: "+91 98400 11223",
        gpayNumber: "+91 98400 99887",
        upiId: biz.upi_id,
      });
      assert.match(sheetHtml, /Previous Unsettled Due/);
      assert.match(sheetHtml, /Total Payable Due/);
      assert.match(sheetHtml, /1,178/);
      assert.match(sheetHtml, /Payment Details/);
      assert.match(sheetHtml, /sunrise@okaxis/);
      assert.match(sheetHtml, /\+91 98400 99887/);
      assert.match(sheetHtml, /\+91 98400 11223/);
    });
  });

  describe("7. Ledger Totals, Payment Allocation & Timezone-Safe Dates", () => {
    it("computeB2BLedgerTotals & getB2BSlipRemainingDue accurately account for partial payments and return credits", () => {
      const slips = [
        // ₹1000 slip with ₹600 partial payment -> ₹400 due
        { id: "s1", totalAmount: 1000, paidAmount: 600, balanceDue: 400, status: "pending" },
        // ₹500 fully settled slip -> ₹0 due
        { id: "s2", totalAmount: 500, paidAmount: 500, balanceDue: 0, status: "paid" },
        // -₹150 unsettled return credit -> reduces due by ₹150
        { id: "s3", totalAmount: -150, paidAmount: 0, balanceDue: -150, status: "unpaid", isReturn: true },
        // ₹0 1-for-1 replacement -> settled
        { id: "s4", totalAmount: 0, paidAmount: 0, balanceDue: 0, status: "paid" },
      ];

      assert.equal(getB2BSlipRemainingDue(slips[0]), 400);
      assert.equal(getB2BSlipRemainingDue(slips[1]), 0);
      assert.equal(getB2BSlipRemainingDue(slips[2]), -150);
      assert.equal(getB2BSlipRemainingDue(slips[3]), 0);

      const totals = computeB2BLedgerTotals(slips);
      assert.equal(totals.totalBilled, 1350); // 1000 + 500 - 150
      assert.equal(totals.unpaidDues, 250);   // 400 - 150
      assert.equal(totals.collectedAmount, 1100); // 1350 - 250 (= 600 + 500)
      assert.equal(totals.unpaidCount, 1);
      assert.equal(totals.paidCount, 2);
    });

    it("computeB2BPaymentAllocations ignores B2C channel rows, matches renamed clients by clientId, and avoids float drift", () => {
      const candidates = [
        // B2C row with same customer name must NEVER absorb a B2B payment
        { id: "b2c-1", channel: "b2c", client_name: "Sunrise Cafe", total_amount: 500, paid_amount: 0, balance_due: 500 },
        // Old slip recorded before client rename ("old name"), matched via client_id
        { id: "b2b-1", channel: "b2b", client_id: "store-42", client_name: "Old Cafe Name", total_amount: 100.1, paid_amount: 0, balance_due: 100.1 },
        // Newer slip under new name (camelCase UI shape)
        { id: "b2b-2", clientId: "store-42", customerName: "Sunrise Cafe", totalAmount: 200.2, paidAmount: 50, balanceDue: 150.2 },
      ];

      const allocs = computeB2BPaymentAllocations({
        slips: candidates,
        amount: 180.3,
        clientName: "Sunrise Cafe",
        clientId: "store-42",
      });

      assert.equal(allocs.length, 2);
      assert.deepEqual(
        allocs.map((a) => ({ id: a.id, amount: a.amount })),
        [
          { id: "b2b-1", amount: 100.1 },
          { id: "b2b-2", amount: 80.2 },
        ]
      );
    });

    it("toLocalIsoDate preserves calendar day on human-formatted dates and formatSlipDateWithTime renders time cleanly", () => {
      assert.equal(toLocalIsoDate("2026-12-27"), "2026-12-27");
      assert.equal(toLocalIsoDate("Dec 27, 2026"), "2026-12-27");

      // Date-only string omits time
      assert.equal(formatSlipTime({ date: "2026-12-27", created_at: "2026-12-27" }), "");
      assert.equal(formatSlipDateWithTime({ date: "2026-12-27" }), "27 Dec 2026");

      // Full ISO timestamp renders 12-hour time alongside date
      const withTime = formatSlipDateWithTime({
        date: "2026-12-27",
        createdAt: "2026-12-27T09:15:00.000Z",
      });
      assert.match(withTime, /^27 Dec 2026 · \d{1,2}:\d{2}\s?(AM|PM)$/i);
    });
  });
});
