import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMaterialRestock,
  computeRecipeUnitCost,
  computeSaleStockDeductions,
  computeWasteDeductions,
  convertInventoryQty,
  formatProductStockBadge,
  normalizeChannelRecipe,
  resolveProductInventoryMetrics,
  serializeRecipeIngredients,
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

  await t.test("recipe metadata detects shared ingredients, limiting material, and honest badge labels", () => {
    const materials = [
      {
        id: "mat-flour",
        channel: "b2b",
        name: "Maida Flour",
        kind: "ingredient",
        unit: "kg",
        cost_per_unit: 50,
        current_stock: 10,
        low_stock_level: 2,
        is_active: true,
      },
      {
        id: "mat-cocoa",
        channel: "b2b",
        name: "Cocoa",
        kind: "ingredient",
        unit: "kg",
        cost_per_unit: 400,
        current_stock: 1,
        low_stock_level: 2,
        is_active: true,
      },
      {
        id: "mat-sugar",
        channel: "b2b",
        name: "Sugar",
        kind: "ingredient",
        unit: "kg",
        cost_per_unit: 45,
        current_stock: 0,
        low_stock_level: 2,
        is_active: true,
      },
    ];

    const recipes = [
      {
        id: "rec-1",
        channel: "b2b",
        product_id: "p-test1",
        tracking_mode: "recipe",
        batch_yield: 1,
        ingredients: [{ material_id: "mat-flour", qty: 250, unit: "g" }],
      },
      {
        id: "rec-2",
        channel: "b2b",
        product_id: "p-brownie",
        tracking_mode: "recipe",
        batch_yield: 1,
        ingredients: [
          { material_id: "mat-flour", qty: 250, unit: "g" },
          { material_id: "mat-cocoa", qty: 50, unit: "g" },
        ],
      },
      {
        id: "rec-3",
        channel: "b2b",
        product_id: "p-cake",
        tracking_mode: "recipe",
        batch_yield: 1,
        ingredients: [{ material_id: "mat-sugar", qty: 100, unit: "g" }],
      },
    ];

    const test1Metrics = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: { id: "p-test1", name: "Test 1", unit: "Pcs" },
      materials,
      recipes,
    });
    assert.equal(test1Metrics.stockStatus, "ok");
    assert.equal(test1Metrics.availableUnits, 40);
    assert.equal(test1Metrics.sharedIngredientCount, 1);
    assert.equal(test1Metrics.limitingMaterialName, "Maida Flour");
    assert.equal(formatProductStockBadge(test1Metrics), "Recipe · Ready");
    assert.equal(formatProductStockBadge(test1Metrics, { compact: true }), "Ready");

    const brownieMetrics = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: { id: "p-brownie", name: "Brownie", unit: "Pcs" },
      materials,
      recipes,
    });
    assert.equal(brownieMetrics.stockStatus, "low");
    assert.equal(brownieMetrics.availableUnits, 20);
    assert.equal(brownieMetrics.limitingMaterialName, "Cocoa");
    assert.deepEqual(brownieMetrics.lowMaterials, ["Cocoa"]);
    assert.equal(formatProductStockBadge(brownieMetrics), "Recipe · Low: Cocoa");
    assert.equal(formatProductStockBadge(brownieMetrics, { compact: true }), "Low: Cocoa");

    const cakeMetrics = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: { id: "p-cake", name: "Cake", unit: "Pcs" },
      materials,
      recipes,
    });
    assert.equal(cakeMetrics.stockStatus, "out");
    assert.deepEqual(cakeMetrics.outMaterials, ["Sugar"]);
    assert.equal(formatProductStockBadge(cakeMetrics), "Recipe · Out: Sugar");
    assert.equal(formatProductStockBadge(cakeMetrics, { compact: true }), "Out: Sugar");

    // Ready stock formatting stays exact
    assert.equal(
      formatProductStockBadge({
        trackingMode: "ready_stock",
        stockStatus: "low",
        availableUnits: 3,
      }),
      "Stock: 3"
    );
    assert.equal(
      formatProductStockBadge(
        {
          trackingMode: "ready_stock",
          stockStatus: "out",
          availableUnits: 0,
        },
        { compact: true }
      ),
      "0 stock"
    );

    // Edge cases: multiple low/out materials (+N), low via availableUnits <= 5, missing material, none mode
    const multiLow = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: { id: "p-multi", name: "Multi", unit: "Pcs" },
      materials: [
        { ...materials[0], current_stock: 1, low_stock_level: 2 }, // Flour low
        { ...materials[1], current_stock: 1, low_stock_level: 2 }, // Cocoa low
      ],
      recipes: [
        {
          id: "rec-multi",
          channel: "b2b",
          product_id: "p-multi",
          tracking_mode: "recipe",
          batch_yield: 1,
          ingredients: [
            { material_id: "mat-flour", qty: 100, unit: "g" },
            { material_id: "mat-cocoa", qty: 50, unit: "g" },
          ],
        },
      ],
    });
    assert.equal(formatProductStockBadge(multiLow), "Recipe · Low: Maida Flour +1");
    assert.equal(formatProductStockBadge(multiLow, { compact: true }), "Low: Maida Flour +1");

    const lowByQtyOnly = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: { id: "p-few", name: "Few", unit: "Pcs" },
      materials: [{ ...materials[0], current_stock: 1, low_stock_level: 0.2 }],
      recipes: [
        {
          id: "rec-few",
          channel: "b2b",
          product_id: "p-few",
          tracking_mode: "recipe",
          batch_yield: 1,
          ingredients: [{ material_id: "mat-flour", qty: 250, unit: "g" }], // 1kg / 250g = 4 <= 5
        },
      ],
    });
    assert.equal(lowByQtyOnly.stockStatus, "low");
    assert.equal(lowByQtyOnly.availableUnits, 4);
    assert.equal(formatProductStockBadge(lowByQtyOnly), "Recipe · Low: Maida Flour");

    const missingMat = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: { id: "p-missing", name: "Missing", unit: "Pcs" },
      materials,
      recipes: [
        {
          id: "rec-missing",
          channel: "b2b",
          product_id: "p-missing",
          tracking_mode: "recipe",
          batch_yield: 1,
          ingredients: [{ material_id: "mat-deleted", qty: 100, unit: "g" }],
        },
      ],
    });
    assert.equal(missingMat.stockStatus, "out");
    assert.equal(missingMat.availableUnits, 0);
    assert.equal(formatProductStockBadge(missingMat), "Recipe · Out: Missing item");
    assert.equal(
      formatProductStockBadge({
        trackingMode: "none",
        stockStatus: "untracked",
        availableUnits: null,
      }),
      ""
    );
  });

  await t.test("supports pos channel recipe & ready_stock deduction with non-blocking clamping", () => {
    const posMaterials = [
      {
        id: "mat-pos-milk",
        channel: "pos",
        name: "Fresh Milk",
        kind: "ingredient",
        unit: "L",
        cost_per_unit: 60,
        current_stock: 1,
        low_stock_level: 0.5,
        is_active: true,
      },
      {
        id: "mat-pos-cup",
        channel: "pos",
        name: "250ml Paper Cup",
        kind: "packaging",
        unit: "pcs",
        cost_per_unit: 2,
        current_stock: 20,
        low_stock_level: 5,
        is_active: true,
      },
    ];
    const posRecipes = [
      {
        id: "rec-pos-chai",
        channel: "pos",
        product_id: "11111111-1111-1111-1111-111111111111",
        tracking_mode: "recipe",
        batch_yield: 1,
        ingredients: [
          { material_id: "mat-pos-milk", qty: 200, unit: "ml" },
          { material_id: "mat-pos-cup", qty: 1, unit: "pcs" },
        ],
      },
    ];
    const metrics = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: {
        id: "11111111-1111-1111-1111-111111111111",
        name: "Masala Chai",
        making_cost: 10,
        unit: "Cup",
      },
      materials: posMaterials,
      recipes: posRecipes,
    });
    assert.equal(metrics.trackingMode, "recipe");
    assert.equal(metrics.effectiveCost, 14); // 0.2L * 60 = 12 + 1 * 2 = 14
    assert.equal(metrics.availableUnits, 5); // 1L / 200ml = 5

    const { updatedMaterials } = computeSaleStockDeductions({
      materials: posMaterials,
      recipes: posRecipes,
      products: [{ id: "11111111-1111-1111-1111-111111111111", name: "Masala Chai", unit: "Cup" }],
      items: [{ product_id: "11111111-1111-1111-1111-111111111111", qty: 6 }],
    });
    const milkAfter = updatedMaterials.find((m) => m.id === "mat-pos-milk");
    const cupAfter = updatedMaterials.find((m) => m.id === "mat-pos-cup");
    assert.equal(milkAfter?.current_stock, 0); // clamped at 0, non-blocking
    assert.equal(cupAfter?.current_stock, 14);
  });

  await t.test("recipe extra_charges round-trip, divide by batch_yield, and never affect stock deduction", () => {
    const packed = serializeRecipeIngredients(
      [{ material_id: "mat-flour", qty: 500, unit: "g" }],
      [
        { label: "Gas", amount: 20 },
        { label: "Labour", amount: 30 },
        { label: "   ", amount: 15 },
      ]
    );
    assert.equal(packed.length, 3);

    const normalized = normalizeChannelRecipe(
      {
        id: "rec-extra",
        product_id: "bp-cake",
        tracking_mode: "recipe",
        batch_yield: 10,
        ingredients: packed,
      },
      "b2b"
    );
    assert.equal(normalized.ingredients.length, 1);
    assert.deepEqual(normalized.extra_charges, [
      { label: "Gas", amount: 20 },
      { label: "Labour", amount: 30 },
    ]);

    const materials = [
      {
        id: "mat-flour",
        channel: "b2b",
        name: "Flour",
        kind: "ingredient",
        unit: "kg",
        cost_per_unit: 60,
        current_stock: 5,
        low_stock_level: 1,
        is_active: true,
      },
    ];
    // 500g flour (₹30) + Gas (₹20) + Labour (₹30) = ₹80 / 10 batch_yield = ₹8/unit
    const unitCost = computeRecipeUnitCost(normalized, new Map(materials.map((m) => [m.id, m])));
    assert.equal(unitCost, 8);

    const metrics = resolveProductInventoryMetrics({
      inventoryEnabled: true,
      product: { id: "bp-cake", name: "Cake", making_cost: 0, unit: "Pcs" },
      materials,
      recipes: [normalized],
    });
    assert.equal(metrics.effectiveCost, 8);
    assert.equal(metrics.stockStatus, "ok");
    assert.deepEqual(metrics.outMaterials, []);

    const { updatedMaterials } = computeSaleStockDeductions({
      materials,
      recipes: [normalized],
      products: [{ id: "bp-cake", name: "Cake", unit: "Pcs" }],
      items: [{ product_id: "bp-cake", qty: 4 }],
    });
    // 4 / 10 of 0.5kg = 0.2kg deducted -> 4.8kg remaining
    assert.equal(updatedMaterials[0].current_stock, 4.8);
  });
});
