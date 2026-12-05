import test from "node:test";
import assert from "node:assert/strict";
import {
  FIXED_PRESETS,
  parseReasonAndAmount,
  rankAdjustmentPresets,
  resolveSlot1Preset,
  upsertRankedPreset,
} from "../../lib/utils/timesheetPresets.ts";

test("FIXED_PRESETS keeps 3 fixed tiles per mode (4 total with dynamic Tile 1)", () => {
  assert.equal(FIXED_PRESETS.deduction.length, 3);
  assert.equal(FIXED_PRESETS.addition.length, 3);
  assert.deepEqual(
    FIXED_PRESETS.deduction.map((p) => p.label),
    ["Late ₹100", "Advance", "Shortage ₹100"]
  );
  assert.deepEqual(
    FIXED_PRESETS.addition.map((p) => p.label),
    ["Bonus ₹500", "Tip ₹100", "Extra Shift ₹300"]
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
  assert.equal(afterNew[0].reason, "Damage"); // count 2 > count 1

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
  assert.equal(afterSecondLate[0].reason, "Late"); // tie broken by newer lastDate
});

test("resolveSlot1Preset dynamically updates Tile 1 while skipping fixed Tiles 2-4", () => {
  const history = [
    { reason: "Late arrival", amount: 100, kind: "deduction", count: 10, lastDate: "2026-12-03" }, // fixed Slot 2
    { reason: "Late", amount: 50, kind: "deduction", count: 4, lastDate: "2026-12-03" },
    { reason: "Breakage", amount: 120, kind: "deduction", count: 2, lastDate: "2026-12-02" },
    { reason: "Festival Bonus", amount: 250, kind: "addition", count: 3, lastDate: "2026-12-03" },
  ];

  // 1. Default fallback when empty and no history
  const def = resolveSlot1Preset({ adjustmentKind: "deduction", adjReason: "", adjAmount: "" });
  assert.equal(def.label, "Late ₹50");
  assert.equal(def.isDynamic, false);

  // 2. Partial search matches most-used non-fixed history item (skips Late arrival ₹100 in Slot 2)
  const searched = resolveSlot1Preset({
    adjustmentKind: "deduction",
    adjReason: "lat",
    adjAmount: "",
    presetHistory: history,
  });
  assert.equal(searched.label, "Late ₹50");
  assert.equal(searched.isDynamic, true);

  // 3. Inline "Late 50" or separate Reason + Amount updates Tile 1 live
  const inlineTyped = resolveSlot1Preset({
    adjustmentKind: "deduction",
    adjReason: "Uniform 80",
    adjAmount: "",
    presetHistory: history,
  });
  assert.deepEqual(inlineTyped, {
    reason: "Uniform",
    amount: 80,
    label: "Uniform ₹80",
    isDynamic: true,
  });

  // 4. Empty inputs prefer latestPresetByKind (e.g. just submitted Late ₹50)
  const latest = resolveSlot1Preset({
    adjustmentKind: "deduction",
    adjReason: "",
    adjAmount: "",
    presetHistory: history,
    latestPresetByKind: { deduction: { reason: "Tea Fine", amount: 30 } },
  });
  assert.equal(latest.label, "Tea Fine ₹30");
  assert.equal(latest.isDynamic, false);

  // 5. Addition mode uses addition history
  const addTop = resolveSlot1Preset({
    adjustmentKind: "addition",
    adjReason: "",
    adjAmount: "",
    presetHistory: history,
  });
  assert.equal(addTop.label, "Festival Bonus ₹250");
});
