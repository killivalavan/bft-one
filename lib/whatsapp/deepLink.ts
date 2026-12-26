import { sanitizeCountryCode } from "./whatsappConfig.ts";

/**
 * Normalizes a phone number for WhatsApp deep links (`api.whatsapp.com/send`).
 * - Strips all non-numeric characters.
 * - Prefixes `defaultCountryCode` (default "91") for 10-digit local numbers.
 * - Preserves numbers that already include a country code.
 */
export function formatWhatsAppPhone(
  phone: string | null | undefined,
  defaultCountryCode = "91"
): string {
  const digits = String(phone ?? "").replace(/[^0-9]/g, "");
  if (!digits) return "";

  const cc = sanitizeCountryCode(defaultCountryCode);

  if (digits.length === 10) {
    return `${cc}${digits}`;
  }

  if (digits.startsWith("0") && digits.length === 11) {
    return `${cc}${digits.slice(1)}`;
  }

  if (digits.startsWith(cc) && digits.length >= cc.length + 10) {
    return digits;
  }

  if (digits.length > 10) {
    return digits;
  }

  return `${cc}${digits}`;
}

/**
 * Builds a direct `api.whatsapp.com/send` URL.
 * Uses `api.whatsapp.com` instead of `wa.me` to avoid HTTP 302 redirects
 * that can corrupt UTF-8 emoji sequences in some mobile/desktop browsers.
 */
export function buildWhatsAppDeepLink(
  phone: string | null | undefined,
  message: string,
  defaultCountryCode = "91"
): string {
  const targetPhone = formatWhatsAppPhone(phone, defaultCountryCode);
  const encodedText = encodeURIComponent(message);
  return targetPhone
    ? `https://api.whatsapp.com/send?phone=${targetPhone}&text=${encodedText}`
    : `https://api.whatsapp.com/send?text=${encodedText}`;
}

export interface OpenWhatsAppDeepLinkParams {
  phone?: string | null;
  message: string;
  defaultCountryCode?: string;
  /**
   * Optional window opened synchronously inside a click handler before an async save.
   * Passing it prevents mobile Safari / Chrome popup blockers from cancelling navigation.
   */
  preOpenedWindow?: Window | null;
}

export interface OpenWhatsAppDeepLinkResult {
  opened: boolean;
  waUrl: string;
  copied: boolean;
  targetPhone: string;
}

/**
 * Copies message to clipboard (best-effort) and opens the WhatsApp deep link.
 * Returns `opened: false` if the browser blocked the popup so the UI can show
 * a fallback modal.
 */
export const WHATSAPP_WINDOW_NAME = "countercub_whatsapp";

function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(navigator.userAgent || "");
}

function buildDesktopWebUrl(
  phone: string | null | undefined,
  message: string,
  defaultCountryCode = "91"
): string {
  const targetPhone = formatWhatsAppPhone(phone, defaultCountryCode);
  const encodedText = encodeURIComponent(message);
  return targetPhone
    ? `https://web.whatsapp.com/send?phone=${targetPhone}&text=${encodedText}`
    : `https://web.whatsapp.com/send?text=${encodedText}`;
}

export async function openWhatsAppDeepLink(
  params: OpenWhatsAppDeepLinkParams
): Promise<OpenWhatsAppDeepLinkResult> {
  const { phone, message, defaultCountryCode = "91", preOpenedWindow } = params;
  const targetPhone = formatWhatsAppPhone(phone, defaultCountryCode);
  const isMobile = isMobileBrowser();
  // On desktop, go straight to web.whatsapp.com/send to skip the
  // "Open app / Use WhatsApp Web" interstitial page and extra tab.
  const waUrl = isMobile
    ? buildWhatsAppDeepLink(phone, message, defaultCountryCode)
    : buildDesktopWebUrl(phone, message, defaultCountryCode);

  let copied = false;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(message);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (typeof window === "undefined") {
    return { opened: false, waUrl, copied, targetPhone };
  }

  if (preOpenedWindow && !preOpenedWindow.closed) {
    try {
      preOpenedWindow.location.href = waUrl;
      preOpenedWindow.focus();
      try {
        preOpenedWindow.opener = null;
      } catch {}
      return { opened: true, waUrl, copied, targetPhone };
    } catch {
      try {
        preOpenedWindow.close();
      } catch {}
    }
  }

  // Named target reuses the same WhatsApp tab across dispatches on desktop
  // instead of spawning a new WhatsApp Web tab every time.
  const popup = window.open(waUrl, WHATSAPP_WINDOW_NAME);
  if (popup) {
    try {
      popup.focus();
    } catch {}
    try {
      popup.opener = null;
    } catch {}
  }
  const opened = Boolean(popup);
  return { opened, waUrl, copied, targetPhone };
}
