import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PRESETS,
  parseReasonAndAmount,
  rankAdjustmentPresets,
  resolvePresetTiles,
  upsertRankedPreset,
} from "../../lib/utils/timesheetPresets.ts";

test("DEFAULT_PRESETS provides 3 fallback tiles per mode", () => {
  assert.equal(DEFAULT_PRESETS.deduction.length, 3);
  assert.equal(DEFAULT_PRESETS.addition.length, 3);
  assert.deepEqual(
    DEFAULT_PRESETS.deduction.map((p) => p.label),
    ["Late ₹50", "Late ₹100", "Advance"]
  );
  assert.deepEqual(
    DEFAULT_PRESETS.addition.map((p) => p.label),
    ["Allowance ₹200", "Bonus ₹500", "Tip ₹100"]
  );
});

test("parseReasonAndAmount parses explicit amount and inline reason+amount", () => {
  assert.deepEqual(parseReasonAndAmount("Late 50", ""), { reason: "Late", amount: 50 });
  assert.deepEqual(parseReasonAndAmount("Shortage 25.5", ""), { reason: "Shortage", amount: 25.5 });
  assert.deepEqual(parseReasonAndAmount("Late arrival", "75"), { reason: "Late arrival", amount: 75 });
  assert.deepEqual(parseReasonAndAmount("Breakage", ""), { reason: "Breakage", amount: null });
  assert.deepEqual(parseReasonAndAmount("  ", "0"), { reason: "", amount: null });
});

test("rankAdjustmentPresets ignores system leave entries and ranks by count then recency", () => {
  const ranked = rankAdjustmentPresets([
    { reason: "leave", amount_cents: 50000, kind: "deduction", entry_date: "2026-12-03" },
    { reason: "Half Day", amount_cents: 25000, kind: "deduction", entry_date: "2026-12-03" },
    { reason: "Weekly Off", amount_cents: 0, kind: "deduction", entry_date: "2026-12-03" },
    { reason: "Late", amount_cents: 5000, kind: "deduction", entry_date: "2026-12-01" },
    { reason: "late", amount_cents: 5000, kind: "deduction", entry_date: "2026-12-02" },
    { reason: "Late", amount_cents: 5000, kind: "deduction", entry_date: "2026-12-03" },
    { reason: "Damage", amount_cents: 15000, kind: "deduction", entry_date: "2026-12-03" },
    { reason: "Bonus", amount_cents: 30000, kind: "addition", entry_date: "2026-12-02" },
  ]);

  assert.equal(ranked.length, 3);
  assert.deepEqual(ranked[0], {
    reason: "Late",
    amount: 50,
    kind: "deduction",
    count: 3,
    lastDate: "2026-12-03",
  });
  assert.equal(ranked[1].reason, "Damage");
  assert.equal(ranked[2].kind, "addition");
});

test("upsertRankedPreset increments existing preset count and inserts new presets", () => {
  const initial = [
    { reason: "Damage", amount: 150, kind: "deduction", count: 2, lastDate: "2026-12-01" },
  ];

  const afterNew = upsertRankedPreset(initial, {
    reason: "Late",
    amount: 50,
    kind: "deduction",
    dateKey: "2026-12-03",
  });
  assert.equal(afterNew.length, 2);
  assert.equal(afterNew[0].reason, "Damage");

  const afterSecondLate = upsertRankedPreset(afterNew, {
    reason: "late",
    amount: 50,
    kind: "deduction",
    dateKey: "2026-12-04",
  });
  assert.equal(afterSecondLate.length, 2);
  const late = afterSecondLate.find((p) => p.reason.toLowerCase() === "late");
  assert.equal(late?.count, 2);
  assert.equal(late?.lastDate, "2026-12-04");
  assert.equal(afterSecondLate[0].reason, "Late");
});

test("resolvePresetTiles populates 3 tiles from most-typed history with defaults fallback", () => {
  const fullHistory = [
    { reason: "Late", amount: 50, kind: "deduction", count: 12, lastDate: "2026-12-04" },
    { reason: "Uniform", amount: 150, kind: "deduction", count: 8, lastDate: "2026-12-03" },
    { reason: "Breakage", amount: 200, kind: "deduction", count: 5, lastDate: "2026-12-02" },
    { reason: "Cash Short", amount: 75, kind: "deduction", count: 3, lastDate: "2026-12-01" },
    { reason: "Festival Bonus", amount: 250, kind: "addition", count: 6, lastDate: "2026-12-03" },
    { reason: "Night Shift", amount: 180, kind: "addition", count: 4, lastDate: "2026-12-02" },
  ];

  // 1. Top 3 deduction tiles come from top 3 most-typed history
  const top3 = resolvePresetTiles({
    adjustmentKind: "deduction",
    adjReason: "",
    adjAmount: "",
    presetHistory: fullHistory,
  });
  assert.deepEqual(
    top3.map((t) => t.label),
    ["Late ₹50", "Uniform ₹150", "Breakage ₹200"]
  );
  assert.ok(top3.every((t) => t.isDynamic === false));

  // 2. Partial history (2 addition items) fills Tiles 1-2 from history and Tile 3 from non-duplicate defaults
  const partialAdd = resolvePresetTiles({
    adjustmentKind: "addition",
    adjReason: "",
    adjAmount: "",
    presetHistory: fullHistory,
  });
  assert.deepEqual(
    partialAdd.map((t) => t.label),
    ["Festival Bonus ₹250", "Night Shift ₹180", "Allowance ₹200"]
  );

  // 3. latestPresetByKind appears in Tile 1 and Tiles 2-3 fill with next top 2 without duplicates
  const withLatest = resolvePresetTiles({
    adjustmentKind: "deduction",
    adjReason: "",
    adjAmount: "",
    presetHistory: fullHistory,
    latestPresetByKind: { deduction: { reason: "Tea Fine", amount: 30 } },
  });
  assert.deepEqual(
    withLatest.map((t) => t.label),
    ["Tea Fine ₹30", "Late ₹50", "Uniform ₹150"]
  );

  // 4. Partial search surfaces matching history entries first (ranked by count) and fills up to 3
  const searched = resolvePresetTiles({
    adjustmentKind: "deduction",
    adjReason: "break",
    adjAmount: "",
    presetHistory: fullHistory,
  });
  assert.equal(searched[0].label, "Breakage ₹200");
  assert.equal(searched[0].isDynamic, true);
  assert.equal(searched.length, 3);
  assert.deepEqual(
    searched.map((t) => t.label),
    ["Breakage ₹200", "Late ₹50", "Uniform ₹150"]
  );

  // 5. Inline typing ("Uniform 80") puts live preview in Tile 1 and fills Tiles 2-3 cleanly without duplicates
  const inlineTyped = resolvePresetTiles({
    adjustmentKind: "deduction",
    adjReason: "Uniform 80",
    adjAmount: "",
    presetHistory: fullHistory,
  });
  assert.equal(inlineTyped[0].label, "Uniform ₹80");
  assert.equal(inlineTyped[0].isDynamic, true);
  assert.deepEqual(
    inlineTyped.map((t) => t.label),
    ["Uniform ₹80", "Uniform ₹150", "Late ₹50"]
  );
});
