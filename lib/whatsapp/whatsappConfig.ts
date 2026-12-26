export type WhatsAppLaunchMode = "instant" | "preview";

export interface WhatsAppStoreConfig {
  enabled: boolean;
  default_country_code: string;
  whatsapp_phone: string;
  include_upi: boolean;
  include_contact_phone: boolean;
  include_item_rates: boolean;
  custom_footer: string;
  launch_mode: WhatsAppLaunchMode;
}

export const ROOT_TEMPLATE_BUSINESS_ID = "a0000000-0000-0000-0000-000000000001";
export const LEGACY_DUMMY_PHONE = "+91 98765 43210";

export const DEFAULT_WHATSAPP_CONFIG: WhatsAppStoreConfig = {
  enabled: true,
  default_country_code: "91",
  whatsapp_phone: "",
  include_upi: true,
  include_contact_phone: true,
  include_item_rates: true,
  custom_footer: "",
  launch_mode: "instant",
};

export function sanitizeCountryCode(raw: unknown): string {
  const digits = String(raw ?? "").replace(/[^0-9]/g, "").slice(0, 4);
  return digits || DEFAULT_WHATSAPP_CONFIG.default_country_code;
}

export function sanitizeBusinessPhone(
  rawPhone: string | null | undefined,
  businessId?: string | null
): string {
  const trimmed = String(rawPhone ?? "").trim();
  if (!trimmed) return "";
  const isRootDefault = businessId === ROOT_TEMPLATE_BUSINESS_ID;
  if (!isRootDefault && trimmed === LEGACY_DUMMY_PHONE) return "";
  return trimmed;
}

/**
 * Pure sanitizer & normalizer for per-store WhatsApp preferences stored in
 * `businesses.enabled_modules.whatsapp_config`.
 */
export function normalizeWhatsAppConfig(raw: unknown): WhatsAppStoreConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_WHATSAPP_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const launchMode: WhatsAppLaunchMode =
    obj.launch_mode === "preview" ? "preview" : "instant";

  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : DEFAULT_WHATSAPP_CONFIG.enabled,
    default_country_code: sanitizeCountryCode(obj.default_country_code),
    whatsapp_phone:
      typeof obj.whatsapp_phone === "string" ? obj.whatsapp_phone.trim().slice(0, 40) : "",
    include_upi:
      typeof obj.include_upi === "boolean" ? obj.include_upi : DEFAULT_WHATSAPP_CONFIG.include_upi,
    include_contact_phone:
      typeof obj.include_contact_phone === "boolean"
        ? obj.include_contact_phone
        : DEFAULT_WHATSAPP_CONFIG.include_contact_phone,
    include_item_rates:
      typeof obj.include_item_rates === "boolean"
        ? obj.include_item_rates
        : DEFAULT_WHATSAPP_CONFIG.include_item_rates,
    custom_footer:
      typeof obj.custom_footer === "string" ? obj.custom_footer.trim().slice(0, 240) : "",
    launch_mode: launchMode,
  };
}

/**
 * Reads per-store WhatsApp config from a business object, falling back safely
 * to localStorage cache (client-side only) and defaults.
 */
export function resolveStoreWhatsAppConfig(business?: {
  id?: string | null;
  enabled_modules?: Record<string, unknown> | null;
} | null): WhatsAppStoreConfig {
  const fromBusiness = business?.enabled_modules?.whatsapp_config;
  if (fromBusiness && typeof fromBusiness === "object") {
    return normalizeWhatsAppConfig(fromBusiness);
  }

  if (typeof window !== "undefined" && business?.id) {
    try {
      const extraStr = window.localStorage.getItem(`bftone_tenant_extra_${business.id}`);
      if (extraStr) {
        const extra = JSON.parse(extraStr) as Record<string, unknown>;
        if (extra.whatsapp_config && typeof extra.whatsapp_config === "object") {
          return normalizeWhatsAppConfig(extra.whatsapp_config);
        }
      }
    } catch {}
  }

  return { ...DEFAULT_WHATSAPP_CONFIG };
}
