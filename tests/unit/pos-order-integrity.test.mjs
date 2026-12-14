import test from "node:test";
import assert from "node:assert/strict";
import {
  computeVerifiedOrderTotals,
  extractMissingColumnFromPgrstError,
  isOrderCancelled,
  validatePaymentSplit,
} from "../../lib/services/posOrderIntegrity.ts";

test("POS Order Integrity & Security", async (t) => {
  await t.test("isOrderCancelled recognizes both canonical 'cancelled' and legacy 'canceled'", () => {
    assert.equal(isOrderCancelled("cancelled"), true);
    assert.equal(isOrderCancelled("CANCELLED"), true);
    assert.equal(isOrderCancelled("canceled"), true);
    assert.equal(isOrderCancelled("CANCELED"), true);
    assert.equal(isOrderCancelled("completed"), false);
    assert.equal(isOrderCancelled(null), false);
  });

  await t.test("computeVerifiedOrderTotals enforces catalog prices and staff discount cap", () => {
    const catalog = new Map([
      ["p1", 10000], // ₹100
      ["p2", 5000], // ₹50
    ]);

    const ok = computeVerifiedOrderTotals({
      catalogPriceById: catalog,
      items: [
        { product_id: "p1", qty: 2 },
        { product_id: "p2", qty: 1 },
      ],
      applyGst: true,
      loyaltyDiscountCents: 1000,
      manualDiscountCents: 2000, // ₹20 out of ₹250 = 8% (within 10% staff cap)
      maxStaffDiscountPct: 10,
      isAdmin: false,
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.subtotalCents, 25000);
    assert.equal(ok.taxCents, 1250);
    assert.equal(ok.totalDiscountCents, 3000);
    assert.equal(ok.totalCents, 23250);

    const blockedStaff = computeVerifiedOrderTotals({
      catalogPriceById: catalog,
      items: [{ product_id: "p1", qty: 1 }],
      applyGst: false,
      manualDiscountCents: 2500, // 25% > 10% staff cap
      maxStaffDiscountPct: 10,
      isAdmin: false,
    });
    assert.equal(blockedStaff.valid, false);

    const allowedAdmin = computeVerifiedOrderTotals({
      catalogPriceById: catalog,
      items: [{ product_id: "p1", qty: 1 }],
      applyGst: false,
      manualDiscountCents: 2500,
      maxStaffDiscountPct: 10,
      isAdmin: true,
    });
    assert.equal(allowedAdmin.valid, true);
    assert.equal(allowedAdmin.totalCents, 7500);
  });

  await t.test("validatePaymentSplit enforces exact Cash + UPI sum and non-negative values", () => {
    assert.equal(validatePaymentSplit({ totalCents: 15000, cashCents: 5000, upiCents: 10000 }).valid, true);
    assert.equal(validatePaymentSplit({ totalCents: 15000, cashCents: 5000, upiCents: 9000 }).valid, false);
    assert.equal(validatePaymentSplit({ totalCents: 15000, cashCents: -100, upiCents: 15100 }).valid, false);
  });

  await t.test("extractMissingColumnFromPgrstError parses PostgREST schema cache errors", () => {
    assert.equal(
      extractMissingColumnFromPgrstError({
        code: "PGRST204",
        message: "Could not find the 'order_type' column of 'orders' in the schema cache",
      }),
      "order_type"
    );
    assert.equal(
      extractMissingColumnFromPgrstError({
        code: "PGRST204",
        message: "Could not find the 'customer_id' column of 'orders' in the schema cache",
      }),
      "customer_id"
    );
    assert.equal(extractMissingColumnFromPgrstError({ code: "42501", message: "permission denied" }), null);
  });
});
