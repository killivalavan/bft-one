import test from "node:test";
import assert from "node:assert/strict";
import { redactCost, redactMaterials, redactProducts } from "../lib/auth/financialRedaction.ts";

test("redactCost strips all cost/profit fields including nested b2c_meta", () => {
  const input = {
    id: "prod-1",
    name: "Croissant",
    selling_price: 80,
    rate: 80,
    making_cost: 34,
    unit_profit: 46,
    profit_margin_pct: 57.5,
    cost_per_unit: 34,
    unit_cost: 34,
    total_cost: 340,
    cost: 34,
    profit: 46,
    cost_loss: 100,
    has_verified_cost: true,
    purchase_cost: 30,
    bill_amount: 500,
    ready_cost: 34,
    extra_charges: [{ label: "Labour", amount: 50 }],
    b2c_meta: {
      is_returnable_container: true,
      making_cost: 15,
      unit_cost: 15,
    },
  };

  const out = redactCost(input);
  assert.equal(out.id, "prod-1");
  assert.equal(out.name, "Croissant");
  assert.equal(out.selling_price, 80);
  assert.equal(out.rate, 80);
  assert.equal("making_cost" in out, false);
  assert.equal("unit_profit" in out, false);
  assert.equal("profit_margin_pct" in out, false);
  assert.equal("cost_per_unit" in out, false);
  assert.equal("unit_cost" in out, false);
  assert.equal("total_cost" in out, false);
  assert.equal("cost" in out, false);
  assert.equal("profit" in out, false);
  assert.equal("cost_loss" in out, false);
  assert.equal("has_verified_cost" in out, false);
  assert.equal("purchase_cost" in out, false);
  assert.equal("bill_amount" in out, false);
  assert.equal("ready_cost" in out, false);
  assert.equal("extra_charges" in out, false);
  assert.equal(out.b2c_meta.is_returnable_container, true);
  assert.equal("making_cost" in out.b2c_meta, false);
  assert.equal("unit_cost" in out.b2c_meta, false);
});

test("redactProducts and redactMaterials preserve stock and strip costs & bills", () => {
  const prods = redactProducts([{ id: "p1", name: "Bun", selling_price: 20, making_cost: 8 }]);
  assert.equal(prods[0].selling_price, 20);
  assert.equal("making_cost" in prods[0], false);

  const mats = redactMaterials([
    {
      id: "m1",
      name: "Flour",
      current_stock: 12,
      low_stock_level: 5,
      cost_per_unit: 45,
      restock_history: [{ bill: 900 }],
      bills: [{ amount: 900 }],
    },
  ]);
  assert.equal(mats[0].current_stock, 12);
  assert.equal(mats[0].low_stock_level, 5);
  assert.equal("cost_per_unit" in mats[0], false);
  assert.equal("restock_history" in mats[0], false);
  assert.equal("bills" in mats[0], false);
});
