import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDailyRunSheet,
  calculateNextEmptyJars,
  computeCustomerKhataMap,
  isCustomerScheduledForDate,
  normalizeB2CCustomer,
  normalizeB2CDelivery,
  normalizeB2CProduct,
  resolveB2CContainerLabel,
  settleDeliveryWithWallet,
} from "../lib/services/b2cEngine.ts";
import {
  buildB2CWhatsAppUrl,
  generateB2CDeliveryWhatsApp,
  generateB2CKhataReminderWhatsApp,
} from "../lib/utils/b2cWhatsapp.ts";

test("calculateNextEmptyJars tracks delivered vs returned and never goes negative", () => {
  assert.equal(calculateNextEmptyJars(2, 2, 1), 3);
  assert.equal(calculateNextEmptyJars(1, 0, 3), 0);
  assert.equal(calculateNextEmptyJars(0, 2, 2), 0);
});

test("settleDeliveryWithWallet settles cash/upi immediately and auto-deducts advance wallet for khata/wallet", () => {
  const cash = settleDeliveryWithWallet({
    totalAmount: 80,
    paymentMode: "cash",
    currentWalletBalance: 500,
  });
  assert.equal(cash.status, "paid");
  assert.equal(cash.paidAmount, 80);
  assert.equal(cash.balanceDue, 0);
  assert.equal(cash.nextWalletBalance, 500);

  const partialWallet = settleDeliveryWithWallet({
    totalAmount: 120,
    paymentMode: "wallet",
    currentWalletBalance: 50,
  });
  assert.equal(partialWallet.status, "unpaid");
  assert.equal(partialWallet.paidViaWallet, 50);
  assert.equal(partialWallet.balanceDue, 70);
  assert.equal(partialWallet.nextWalletBalance, 0);

  const fullWallet = settleDeliveryWithWallet({
    totalAmount: 80,
    paymentMode: "khata",
    currentWalletBalance: 200,
  });
  assert.equal(fullWallet.status, "paid");
  assert.equal(fullWallet.paidViaWallet, 80);
  assert.equal(fullWallet.balanceDue, 0);
  assert.equal(fullWallet.nextWalletBalance, 120);
});

test("isCustomerScheduledForDate handles daily, weekdays, alternate, and paused schedules", () => {
  const dailyCust = normalizeB2CCustomer({
    id: "c1",
    name: "Priya",
    b2c_meta: { schedule_type: "daily", is_paused: false },
  });
  assert.equal(isCustomerScheduledForDate(dailyCust, "2026-11-25"), true);

  const pausedCust = normalizeB2CCustomer({
    id: "c2",
    name: "Karthik",
    b2c_meta: { schedule_type: "daily", is_paused: true },
  });
  assert.equal(isCustomerScheduledForDate(pausedCust, "2026-11-25"), false);

  const weekdayCust = normalizeB2CCustomer({
    id: "c3",
    name: "Office Tiffin",
    b2c_meta: { schedule_type: "weekdays", is_paused: false },
  });
  // 2026-11-25 is Wednesday; 2026-11-28 is Saturday
  assert.equal(isCustomerScheduledForDate(weekdayCust, "2026-11-25"), true);
  assert.equal(isCustomerScheduledForDate(weekdayCust, "2026-11-28"), false);

  const altCust = normalizeB2CCustomer({
    id: "c4",
    name: "Alternate Water",
    b2c_meta: { schedule_type: "alternate", anchor_date: "2026-11-25", is_paused: false },
  });
  assert.equal(isCustomerScheduledForDate(altCust, "2026-11-25"), true);
  assert.equal(isCustomerScheduledForDate(altCust, "2026-11-26"), false);
  assert.equal(isCustomerScheduledForDate(altCust, "2026-11-27"), true);
});

test("buildDailyRunSheet sorts pending drops before completed drops and computeCustomerKhataMap sums unpaid balances", () => {
  const c1 = normalizeB2CCustomer({
    id: "c1",
    name: "Asha",
    b2c_meta: { area_zone: "Tower A", flat_no: "A-101", schedule_type: "daily" },
  });
  const c2 = normalizeB2CCustomer({
    id: "c2",
    name: "Bala",
    b2c_meta: { area_zone: "Tower B", flat_no: "B-202", schedule_type: "daily" },
  });
  const del1 = normalizeB2CDelivery({
    id: "d1",
    date: "2026-11-25",
    client_id: "c1",
    client_name: "Asha",
    total_amount: 80,
    paid_amount: 0,
    balance_due: 80,
    status: "unpaid",
    items: [{ name: "20L Water Can", qty: 2, rate: 40, amount: 80 }],
  });

  const sheet = buildDailyRunSheet([c1, c2], [del1], "2026-11-25");
  assert.equal(sheet.length, 2);
  assert.equal(sheet[0].customer.id, "c2");
  assert.equal(sheet[0].deliveredToday, false);
  assert.equal(sheet[1].customer.id, "c1");
  assert.equal(sheet[1].deliveredToday, true);

  const khata = computeCustomerKhataMap([del1]);
  assert.equal(khata["c1"], 80);
});

