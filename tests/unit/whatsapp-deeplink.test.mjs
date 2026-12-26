import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_WHATSAPP_CONFIG,
  LEGACY_DUMMY_PHONE,
  ROOT_TEMPLATE_BUSINESS_ID,
  normalizeWhatsAppConfig,
  sanitizeBusinessPhone,
  sanitizeCountryCode,
} from "../../lib/whatsapp/whatsappConfig.ts";
import {
  buildWhatsAppDeepLink,
  formatWhatsAppPhone,
} from "../../lib/whatsapp/deepLink.ts";
import { generateWhatsAppSlipMessage } from "../../lib/utils/b2bSlipWhatsapp.ts";

describe("Unified Free WhatsApp Engine", () => {
  describe("normalizeWhatsAppConfig", () => {
    it("returns safe defaults for missing or invalid input", () => {
      assert.deepEqual(normalizeWhatsAppConfig(null), DEFAULT_WHATSAPP_CONFIG);
      assert.deepEqual(normalizeWhatsAppConfig([]), DEFAULT_WHATSAPP_CONFIG);
      assert.deepEqual(normalizeWhatsAppConfig("invalid"), DEFAULT_WHATSAPP_CONFIG);
    });

    it("sanitizes country code, launch_mode, booleans, and footer length", () => {
      const longFooter = "A".repeat(300);
      const cfg = normalizeWhatsAppConfig({
        enabled: false,
        default_country_code: "+971-abc",
        whatsapp_phone: "  +971 50 123 4567  ",
        include_upi: false,
        include_contact_phone: true,
        include_item_rates: false,
        custom_footer: `  ${longFooter}  `,
        launch_mode: "preview",
      });

      assert.equal(cfg.enabled, false);
      assert.equal(cfg.default_country_code, "971");
      assert.equal(cfg.whatsapp_phone, "+971 50 123 4567");
      assert.equal(cfg.include_upi, false);
      assert.equal(cfg.include_contact_phone, true);
      assert.equal(cfg.include_item_rates, false);
      assert.equal(cfg.custom_footer.length, 240);
      assert.equal(cfg.launch_mode, "preview");
    });

    it("falls back to default country code and instant mode on invalid values", () => {
      assert.equal(sanitizeCountryCode("+++"), "91");
      const cfg = normalizeWhatsAppConfig({ launch_mode: "auto_magic" });
      assert.equal(cfg.launch_mode, "instant");
    });
  });

  describe("sanitizeBusinessPhone", () => {
    it("strips legacy dummy phone for non-root tenant stores", () => {
      assert.equal(sanitizeBusinessPhone(LEGACY_DUMMY_PHONE, "tenant-123"), "");
      assert.equal(sanitizeBusinessPhone(LEGACY_DUMMY_PHONE, ROOT_TEMPLATE_BUSINESS_ID), LEGACY_DUMMY_PHONE);
      assert.equal(sanitizeBusinessPhone("98400 11223", "tenant-123"), "98400 11223");
    });
  });

  describe("formatWhatsAppPhone & buildWhatsAppDeepLink", () => {
    it("formats Indian 10-digit numbers, leading zero, and already-prefixed numbers", () => {
      assert.equal(formatWhatsAppPhone("98765 43210"), "919876543210");
      assert.equal(formatWhatsAppPhone("09876543210"), "919876543210");
      assert.equal(formatWhatsAppPhone("+91 98765 43210"), "919876543210");
      assert.equal(formatWhatsAppPhone(""), "");
    });

    it("respects custom default country code", () => {
      assert.equal(formatWhatsAppPhone("5012345678", "971"), "9715012345678");
      assert.equal(formatWhatsAppPhone("5551234567", "1"), "15551234567");
    });

    it("builds api.whatsapp.com URL preserving emoji encoding", () => {
      const url = buildWhatsAppDeepLink("9876543210", "Receipt 🧾 ₹500", "91");
      assert.ok(url.startsWith("https://api.whatsapp.com/send?phone=919876543210&text="));
      assert.ok(url.includes(encodeURIComponent("🧾")));

      const noPhoneUrl = buildWhatsAppDeepLink("", "Hello");
      assert.equal(noPhoneUrl, "https://api.whatsapp.com/send?text=Hello");
    });
  });

  describe("generateWhatsAppSlipMessage with per-store whatsapp_config", () => {
    const baseSlip = {
      invoiceNumber: "SLIP-2026",
      date: "2026-12-26",
      customerName: "Chai Galli",
      customerPhone: "9876543210",
      totalAmount: 1000,
      paidAmount: 0,
      balanceDue: 1000,
      status: "unpaid",
      items: [{ name: "Sourdough", qty: 5, rate: 200, amount: 1000 }],
    };

    it("respects toggles for UPI, contact phone, item rates, custom footer, and country code", () => {
      const { message, waUrl } = generateWhatsAppSlipMessage({
        slip: baseSlip,
        business: {
          id: "biz-custom-1",
          name: "Artisan Bakehouse",
          phone: LEGACY_DUMMY_PHONE,
          upi_id: "artisan@upi",
          enabled_modules: {
            whatsapp_config: {
              default_country_code: "971",
              whatsapp_phone: "",
              include_upi: false,
              include_contact_phone: true,
              include_item_rates: false,
              custom_footer: "Delivered fresh every morning!",
              launch_mode: "preview",
            },
          },
        },
      });

      assert.ok(!message.includes("artisan@upi"), "UPI should be hidden when include_upi=false");
      assert.ok(!message.includes("98765 43210"), "Legacy dummy phone must be stripped for non-root tenant");
      assert.ok(!message.includes("@ ₹200"), "Item rate should be hidden when include_item_rates=false");
      assert.ok(message.includes("Delivered fresh every morning!"), "Custom footer must appear");
      assert.ok(waUrl.startsWith("https://api.whatsapp.com/send?phone=9719876543210&text="));
    });

    it("uses dedicated whatsapp_phone override when configured", () => {
      const { message } = generateWhatsAppSlipMessage({
        slip: baseSlip,
        business: {
          id: "biz-custom-2",
          name: "Sunrise Bakery",
          phone: "9000011111",
          upi_id: "sunrise@upi",
          enabled_modules: {
            whatsapp_config: {
              whatsapp_phone: "9840098400",
              include_upi: true,
              include_contact_phone: true,
              include_item_rates: true,
            },
          },
        },
      });

      assert.ok(message.includes("sunrise@upi"));
      assert.ok(message.includes("98400 98400"));
      assert.ok(message.includes("@ ₹200"));
    });
  });
});
