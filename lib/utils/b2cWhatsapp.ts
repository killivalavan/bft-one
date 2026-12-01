import { formatContactNumber, formatSlipDisplayDate } from "./b2bSlipWhatsapp.ts";
import type { B2CCustomer, B2CDelivery } from "../services/b2cEngine.ts";

export interface B2CWhatsAppBusiness {
  id?: string;
  name?: string;
  phone?: string | null;
  upi_id?: string | null;
  currency_symbol?: string;
}

function resolveBusinessContact(business?: B2CWhatsAppBusiness | null): {
  shopName: string;
  phone: string;
  upiId: string;
  currency: string;
} {
  let phone = business?.phone?.trim() || "";
  let upiId = business?.upi_id?.trim() || "";

  if (typeof window !== "undefined" && business?.id) {
    try {
      const extraStr = localStorage.getItem(`bftone_tenant_extra_${business.id}`);
      if (extraStr) {
        const extra = JSON.parse(extraStr);
        if (!phone && extra.phone) phone = String(extra.phone).trim();
        if (!upiId && extra.upi_id) upiId = String(extra.upi_id).trim();
      }
    } catch {}
  }

  const digitsOnly = phone.replace(/[^0-9]/g, "");
  const formattedPhone = digitsOnly.length >= 7 ? formatContactNumber(phone) : "";

  return {
    shopName: (business?.name || "CounterCub Delivery").trim(),
    phone: formattedPhone,
    upiId,
    currency: business?.currency_symbol || "₹",
  };
}

export function buildB2CWhatsAppUrl(customerPhone: string | undefined, message: string): string {
  const digits = (customerPhone || "").replace(/[^0-9]/g, "");
  const targetPhone = digits
    ? digits.startsWith("91") && digits.length >= 12
      ? digits
      : digits.length === 10
        ? `91${digits}`
        : digits
    : "";

  return targetPhone
    ? `https://api.whatsapp.com/send?phone=${targetPhone}&text=${encodeURIComponent(message)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}

/**
 * Generates a crisp, friendly B2C WhatsApp delivery receipt including
 * delivered items, empty containers returned/held, pending khata, and UPI ID.
 */
export function generateB2CDeliveryWhatsApp(params: {
  delivery: B2CDelivery;
  customer?: B2CCustomer | null;
  totalPendingKhata?: number;
  business?: B2CWhatsAppBusiness | null;
  containerLabel?: string;
  receiptTitle?: string;
  isWalkIn?: boolean;
}): { message: string; waUrl: string } {
  const {
    delivery,
    customer,
    totalPendingKhata = 0,
    business,
    containerLabel = "Can",
    receiptTitle,
    isWalkIn = false,
  } = params;
  const biz = resolveBusinessContact(business);
  const sym = biz.currency;
  const dateStr = formatSlipDisplayDate(delivery.date);

  const itemLines = (delivery.items || []).map((it) => {
    const ratePart =
      Number(it.rate) > 0 ? ` (${sym}${Math.round(it.rate).toLocaleString("en-IN")})` : "";
    return `• ${it.qty} × ${it.name}${ratePart} = *${sym}${Math.round(it.amount).toLocaleString("en-IN")}*`;
  });

  const headerLine = receiptTitle
    ? `🧾 *${receiptTitle} — ${biz.shopName}*`
    : `✅ *Delivery Update — ${biz.shopName}*`;

  const lines: string[] = [
    headerLine,
    `📅 ${dateStr}${customer?.b2c_meta?.flat_no ? ` · Flat ${customer.b2c_meta.flat_no}` : ""}`,
    `👤 ${delivery.client_name}`,
  ];

  if (delivery.slip_number?.trim()) {
    lines.push(`🔖 *Bill No:* ${delivery.slip_number.trim()}`);
  }

  lines.push(
    "",
    ...itemLines,
    "────────────────",
    `💰 *Total Bill:* ${sym}${Math.round(delivery.total_amount).toLocaleString("en-IN")}`
  );

  if (delivery.b2c_meta.paid_via_wallet > 0) {
    lines.push(
      `👛 *Deducted from Advance:* ${sym}${Math.round(delivery.b2c_meta.paid_via_wallet).toLocaleString("en-IN")}`
    );
  }

  const modeLabel =
    delivery.b2c_meta.payment_mode === "khata"
      ? "DUE/PENDING"
      : delivery.b2c_meta.payment_mode.toUpperCase();

  lines.push(
    delivery.status === "paid"
      ? `✅ *Payment:* Paid (${modeLabel})`
      : `📌 *Payment:* Due / Pending (${sym}${Math.round(delivery.balance_due).toLocaleString("en-IN")} due)`
  );

  const showContainers =
    delivery.b2c_meta.containers_returned > 0 ||
    ((!isWalkIn || Boolean(customer)) &&
      (delivery.b2c_meta.containers_delivered > 0 ||
        (customer?.b2c_meta?.empty_jars_held || 0) > 0));

  if (showContainers) {
    const held = customer?.b2c_meta?.empty_jars_held ?? 0;
    lines.push(
      `🔄 *Empty ${containerLabel}s:* Returned ${delivery.b2c_meta.containers_returned} · With you: ${held}`
    );
  }

  if (totalPendingKhata > 0) {
    lines.push(
      `📒 *Total Pending Balance:* ${sym}${Math.round(totalPendingKhata).toLocaleString("en-IN")}`
    );
  }

  if ((customer?.b2c_meta?.wallet_balance || 0) > 0) {
    lines.push(
      `💳 *Advance Balance Left:* ${sym}${Math.round(customer!.b2c_meta.wallet_balance).toLocaleString("en-IN")}`
    );
  }

  if (biz.upiId) {
    lines.push("", `📲 *Pay via UPI:* \`${biz.upiId}\``);
  }
  if (biz.phone) {
    lines.push(`📞 *Contact:* ${biz.phone}`);
  }
  lines.push("", `🙏 Thank you for shopping with *${biz.shopName}*!`);

  const message = lines.join("\n");
  return {
    message,
    waUrl: buildB2CWhatsAppUrl(delivery.client_phone || customer?.phone, message),
  };
}