test("generateB2CDeliveryWhatsApp & Reminder build valid WhatsApp links with UPI & Empty Can counts", () => {
  const cust = normalizeB2CCustomer({
    id: "c1",
    name: "Priya",
    phone: "9876543210",
    b2c_meta: { flat_no: "B-402", empty_jars_held: 2, wallet_balance: 120 },
  });
  const delivery = normalizeB2CDelivery({
    id: "d1",
    date: "2026-11-25",
    client_id: "c1",
    client_name: "Priya",
    client_phone: "9876543210",
    total_amount: 80,
    paid_amount: 0,
    balance_due: 80,
    status: "unpaid",
    items: [{ name: "20L Water Can", qty: 2, rate: 40, amount: 80 }],
    b2c_meta: { containers_delivered: 2, containers_returned: 1, payment_mode: "khata" },
  });

  const slip = generateB2CDeliveryWhatsApp({
    delivery,
    customer: cust,
    totalPendingKhata: 160,
    business: { name: "AquaPure Water", upi_id: "aquapure@okaxis", phone: "9988776655" },
    containerLabel: "Can",
  });
  assert.ok(slip.waUrl.startsWith("https://api.whatsapp.com/send?phone=919876543210&text="));
  assert.ok(slip.message.includes("aquapure@okaxis"));
  assert.ok(slip.message.includes("With you: 2"));
  assert.ok(slip.message.includes("160"));

  const rem = generateB2CKhataReminderWhatsApp({
    customer: cust,
    pendingKhata: 160,
    business: { name: "AquaPure Water", upi_id: "aquapure@okaxis" },
    containerLabel: "Can",
  });
  assert.ok(rem.message.includes("Pending Balance"));
  assert.ok(rem.message.includes("*Empty Cans with you:* 2"));

  const walkInDelivery = normalizeB2CDelivery({
    id: "d2",
    slip_number: "B2C-48219",
    date: "2026-12-01",
    client_id: "walk-in",
    client_name: "Walk-in Customer",
    total_amount: 80,
    paid_amount: 80,
    balance_due: 0,
    status: "paid",
    items: [{ name: "20L Water Can", qty: 2, rate: 40, amount: 80, is_returnable: true }],
    b2c_meta: { containers_delivered: 2, containers_returned: 0, payment_mode: "cash" },
  });

  const walkInSlip = generateB2CDeliveryWhatsApp({
    delivery: walkInDelivery,
    customer: null,
    totalPendingKhata: 0,
    business: { name: "Royal Baker1", upi_id: "royalbaker@okaxis", phone: "9876543210" },
    containerLabel: "Can",
    receiptTitle: "Sale Receipt",
    isWalkIn: true,
  });
  assert.ok(walkInSlip.message.includes("🧾 *Sale Receipt — Royal Baker1*"));
  assert.ok(walkInSlip.message.includes("🔖 *Bill No:* B2C-48219"));
  assert.ok(walkInSlip.message.includes("• 2 × 20L Water Can (₹40) = *₹80*"));
  assert.ok(walkInSlip.message.includes("✅ *Payment:* Paid (CASH)"));
  assert.equal(walkInSlip.message.includes("Empty Cans"), false);
  assert.equal(walkInSlip.waUrl.startsWith("https://api.whatsapp.com/send?text="), true);

  assert.equal(
    buildB2CWhatsAppUrl("9876543210", "Hi").startsWith("https://api.whatsapp.com/send?phone=919876543210&text="),
    true
  );
  assert.equal(
    buildB2CWhatsAppUrl("", "Hi").startsWith("https://api.whatsapp.com/send?text="),
    true
  );
});

test("resolveB2CContainerLabel uses active returnable product first and falls back to vendorPreset", () => {
  assert.equal(resolveB2CContainerLabel([], "water_can"), "Can");
  assert.equal(resolveB2CContainerLabel([], "home_food"), "Tiffin");
  assert.equal(resolveB2CContainerLabel([], "milk_daily"), "Bottle");
  assert.equal(resolveB2CContainerLabel([], "custom"), "Can");
  assert.equal(resolveB2CContainerLabel([], null), "Can");

  const customJarProduct = normalizeB2CProduct({
    id: "p1",
    name: "20L Dispenser Jar",
    selling_price: 50,
    b2c_meta: { is_returnable_container: true, container_label: "Jar" },
  });
  assert.equal(resolveB2CContainerLabel([customJarProduct], "home_food"), "Jar");
});
