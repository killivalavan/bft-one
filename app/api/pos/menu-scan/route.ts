import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import {
  parseMenuFromPlainText,
  sanitizeExtractedMenuItems,
} from "@/lib/services/menuImageParser";

export const dynamic = "force-dynamic";

const MAX_IMAGE_DATA_URL_CHARS = 4_200_000; // ~3 MB base64 image
const SCAN_LIMIT_PER_HOUR = 15;
const COOLDOWN_MS = 60 * 60 * 1000; // 60 minutes auto-hide on quota/billing/outage

let aiCooldownUntil = 0;
const scanUsageByBiz = new Map<string, { count: number; resetAt: number }>();

function hasAnyVisionKey(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GROQ_API_KEY
  );
}

function isAiVisionAvailable(): boolean {
  return hasAnyVisionKey() && Date.now() >= aiCooldownUntil;
}

function isQuotaOrBillingStatus(status: number): boolean {
  return status === 401 || status === 402 || status === 403 || status === 429 || status >= 500;
}

const MENU_SCAN_PROMPT = `You are an expert Indian cafe & restaurant menu digitizer.
Extract EVERY food/drink menu item and its selling price from this menu image.
Rules:
1. Return ONLY valid JSON in this exact format: {"items":[{"name":"...","price":40,"category":"...","unit_label":"Pcs","subtitle":""}]}
2. "price" must be a plain number (no ₹, Rs, or /).
3. If a row has multiple prices (e.g. "15 | 20" for Small/Large or Regular/Large), output separate entries like "Ginger Milk Tea (Small)" (15) and "Ginger Milk Tea (Large)" (20).
4. Make short flavor names clear by including the category when helpful (e.g. under MILK TEA, "Ginger" -> "Ginger Milk Tea"; under GREEN TEA, "Plain" -> "Plain Green Tea").
5. Group items under clean category names seen on the menu (e.g. "Chef Specials", "Milk Tea", "Black Tea", "Green Tea", "Summer Special", "Lassi").
6. Ignore phone numbers, addresses, GST numbers, Wi-Fi passwords, and decorative slogans.
7. Return up to 150 items.`;

const GROQ_VISION_MODELS = [
  "qwen/qwen3.8-27b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
];

function extractJsonString(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ? fenced[1].trim() : withoutThink;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

/**
 * GET /api/pos/menu-scan
 * Lightweight availability check so the UI can hide Scan Menu automatically if
 * AI keys are missing or free-tier quota/service is unavailable.
 */
export async function GET(req: Request) {
  const auth = await authenticateRequest(req, { requireAdmin: true });
  if ("errorResponse" in auth) return auth.errorResponse;

  return NextResponse.json({
    ok: true,
    available: isAiVisionAvailable(),
  });
}

/**
 * POST /api/pos/menu-scan
 * Scans a compressed menu photo via free-tier Vision AI (Gemini 2.5 Flash or Groq
 * Llama 4 Scout Vision) or parses plain menu text deterministically.
 */
export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller } = auth;
    const businessId = caller.businessId;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // Optional deterministic plain-text fallback
    if (typeof body.menu_text === "string" && body.menu_text.trim()) {
      const items = parseMenuFromPlainText(body.menu_text.slice(0, 15_000));
      return NextResponse.json({ ok: true, provider: "text", items });
    }

    if (!isAiVisionAvailable()) {
      return NextResponse.json(
        {
          ok: false,
          hide_feature: true,
          error: "Menu image scanning is temporarily unavailable.",
        },
        { status: 503 }
      );
    }

    // Per-business hourly rate limit
    const now = Date.now();
    const bucket = scanUsageByBiz.get(businessId);
    if (!bucket || now > bucket.resetAt) {
      scanUsageByBiz.set(businessId, { count: 1, resetAt: now + 3600_000 });
    } else if (bucket.count >= SCAN_LIMIT_PER_HOUR) {
      return NextResponse.json(
        { error: "Hourly scan limit reached. Please try again later." },
        { status: 429 }
      );
    } else {
      bucket.count += 1;
    }

    const imageDataUrl = typeof body.image_data_url === "string" ? body.image_data_url.trim() : "";
    const dataMatch = imageDataUrl.match(
      /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i
    );
    if (!dataMatch || imageDataUrl.length > MAX_IMAGE_DATA_URL_CHARS) {
      return NextResponse.json(
        { error: "Please upload a valid JPEG, PNG, or WEBP menu image (max 3 MB)." },
        { status: 400 }
      );
    }

    const mimeType = dataMatch[1].toLowerCase() === "image/jpg" ? "image/jpeg" : dataMatch[1].toLowerCase();
    const base64Data = dataMatch[2];

    const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const groqKey = process.env.GROQ_API_KEY;

    let rawJsonText = "";
    let providerUsed: "gemini" | "groq" | null = null;
    let sawQuotaOrHardFailure = false;

    // 1. Prefer Gemini 2.5 Flash if GEMINI_API_KEY is configured
    if (geminiKey) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    { text: MENU_SCAN_PROMPT },
                    { inlineData: { mimeType, data: base64Data } },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 4096,
                responseMimeType: "application/json",
              },
            }),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          rawJsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (rawJsonText) providerUsed = "gemini";
        } else if (isQuotaOrBillingStatus(res.status)) {
          sawQuotaOrHardFailure = true;
        }
      } catch {
        sawQuotaOrHardFailure = true;
      }
    }

    // 2. Fallback / Primary Free Tier: Groq Vision (Qwen 3.8 27B multimodal)
    if (!rawJsonText && groqKey) {
      for (const model of GROQ_VISION_MODELS) {
        try {
          const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.1,
              max_completion_tokens: 4096,
              messages: [
                {
                  role: "user",
                  content: [
                    { type: "text", text: MENU_SCAN_PROMPT },
                    { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64Data}` } },
                  ],
                },
              ],
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
            };
            rawJsonText = data?.choices?.[0]?.message?.content || "";
            if (rawJsonText) {
              providerUsed = "groq";
              break;
            }
          } else if (isQuotaOrBillingStatus(res.status)) {
            sawQuotaOrHardFailure = true;
          }
        } catch {
          sawQuotaOrHardFailure = true;
        }
      }
    }

    if (!rawJsonText) {
      if (sawQuotaOrHardFailure) {
        aiCooldownUntil = Date.now() + COOLDOWN_MS;
      }
      return NextResponse.json(
        {
          ok: false,
          hide_feature: sawQuotaOrHardFailure,
          error: sawQuotaOrHardFailure
            ? "AI menu scan quota reached or unavailable. Feature has been hidden."
            : "Could not read items from this image. Try a clearer, well-lit photo.",
        },
        { status: sawQuotaOrHardFailure ? 503 : 422 }
      );
    }

    const cleaned = extractJsonString(rawJsonText);
    const parsed = JSON.parse(cleaned) as { items?: unknown };
    const items = sanitizeExtractedMenuItems(parsed?.items ?? parsed);

    return NextResponse.json({
      ok: true,
      provider: providerUsed,
      items,
    });
  } catch (err: unknown) {
    console.error("POST /api/pos/menu-scan error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to scan menu image" },
      { status: 500 }
    );
  }
}