/**
 * Generates a polite 1-tap Khata & Empty Can reminder on WhatsApp.
 */
export function generateB2CKhataReminderWhatsApp(params: {
  customer: B2CCustomer;
  pendingKhata: number;
  business?: B2CWhatsAppBusiness | null;
  containerLabel?: string;
}): { message: string; waUrl: string } {
  const { customer, pendingKhata, business, containerLabel = "Can" } = params;
  const biz = resolveBusinessContact(business);
  const sym = biz.currency;

  const lines: string[] = [
    `🙏 *Namaste ${customer.name}*,`,
    `Friendly account summary from *${biz.shopName}*:`,
    "",
  ];

  if (pendingKhata > 0) {
    lines.push(`📒 *Pending Balance:* ${sym}${Math.round(pendingKhata).toLocaleString("en-IN")}`);
  } else {
    lines.push(`✅ *Pending Balance:* ${sym}0 (All clear)`);
  }

  if (customer.b2c_meta.empty_jars_held > 0) {
    lines.push(`🔄 *Empty ${containerLabel}s with you:* ${customer.b2c_meta.empty_jars_held}`);
  }

  if (customer.b2c_meta.wallet_balance > 0) {
    lines.push(
      `👛 *Advance Wallet Balance:* ${sym}${Math.round(customer.b2c_meta.wallet_balance).toLocaleString("en-IN")}`
    );
  }

  if (biz.upiId && pendingKhata > 0) {
    lines.push("", `📲 *Pay easily via UPI:* \`${biz.upiId}\``);
  }
  if (biz.phone) {
    lines.push(`📞 *Call / WhatsApp:* ${biz.phone}`);
  }
  lines.push("", "Thank you for your support! ✨");

  const message = lines.join("\n");
  return {
    message,
    waUrl: buildB2CWhatsAppUrl(customer.phone, message),
  };
}
