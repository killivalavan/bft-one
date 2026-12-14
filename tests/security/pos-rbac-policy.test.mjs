import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isAdminOnlyPath } from "../../lib/auth/adminAccess.ts";
import { redactCost, redactMaterials, redactProducts } from "../../lib/auth/financialRedaction.ts";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Strict POS / B2B / B2C RBAC & Financial Redaction Policy", () => {
  it("1. blocks all profit, pricing, customer loyalty, and admin routes for regular users", () => {
    const blocked = [
      "/admin",
      "/admin/store",
      "/daily-sales",
      "/products",
      "/customers",
      "/inventory",
      "/invoices",
      "/smart-import",
      "/b2b/products",
      "/b2b/customers",
      "/b2b/reports",
      "/b2b/expenses",
      "/b2b/users",
      "/b2b/store",
      "/b2c/customers",
      "/b2c/products",
      "/b2c/money",
    ];
    for (const p of blocked) {
      assert.equal(isAdminOnlyPath(p), true, `Expected ${p} to be admin-only`);
    }

    const allowedForStaff = ["/billing", "/b2b/dispatch", "/b2c/sell", "/"];
    for (const p of allowedForStaff) {
      assert.equal(isAdminOnlyPath(p), false, `Expected ${p} to remain accessible to staff`);
    }
  });

  it("2. strips all cost, margin, and profit fields from products, materials, and recipes", () => {
    const [safeProduct] = redactProducts([
      {
        id: "p1",
        name: "Masala Tea",
        selling_price: 20,
        making_cost: 6,
        unit_profit: 14,
        profit_margin_pct: 70,
      },
    ]);
    assert.equal(safeProduct.name, "Masala Tea");
    assert.equal(safeProduct.selling_price, 20);
    assert.equal("making_cost" in safeProduct, false);
    assert.equal("unit_profit" in safeProduct, false);
    assert.equal("profit_margin_pct" in safeProduct, false);

    const [safeMaterial] = redactMaterials([
      {
        id: "m1",
        name: "Milk",
        current_stock: 10,
        cost_per_unit: 55,
        purchase_cost: 550,
        bill_amount: 550,
        restock_history: [{ cost: 550 }],
        bills: [{ total: 550 }],
      },
    ]);
    assert.equal(safeMaterial.current_stock, 10);
    for (const key of ["cost_per_unit", "purchase_cost", "bill_amount", "restock_history", "bills"]) {
      assert.equal(key in safeMaterial, false, `Expected ${key} to be stripped`);
    }

    const safeRecipe = redactCost({ id: "r1", product_id: "p1", cost: 12, total_cost: 12, profit: 8 });
    assert.equal("cost" in safeRecipe, false);
    assert.equal("total_cost" in safeRecipe, false);
    assert.equal("profit" in safeRecipe, false);
  });

  it("3. enforces requireAdmin / permission gates on all POS management & loyalty APIs", () => {
    const adminOnlyRoutes = [
      "app/api/pos/products/bulk-import/route.ts",
      "app/api/pos/menu-scan/route.ts",
      "app/api/pos/categories/route.ts",
      "app/api/pos/customers/route.ts",
      "app/api/business/profile/route.ts",
    ];
    for (const file of adminOnlyRoutes) {
      const src = readRepoFile(file);
      assert.match(src, /requireAdmin:\s*true/, `${file} must require admin`);
    }

    const posProductsSrc = readRepoFile("app/api/pos/products/route.ts");
    assert.match(posProductsSrc, /requireAdmin:\s*true/);
    assert.match(posProductsSrc, /redactProducts/);
    assert.match(posProductsSrc, /include_inactive"\) === "1" && isAdmin/);

    const cancelSrc = readRepoFile("app/api/orders/cancel/route.ts");
    assert.match(cancelSrc, /orders:cancel/);

    const chanInvSrc = readRepoFile("app/api/channel-inventory/route.ts");
    assert.match(chanInvSrc, /wasteLogs:\s*isAdmin\s*\?\s*snapshot\.wasteLogs\s*:\s*\[\]/);
    assert.match(chanInvSrc, /redactMaterials/);

    const lookupSrc = readRepoFile("app/api/pos/customers/lookup/route.ts");
    assert.match(lookupSrc, /\.\.\.\(isAdmin \? \{ points_balance:/);
    assert.match(lookupSrc, /\.\.\.\(isAdmin \? \{ loyaltyConfig \} : \{\}\)/);

    const completeSrc = readRepoFile("app/api/pos/orders/complete/route.ts");
    assert.match(completeSrc, /const redeemPoints = isAdmin && Boolean\(body\.redeem_points\)/);
    assert.match(completeSrc, /points_earned:\s*isAdmin\s*\?\s*appliedEarned\s*:\s*0/);
  });

  it("4. marks customer, menu, and sales sidebar items as adminOnly", () => {
    const sidebarSrc = readRepoFile("components/admin-dashboard/AdminSidebar.tsx");
    for (const id of ["daily-sales", "pos-customers", "b2c-customers"]) {
      const blockMatch = sidebarSrc.match(new RegExp(`id:\\s*"${id}"[\\s\\S]{0,250}`));
      assert.ok(blockMatch, `Sidebar item ${id} should exist`);
      assert.match(blockMatch[0], /adminOnly:\s*true/, `Sidebar item ${id} must have adminOnly: true`);
    }
  });
});
