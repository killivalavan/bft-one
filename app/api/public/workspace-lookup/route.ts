import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  checkRateLimit,
  getTrustedClientIp,
  verifySameOriginCsrf,
} from "@/lib/security/csrf";
import { resolveRequestHostname } from "@/lib/tenant/hostnameResolver";
import { validateTenantSlug } from "@/lib/utils/slugValidator";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 512;
const PER_IP_MAX_REQUESTS = 20;
const RATE_WINDOW_MS = 60_000; // 1 minute

const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Vary: "Host",
};

/**
 * POST /api/public/workspace-lookup
 *
 * Verifies whether a store subdomain slug belongs to an active CounterCub workspace
 * before redirecting from the public marketing landing page (`countercub.com`).
 *
 * Security controls:
 * - Strictly limited to the canonical marketing host (`countercub.com`, `www.countercub.com`, `localhost`).
 * - Requires same-origin browser request (`Origin`/`Referer` + `verifySameOriginCsrf`).
 * - Enforces per-IP rate limiting to deter automated subdomain enumeration.
 * - Validates RFC 1123 syntax and reserved slugs prior to querying the database.
 * - Never exposes internal business IDs, names, logos, plans, or module data.
 */
export async function POST(request: Request) {
  try {
    // 1. Only permit on the canonical marketing host
    const hostResolution = resolveRequestHostname(request);
    if (!hostResolution.valid || hostResolution.kind !== "marketing") {
      return NextResponse.json(
        {
          ok: false,
          error: "Workspace lookup is only available from the CounterCub website.",
          code: "INVALID_HOST",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    // 2. Require explicit same-origin browser metadata + CSRF origin check
    const hasOriginOrReferer = Boolean(
      request.headers.get("origin")?.trim() ||
        request.headers.get("referer")?.trim()
    );
    const csrfCheck = verifySameOriginCsrf(request);
    if (!hasOriginOrReferer || !csrfCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: csrfCheck.reason || "Forbidden: Cross-origin request blocked.",
          code: "CSRF_ORIGIN_MISMATCH",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    // 3. Enforce JSON content-type & payload byte cap
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return NextResponse.json(
        { ok: false, error: "Invalid request content type.", code: "INVALID_CONTENT_TYPE" },
        { status: 415, headers: NO_STORE_HEADERS }
      );
    }

    const contentLengthHeader = Number(request.headers.get("content-length") || "0");
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Request payload too large.", code: "PAYLOAD_TOO_LARGE" },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }

    // 4. Rate-limit lookups per client IP
    const ip = getTrustedClientIp(request);
    const rateLimit = checkRateLimit(
      `workspace_lookup_${ip}`,
      PER_IP_MAX_REQUESTS,
      RATE_WINDOW_MS
    );
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: "Too many attempts. Please wait a moment and try again.",
          code: "RATE_LIMITED",
        },
        { status: 429, headers: NO_STORE_HEADERS }
      );
    }

    // 5. Parse and validate slug format + reserved list before hitting DB
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Request payload too large.", code: "PAYLOAD_TOO_LARGE" },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }

    let parsed: { slug?: unknown };
    try {
      parsed = JSON.parse(rawBody || "{}");
    } catch {
      return NextResponse.json(
        { ok: false, error: "Invalid request payload.", code: "INVALID_JSON" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const slugCheck = validateTenantSlug(parsed?.slug);
    if (!slugCheck.valid || !slugCheck.normalizedSlug) {
      return NextResponse.json(
        {
          ok: false,
          error:
            slugCheck.error ||
            "Enter a valid store URL using letters, numbers or hyphens.",
          code: slugCheck.code || "SLUG_INVALID_FORMAT",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const slug = slugCheck.normalizedSlug;

    // 6. Verify workspace existence & active status (select minimal columns only)
    const adminSupa = supabaseAdmin();
    const { data: biz, error: bizError } = await adminSupa
      .from("businesses")
      .select("slug, is_active")
      .eq("slug", slug)
      .maybeSingle();

    if (bizError) {
      return NextResponse.json(
        {
          ok: false,
          error: "Unable to verify store workspace right now. Please try again.",
          code: "INTERNAL_ERROR",
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!biz) {
      const { data: retired } = await adminSupa
        .from("retired_slugs")
        .select("slug")
        .eq("slug", slug)
        .maybeSingle();

      if (retired) {
        return NextResponse.json(
          {
            ok: false,
            error: "This store workspace is no longer active.",
            code: "TENANT_RETIRED",
          },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        {
          ok: false,
          error: `We couldn't find a store workspace for '${slug}.countercub.com'. Please check your store name and try again.`,
          code: "TENANT_NOT_FOUND",
        },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (biz.is_active === false) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "This store workspace is currently suspended. Please contact your store administrator.",
          code: "TENANT_SUSPENDED",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        slug: biz.slug,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Unable to verify store workspace right now. Please try again.",
        code: "INTERNAL_ERROR",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
