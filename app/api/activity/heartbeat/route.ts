import { NextResponse } from "next/server";
import { authenticateRequest, checkRateLimit } from "@/lib/auth/serverAuth";
import { ALLOWED_FEATURE_AREA_KEYS } from "@/lib/services/clientActivityEngine";

export const dynamic = "force-dynamic";

const ALLOWED_DEVICES = new Set(["desktop", "tablet", "mobile"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeFeatureDeltas(
  raw: unknown
): Record<string, { seconds: number; views: number }> {
  const out: Record<string, { seconds: number; views: number }> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;

  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_FEATURE_AREA_KEYS.has(key)) continue;
    if (!val || typeof val !== "object" || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    const seconds = Math.max(0, Math.min(90, Math.floor(Number(rec.seconds) || 0)));
    const views = Math.max(0, Math.min(30, Math.floor(Number(rec.views) || 0)));
    if (seconds > 0 || views > 0) {
      out[key] = { seconds, views };
    }
  }
  return out;
}

/**
 * POST /api/activity/heartbeat
 * Records batched active screen time & feature-area usage for an authenticated
 * tenant user. Automatically ignores Super Admin and Support Access impersonation sessions.
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticateRequest(request);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user, supa } = auth;

    // Never count Super Admin or audited Support Access impersonation as client usage
    if (user.isSuperAdmin || user.isImpersonating) {
      return NextResponse.json({ ok: true, skipped: true, reason: "impersonation_or_super_admin" });
    }

    // Max 12 heartbeats per minute per user (normal cadence is ~1/min + route/visibility flush)
    if (!checkRateLimit(`activity_hb_${user.id}`, 12, 60_000)) {
      return NextResponse.json({ ok: true, skipped: true, reason: "rate_limited" });
    }

    const body = await request.json().catch(() => ({}));
    const activeSeconds = Math.max(0, Math.min(90, Math.floor(Number(body?.activeSeconds) || 0)));
    const pageViews = Math.max(0, Math.min(30, Math.floor(Number(body?.pageViews) || 0)));
    const featureDeltas = sanitizeFeatureDeltas(body?.featureDeltas);
    const isNewSession = Boolean(body?.isNewSession);

    const rawDevice = typeof body?.deviceType === "string" ? body.deviceType.toLowerCase() : "";
    const deviceType = ALLOWED_DEVICES.has(rawDevice) ? rawDevice : null;

    const rawPath = typeof body?.lastPath === "string" ? body.lastPath.trim() : "";
    const lastPath = rawPath.startsWith("/") ? rawPath.slice(0, 160) : null;

    const rawDate = typeof body?.activityDate === "string" ? body.activityDate.trim() : "";
    const activityDate = DATE_RE.test(rawDate)
      ? rawDate
      : new Date().toISOString().slice(0, 10);

    if (activeSeconds === 0 && pageViews === 0 && !isNewSession) {
      return NextResponse.json({ ok: true, skipped: true, reason: "empty_delta" });
    }

    const { error } = await supa.rpc("record_tenant_activity_heartbeat", {
      p_business_id: user.businessId,
      p_activity_date: activityDate,
      p_active_seconds: activeSeconds,
      p_page_views: pageViews,
      p_feature_deltas: featureDeltas,
      p_last_path: lastPath,
      p_device_type: deviceType,
      p_is_new_session: isNewSession,
    });

    if (error) {
      // If migration has not been applied yet, fail silently so tenant UX is never impacted
      const msg = (error.message || "").toLowerCase();
      if (msg.includes("record_tenant_activity_heartbeat") || msg.includes("does not exist")) {
        return NextResponse.json(
          { ok: false, skipped: true, reason: "migration_pending" },
          { status: 202 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
