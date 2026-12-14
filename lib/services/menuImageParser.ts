/**
 * Pure extraction, sanitization, plain-text fallback parsing, and catalog diff
 * helpers for Cafe POS Menu Image Scan & Auto-Import.
 */

export interface ExtractedMenuItem {
  name: string;
  price: number;
  category: string;
  unit_label: string;
  subtitle: string;
}

export interface CatalogProductLike {
  id: string;
  name: string;
  selling_price?: number;
  price_cents?: number;
  category_id?: string | null;
  unit_label?: string | null;
}

export interface CatalogCategoryLike {
  id: string;
  name: string;
}

export type DiffStatus = "new" | "price_update" | "unchanged";

export interface ReviewedMenuItem extends ExtractedMenuItem {
  tempId: string;
  selected: boolean;
  status: DiffStatus;
  existingId?: string;
  oldPrice?: number;
}

const MAX_ITEMS = 150;

export function sanitizeExtractedMenuItems(raw: unknown): ExtractedMenuItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: ExtractedMenuItem[] = [];

  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const name = String(obj.name || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);
    if (!name || name.length < 2) continue;

    // Strip currency symbols if model returned string price
    const rawPriceStr =
      typeof obj.price === "string"
        ? obj.price.replace(/[^0-9.]/g, "")
        : String(obj.price ?? "");
    const priceNum = Number(rawPriceStr);
    if (!Number.isFinite(priceNum) || priceNum <= 0 || priceNum > 100000) continue;
    const price = Math.round(priceNum * 100) / 100;

    const category =
      String(obj.category || "General")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 50) || "General";
    const unit_label =
      String(obj.unit_label || obj.portion || "Pcs")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 24) || "Pcs";
    const subtitle = String(obj.subtitle || obj.description || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);

    const dedupeKey = `${name.toLowerCase()}::${unit_label.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    cleaned.push({ name, price, category, unit_label, subtitle });
    if (cleaned.length >= MAX_ITEMS) break;
  }

  return cleaned;
}

/**
 * Deterministic zero-API parser for pasted menu text:
 * Supports headers ("=== TEA ===", "Coffee:") and lines ("Masala Chai - ₹20", "Samosa 15").
 */
export function parseMenuFromPlainText(text: string): ExtractedMenuItem[] {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentCategory = "General";
  const rawItems: Array<Record<string, unknown>> = [];

  for (const line of lines) {
    const headerMatch =
      line.match(/^={2,}\s*(.+?)\s*={2,}$/) ||
      line.match(/^#+\s*(.+)$/) ||
      line.match(/^([A-Za-z][A-Za-z &/]{2,35}):$/);
    if (headerMatch?.[1]) {
      currentCategory = headerMatch[1].trim();
      continue;
    }

    // Match item name followed by separator/currency and trailing price
    const itemMatch = line.match(
      /^(.+?)\s*(?:-|–|—|:|\s)\s*(?:₹|Rs\.?|INR)?\s*(\d+(?:\.\d{1,2})?)\s*$/i
    );
    if (itemMatch) {
      const rawName = itemMatch[1].replace(/[•*]/g, "").trim();
      const price = Number(itemMatch[2]);
      if (rawName.length >= 2 && Number.isFinite(price) && price > 0) {
        rawItems.push({
          name: rawName,
          price,
          category: currentCategory,
          unit_label: "Pcs",
          subtitle: "",
        });
      }
    }
  }

  return sanitizeExtractedMenuItems(rawItems);
}

export function diffExtractedMenuWithCatalog(
  extracted: ExtractedMenuItem[],
  existingProducts: CatalogProductLike[]
): ReviewedMenuItem[] {
  const byName = new Map<string, CatalogProductLike>();
  for (const p of existingProducts) {
    const key = String(p.name || "").trim().toLowerCase();
    if (key) byName.set(key, p);
  }

  return extracted.map((item, idx) => {
    const existing = byName.get(item.name.trim().toLowerCase());
    if (!existing) {
      return {
        ...item,
        tempId: `scan-${idx}-${item.name.slice(0, 12)}`,
        selected: true,
        status: "new",
      };
    }

    const oldPrice =
      typeof existing.selling_price === "number"
        ? existing.selling_price
        : Math.round(((Number(existing.price_cents) || 0) / 100) * 100) / 100;

    const priceChanged = Math.abs(oldPrice - item.price) >= 0.01;
    return {
      ...item,
      tempId: `scan-${idx}-${item.name.slice(0, 12)}`,
      selected: priceChanged,
      status: priceChanged ? "price_update" : "unchanged",
      existingId: existing.id,
      oldPrice,
    };
  });
}

export function suggestCategoryEmoji(categoryName: string): string {
  const s = categoryName.toLowerCase();
  if (s.includes("tea") || s.includes("chai")) return "🍵";
  if (s.includes("coffee") || s.includes("espresso") || s.includes("latte")) return "☕";
  if (s.includes("juice") || s.includes("shake") || s.includes("cooler") || s.includes("drink") || s.includes("beverage")) return "🥤";
  if (s.includes("cake") || s.includes("pastry") || s.includes("dessert") || s.includes("sweet") || s.includes("brownie")) return "🍰";
  if (s.includes("burger") || s.includes("sandwich") || s.includes("wrap") || s.includes("roll")) return "🥪";
  if (s.includes("snack") || s.includes("fries") || s.includes("chaat") || s.includes("puff")) return "🥟";
  if (s.includes("pizza") || s.includes("pasta")) return "🍕";
  return "🍽️";
}
