import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { getEffectiveEntitlements } from "@/lib/subscription/plans";
import {
  sanitizeExtractedMenuItems,
  suggestCategoryEmoji,
} from "@/lib/services/menuImageParser";
import { extractMissingColumnFromPgrstError } from "@/lib/services/posOrderIntegrity";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/pos/products/bulk-import
 * Admin-only bulk import for scanned POS menu items:
 * - Auto-creates missing categories
 * - Inserts new products and optionally updates prices of existing products
 */
export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const businessId = caller.businessId;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const mode = body.mode === "new_only" ? "new_only" : "upsert";
    const items = sanitizeExtractedMenuItems(body.items);
    if (items.length === 0) {
      return NextResponse.json({ error: "No valid menu items to import." }, { status: 400 });
    }

    const [ents, catsRes, prodsRes] = await Promise.all([
      getEffectiveEntitlements(supa, businessId),
      supa.from("categories").select("id, name").eq("business_id", businessId),
      supa.from("products").select("id, name").eq("business_id", businessId),
    ]);

    const existingCats = new Map<string, string>();
    for (const c of (catsRes.data || []) as Array<{ id: string; name: string }>) {
      if (c.name) existingCats.set(c.name.trim().toLowerCase(), String(c.id));
    }

    const existingProds = new Map<string, string>();
    for (const p of (prodsRes.data || []) as Array<{ id: string; name: string }>) {
      if (p.name) existingProds.set(p.name.trim().toLowerCase(), String(p.id));
    }

    // 1. Auto-create missing categories
    let categoriesCreated = 0;
    const uniqueCategories = Array.from(new Set(items.map((it) => it.category)));
    for (const catName of uniqueCategories) {
      const key = catName.trim().toLowerCase();
      if (!key || key === "general" || existingCats.has(key)) continue;

      const catId = crypto.randomUUID();
      const catPayload: Record<string, unknown> = {
        id: catId,
        business_id: businessId,
        name: catName,
        icon_emoji: suggestCategoryEmoji(catName),
        updated_at: new Date().toISOString(),
      };
      let catOk = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        const res = await supa.from("categories").insert(catPayload);
        if (!res.error) {
          catOk = true;
          break;
        }
        const missing = extractMissingColumnFromPgrstError(res.error);
        if (!missing || missing === "name" || !(missing in catPayload)) break;
        delete catPayload[missing];
      }
      if (catOk) {
        existingCats.set(key, catId);
        categoriesCreated += 1;
      }
    }

    // 2. Insert new or update existing products
    let created = 0;
    let updated = 0;
    let currentProdCount = existingProds.size;

    for (const item of items) {
      const nameKey = item.name.trim().toLowerCase();
      const matchedId = existingProds.get(nameKey);
      const catId = existingCats.get(item.category.trim().toLowerCase()) || null;
      const priceCents = Math.max(0, Math.round(item.price * 100));
      const nowIso = new Date().toISOString();

      if (matchedId && UUID_REGEX.test(matchedId)) {
        if (mode === "new_only") continue;
        const updPayload: Record<string, unknown> = {
          price_cents: priceCents,
          category_id: catId,
          unit_label: item.unit_label,
          active: true,
          updated_at: nowIso,
        };
        for (let attempt = 0; attempt < 5; attempt++) {
          const res = await supa
            .from("products")
            .update(updPayload)
            .eq("id", matchedId)
            .eq("business_id", businessId);
          if (!res.error) {
            updated += 1;
            break;
          }
          const missing = extractMissingColumnFromPgrstError(res.error);
          if (!missing || missing === "price_cents" || !(missing in updPayload)) break;
          delete updPayload[missing];
        }
        continue;
      }

      if (ents.maxActiveProducts !== null && currentProdCount >= ents.maxActiveProducts) {
        break;
      }

      const prodId = crypto.randomUUID();
      const insPayload: Record<string, unknown> = {
        id: prodId,
        business_id: businessId,
        name: item.name,
        price_cents: priceCents,
        category_id: catId,
        unit_label: item.unit_label,
        subtitle: item.subtitle || null,
        active: true,
        updated_at: nowIso,
      };
      for (let attempt = 0; attempt < 6; attempt++) {
        const res = await supa.from("products").insert(insPayload);
        if (!res.error) {
          existingProds.set(nameKey, prodId);
          currentProdCount += 1;
          created += 1;
          break;
        }
        const missing = extractMissingColumnFromPgrstError(res.error);
        if (!missing || missing === "name" || missing === "price_cents" || !(missing in insPayload)) {
          break;
        }
        delete insPayload[missing];
      }
    }

    return NextResponse.json({
      ok: true,
      created,
      updated,
      categories_created: categoriesCreated,
    });
  } catch (err: unknown) {
    console.error("POST /api/pos/products/bulk-import error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bulk import failed" },
      { status: 500 }
    );
  }
}
