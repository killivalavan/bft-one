import test from "node:test";
import assert from "node:assert/strict";
import {
  diffExtractedMenuWithCatalog,
  parseMenuFromPlainText,
  sanitizeExtractedMenuItems,
  suggestCategoryEmoji,
} from "../../lib/services/menuImageParser.ts";

test("Menu Image Parser & Catalog Diff", async (t) => {
  await t.test("sanitizes, coerces currency strings, and deduplicates extracted items", () => {
    const items = sanitizeExtractedMenuItems([
      { name: "Masala Chai", price: "₹20", category: "Tea", unit_label: "Cup" },
      { name: "Masala Chai", price: 25, category: "Tea", unit_label: "Cup" }, // duplicate
      { name: "X", price: 10 }, // too short
      { name: "Bad Price", price: -5 },
      { name: "Cold Coffee", price: 70, category: "Coffee", unit_label: "350 ml" },
    ]);
    assert.equal(items.length, 2);
    assert.equal(items[0].price, 20);
    assert.equal(items[1].unit_label, "350 ml");
  });

  await t.test("parses plain text menu with categories and prices", () => {
    const text = `
=== TEA ===
Plain Tea - ₹15
Masala Chai 20
Snacks:
Samosa - Rs. 15
`;
    const items = parseMenuFromPlainText(text);
    assert.equal(items.length, 3);
    assert.equal(items[0].category, "TEA");
    assert.equal(items[1].price, 20);
    assert.equal(items[2].category, "Snacks");
  });

  await t.test("diffs extracted items against existing catalog (new, price_update, unchanged)", () => {
    const reviewed = diffExtractedMenuWithCatalog(
      [
        { name: "Plain Tea", price: 20, category: "Tea", unit_label: "Pcs", subtitle: "" },
        { name: "Masala Chai", price: 25, category: "Tea", unit_label: "Pcs", subtitle: "" },
        { name: "Bun Maska", price: 35, category: "Snacks", unit_label: "Pcs", subtitle: "" },
      ],
      [
        { id: "p1", name: "Plain Tea", selling_price: 15 },
        { id: "p2", name: "Masala Chai", selling_price: 25 },
      ]
    );
    assert.equal(reviewed[0].status, "price_update");
    assert.equal(reviewed[0].oldPrice, 15);
    assert.equal(reviewed[0].selected, true);
    assert.equal(reviewed[1].status, "unchanged");
    assert.equal(reviewed[1].selected, false);
    assert.equal(reviewed[2].status, "new");
    assert.equal(reviewed[2].selected, true);
    assert.equal(suggestCategoryEmoji("Cold Coffee"), "☕");
  });
});
