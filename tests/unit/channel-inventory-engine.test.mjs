import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMaterialRestock,
  computeRecipeUnitCost,
  computeSaleStockDeductions,
  computeWasteDeductions,
  convertInventoryQty,
  resolveProductInventoryMetrics,
} from "../../lib/services/channelInventoryEngine.ts";
import { computeB2CPeriodAnalytics } from "../../lib/services/b2cAnalytics.ts";

test("Channel Inventory Engine & B2C Profit Toggle Isolation", async (t) => {
  await t.test("toggle OFF preserves manual making_cost and untracked status", () => {
    const metrics = resolveProductInventoryMetrics({
      inventoryEnabled: false,
      product: { id: "bp-1", name: "Brownie", making_cost: 20, unit: "Pcs" },
      materials: [
        {
          id: "mat-flour",
          channel: "b2b",
          name: "Maida Flour",
          kind: "ingredient",
          unit: "kg",
          cost_per_unit: 50,
          current_stock: 0,
          low_stock_level: 5,
          is_active: true,
        },
      ],
      recipes: [
        {
          id: "rec-1",
          channel: "b2b",
          product_id: "bp-1",
          tracking_mode: "recipe",
          batch_yield: 1,
          ingredients: [{ material_id: "mat-flour", qty: 200, unit: "g" }],
        },
      ],
    });

    assert.equal(metrics.effectiveCost, 20);
    assert.equal(metrics.source, "manual");
    assert.equal(metrics.availableUnits, null);
    assert.equal(metrics.stockStatus, "untracked");
  });

  await t.test("converts kg <-> g and L <-> ml and computes batch_yield recipe cost", () => {
    assert.equal(convertInventoryQty(500, "g", "kg"), 0.5);
    assert.equal(convertInventoryQty(250, "ml", "L"), 0.25);

    const materialsById = new Map([
      [
        "mat-flour",
        {
          id: "mat-flour",
          channel: "b2b",
          name: "Flour",
          kind: "ingredient",
          unit: "kg",
          cost_per_unit: 60,
          current_stock: 10,
          low_stock_level: 2,
          is_active: true,
        },
      ],
      [
        "mat-milk",
        {
          id: "mat-milk",
          channel: "b2b",
          name: "Milk",
          kind: "ingredient",
          unit: "L",
          cost_per_unit: 80,
          current_stock: 5,
          low_stock_level: 1,
          is_active: true,
        },
      ],
    ]);

    // 1 batch makes 20 pieces: 500g flour (₹30) + 500ml milk (₹40) = ₹70 / 20 = ₹3.50/pc
    const unitCost = computeRecipeUnitCost(
      {
        batch_yield: 20,
        ingredients: [
          { material_id: "mat-flour", qty: 500, unit: "g" },
          { material_id: "mat-milk", qty: 500, unit: "ml" },
        ],
      },
      materialsById
    );
    assert.equal(unitCost, 3.5);
  });

  await t.test("non-blocking sale deduction clamps stock at 0 and isolates ready_stock", () => {
    const materials = [
      {
        id: "mat-flour",
        channel: "b2b",
        name: "Maida Flour",
        kind: "ingredient",
        unit: "kg",
        cost_per_unit: 50,
        current_stock: 0.3,
        low_stock_level: 1,
        is_active: true,
      },
      {
        id: "ready-can",
        channel: "b2c",
        name: "20L Water Can",
        kind: "ready_item",
        unit: "Can",
        cost_per_unit: 15,
        current_stock: 10,
        low_stock_level: 3,
        linked_product_id: "b2c-can",
        is_active: true,
      },
    ];
    const recipes = [
      {
        id: "rec-b2b",
        channel: "b2b",
        product_id: "bp-1",
        tracking_mode: "recipe",
        batch_yield: 1,
        ingredients: [{ material_id: "mat-flour", qty: 200, unit: "g" }],
      },
      {
        id: "rec-b2c",
        channel: "b2c",
        product_id: "b2c-can",
        tracking_mode: "ready_stock",
        batch_yield: 1,
        ingredients: [],
      },
    ];
    const products = [
      { id: "bp-1", name: "Brownie", making_cost: 20, unit: "Pcs" },
      { id: "b2c-can", name: "20L Water Can", making_cost: 12, unit: "Can" },
    ];

    // Selling 5 brownies needs 1.0 kg flour, only 0.3 kg in stock -> clamps cleanly at 0
    const resB2B = computeSaleStockDeductions({
      materials: materials.filter((m) => m.channel === "b2b"),
      recipes: recipes.filter((r) => r.channel === "b2b"),
      products: [products[0]],
      items: [{ product_id: "bp-1", name: "Brownie", qty: 5 }],
    });
    assert.equal(resB2B.updatedMaterials[0].current_stock, 0);

    // Selling 3 water cans deducts 3 from 10 -> 7
    const resB2C = computeSaleStockDeductions({
      materials: materials.filter((m) => m.channel === "b2c"),
      recipes: recipes.filter((r) => r.channel === "b2c"),
      products: [products[1]],
      items: [{ product_id: "b2c-can", name: "20L Water Can", qty: 3 }],
    });
    assert.equal(resB2C.updatedMaterials[0].current_stock, 7);
  });

  await t.test("weighted-average restock and wastage deduction update cost and netProfit", () => {
    const restocked = applyMaterialRestock({
      material: {
        id: "mat-sugar",
        channel: "b2b",
        name: "Sugar",
        kind: "ingredient",
        unit: "kg",
        cost_per_unit: 40,
        current_stock: 10,
        low_stock_level: 2,
        is_active: true,
      },
      addedQty: 10,
      totalBillPaid: 500, // ₹50/kg incoming -> avg ₹45/kg across 20kg
    });
    assert.equal(restocked.current_stock, 20);
    assert.equal(restocked.cost_per_unit, 45);

    const waste = computeWasteDeductions({
      materials: [restocked],
      recipes: [],
      products: [],
      targetType: "material",
      targetId: "mat-sugar",
      quantity: 2,
    });
    assert.equal(waste.updatedMaterials[0].current_stock, 18);
    assert.equal(waste.costLoss, 90);

    const baseAnalytics = computeB2CPeriodAnalytics({
      deliveries: [
        {
          id: "d1",
          slip_number: "B2C-1",
          date: "2026-12-02",
          client_id: "c1",
          client_name: "Asha",
          client_phone: "9876543210",
          client_address: "",
          items: [{ product_id: "p1", name: "20L Water Can", qty: 5, rate: 40, amount: 200 }],
          total_amount: 200,
          paid_amount: 200,
          balance_due: 0,
          status: "paid",
          b2c_meta: {
            containers_delivered: 5,
            containers_returned: 5,
            paid_via_wallet: 0,
            payment_mode: "cash",
          },
        },
      ],
      payments: [],
      expenses: [],
      products: [
        {
          id: "p1",
          name: "20L Water Can",
          category: "Returnable",
          selling_price: 40,
          making_cost: 12,
          unit: "Can",
          is_active: true,
          b2c_meta: { is_returnable_container: true, container_label: "Can", default_deposit: 0 },
        },
      ],
      customers: [],
      range: { startDate: "2026-12-01", endDate: "2026-12-31", label: "Dec 2026" },
      mode: "month",
    });
    // Without inventory: 5 * (40 - 12) = 140
    assert.equal(baseAnalytics.netProfit, 140);
    assert.equal(baseAnalytics.totalWastageLoss, 0);

    const invAnalytics = computeB2CPeriodAnalytics({
      deliveries: [
        {
          id: "d1",
          slip_number: "B2C-1",
          date: "2026-12-02",
          client_id: "c1",
          client_name: "Asha",
          client_phone: "9876543210",
          client_address: "",
          items: [{ product_id: "p1", name: "20L Water Can", qty: 5, rate: 40, amount: 200 }],
          total_amount: 200,
          paid_amount: 200,
          balance_due: 0,
          status: "paid",
          b2c_meta: {
            containers_delivered: 5,
            containers_returned: 5,
            paid_via_wallet: 0,
            payment_mode: "cash",
          },
        },
      ],
      payments: [],
      expenses: [],
      products: [
        {
          id: "p1",
          name: "20L Water Can",
          category: "Returnable",
          selling_price: 40,
          making_cost: 12,
          unit: "Can",
          is_active: true,
          b2c_meta: { is_returnable_container: true, container_label: "Can", default_deposit: 0 },
        },
      ],
      customers: [],
      range: { startDate: "2026-12-01", endDate: "2026-12-31", label: "Dec 2026" },
      mode: "month",
      costOverridesByProductId: { p1: 15 },
      wasteLogs: [{ date: "2026-12-02", cost_loss: 30 }],
    });
    // With inventory: 200 - (5 * 15) - 30 = 95, cash flow in hand stays 200
    assert.equal(invAnalytics.grossProfit, 125);
    assert.equal(invAnalytics.totalWastageLoss, 30);
    assert.equal(invAnalytics.netProfit, 95);
    assert.equal(invAnalytics.netCashFlowInHand, 200);
  });
});
