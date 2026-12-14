import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LOYALTY_CONFIG,
  aggregateCustomerMetrics,
  computeEarnedPoints,
  computeRedeemDiscountCents,
  normalizeCustomerPhone,
  normalizeLoyaltyConfig,
  sanitizeMobileInput,
  validateIndianMobile,
} from "../../lib/services/customerLoyaltyEngine.ts";
import {
  formatSequentialOrderNumber,
  formatTokenNumber,
  getISTDateKey,
} from "../../lib/services/posOrderSequence.ts";

test("Customer Directory & Loyalty Points Engine", async (t) => {
  await t.test("normalizes Indian 10-digit, +91, and 0-prefixed phone numbers identically", () => {
    assert.equal(normalizeCustomerPhone("8148321017"), "8148321017");
    assert.equal(normalizeCustomerPhone("+91 81483 21017"), "8148321017");
    assert.equal(normalizeCustomerPhone("918148321017"), "8148321017");
    assert.equal(normalizeCustomerPhone("08148321017"), "8148321017");
    assert.equal(normalizeCustomerPhone("   "), "");
  });

  await t.test("computes earned points and enforces redeem caps & min threshold", () => {
    const cfg = normalizeLoyaltyConfig({
      enabled: true,
      auto_earn: true,
      rupees_per_point: 10,
      rupee_value_per_point: 1,
      min_redeem_points: 10,
    });

    assert.equal(computeEarnedPoints(30, cfg), 3);
    assert.equal(computeEarnedPoints(99, cfg), 9);
    assert.equal(computeEarnedPoints(50, { ...cfg, auto_earn: false }), 0);

    // Below min_redeem_points => 0
    assert.deepEqual(
      computeRedeemDiscountCents({
        requestedPoints: 5,
        availableBalance: 5,
        subtotalCents: 10000,
        config: cfg,
      }),
      { pointsUsed: 0, discountCents: 0 }
    );

    // Cannot redeem more than bill subtotal
    assert.deepEqual(
      computeRedeemDiscountCents({
        requestedPoints: 100,
        availableBalance: 100,
        subtotalCents: 3000, // ₹30 bill
        config: cfg,
      }),
      { pointsUsed: 30, discountCents: 3000 }
    );
  });

  await t.test("aggregates saved customers and historical orders with timestamps & top items", () => {
    const list = aggregateCustomerMetrics({
      channel: "pos",
      savedCustomers: [
        {
          id: "cust-1",
          channel: "pos",
          phone: "8148321017",
          name: "Killivalavan",
          notes: "Regular",
          tags: [],
          points_balance: 25,
          lifetime_points_earned: 25,
          lifetime_points_redeemed: 0,
        },
      ],
      orders: [
        {
          id: "ord-1",
          customer_name: "killivalavan",
          customer_phone: "+91 81483 21017",
          total_rupees: 30,
          created_at: "2026-12-10T10:35:17.000Z",
          status: "completed",
          items: [{ name: "Plain tea", qty: 2 }],
        },
        {
          id: "ord-2",
          customer_name: "killivalavan",
          customer_phone: "8148321017",
          total_rupees: 60,
          created_at: "2026-12-10T12:15:00.000Z",
          status: "completed",
          items: [{ name: "Plain tea", qty: 4 }],
        },
        {
          id: "ord-3",
          customer_name: "Walk-in Guest",
          customer_phone: null,
          total_rupees: 20,
          created_at: "2026-12-10T13:00:00.000Z",
          status: "completed",
          items: [{ name: "Coffee", qty: 1 }],
        },
      ],
    });

    assert.equal(list.length, 1); // Walk-in Guest without phone excluded
    assert.equal(list[0].visit_count, 2);
    assert.equal(list[0].total_spend, 90);
    assert.equal(list[0].avg_bill, 45);
    assert.equal(list[0].points_balance, 25);
    assert.equal(list[0].last_visit_at, "2026-12-10T12:15:00.000Z");
    assert.deepEqual(list[0].top_items, [{ name: "Plain tea", qty: 6 }]);
    assert.equal(DEFAULT_LOYALTY_CONFIG.rupees_per_point, 10);
  });

  await t.test("validates Indian 10-digit mobile numbers and rejects invalid/random digits", () => {
    assert.deepEqual(validateIndianMobile("8148321017", { required: true }), {
      valid: true,
      normalized: "8148321017",
      error: null,
    });
    assert.equal(validateIndianMobile("+91 98765-43210", { required: true }).valid, true);
    assert.equal(validateIndianMobile("09876543210", { required: true }).normalized, "9876543210");
    assert.equal(validateIndianMobile("", { required: false }).valid, true);
    assert.equal(validateIndianMobile("", { required: true }).valid, false);
    assert.equal(validateIndianMobile("353454353453534").valid, false);
    assert.equal(validateIndianMobile("1234567890").valid, false);
    assert.equal(validateIndianMobile("98765").valid, false);
    assert.equal(sanitizeMobileInput("+91 98765-4321099"), "9876543210");
  });

  await t.test("formats daily-resetting Token # and Option B sequential Order #", () => {
    assert.equal(formatTokenNumber(1), "#01");
    assert.equal(formatTokenNumber(9), "#09");
    assert.equal(formatTokenNumber(12), "#12");
    assert.equal(formatTokenNumber(105), "#105");
    assert.equal(formatSequentialOrderNumber(1, "2026-12-14", "ORD"), "ORD-261214-001");
    assert.equal(formatSequentialOrderNumber(14, "2026-12-14", "ORD"), "ORD-261214-014");
    assert.equal(formatSequentialOrderNumber(3, "2026-12-14", "OFF"), "OFF-261214-003");
    assert.match(getISTDateKey(new Date("2026-12-14T18:45:00Z")), /^2026-12-15$/);
  });
});
