import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { checkRateLimit } from "@/lib/security/csrf";
import { isValidUuid } from "@/lib/auth/authorization";
import { resolveStoreAdminContact } from "@/lib/email/contactResolver";
import { sendTransactionalEmail } from "@/lib/email/emailService";
import { COUNTERCUB_EMAIL_FROM, COUNTERCUB_EMAIL_REPLY_TO } from "@/lib/email/resendClient";
import { extractClientMetadata, logAuditEvent } from "@/lib/services/auditLogger";
import { sanitizeBusinessPhone } from "@/lib/whatsapp/whatsappConfig";
import {
  evaluateClientEngagementHealth,
  FEATURE_AREA_LABELS,
  getPrimaryActionLabel,
  type ClientHealthStatus,
  type FeatureAreaKey,
  type FollowupChannel,
  type FollowupStatus,
  type PrimaryMode,
} from "@/lib/services/clientActivityEngine";

export const dynamic = "force-dynamic";

export interface DailyActivityPoint {
  date: string;
  activeMinutes: number;
  sessions: number;
  actions: number;
}

export interface FeatureUsageItem {
  featureKey: string;
  label: string;
  seconds: number;
  views: number;
  percentage: number;
}

export interface TeamMemberActivity {
  userId: string;
  email: string;
  role: "admin" | "stock_manager" | "staff";
  lastSeenAt: string | null;
  activeSeconds7d: number;
  activeSeconds30d: number;
  completedOnboarding: boolean;
}

export interface FollowupHistoryEntry {
  at: string;
  channel: FollowupChannel;
  status: FollowupStatus;
  note: string;
  actorEmail: string;
}

export interface ClientFollowupState {
  status: FollowupStatus;
  notes: string;
  lastContactedAt: string | null;
  lastContactChannel: FollowupChannel | null;
  nextFollowupAt: string | null;
  history: FollowupHistoryEntry[];
  updatedAt: string | null;
}

export interface ClientActivityReport {
  businessId: string;
  name: string;
  slug: string;
  planType: string;
  isActive: boolean;
  primaryMode: PrimaryMode;
  createdAt: string;
  adminEmail: string;
  sanitizedPhone: string;
  healthStatus: ClientHealthStatus;
  churnRiskScore: number;
  needsFollowup: boolean;
  reasonSummary: string;
  daysSinceSignup: number;
  daysSinceLastSeen: number | null;
  daysSinceLastAction: number | null;
  adoptionMilestones: {
    signedIn: boolean;
    completedOnboarding: boolean;
    addedCatalog: boolean;
    addedCustomersOrStaff: boolean;
    recordedFirstTransaction: boolean;
  };
  adoptionScore: number;
  activeSecondsToday: number;
  activeSeconds7d: number;
  activeSeconds30d: number;
  activeDays30d: number;
  sessions7d: number;
  sessions30d: number;
  lastSeenAt: string | null;
  lastDeviceType: string | null;
  lastPath: string | null;
  dailySeries14d: DailyActivityPoint[];
  featureBreakdown30d: FeatureUsageItem[];
  realUsage: {
    primaryActionLabel: string;
    actions7d: number;
    actions30d: number;
    actionsTotal: number;
    productsCount: number;
    customersCount: number;
    staffCount: number;
    lastActionAt: string | null;
  };
  teamActivity: TeamMemberActivity[];
  followup: ClientFollowupState;
}

const VALID_FOLLOWUP_STATUSES = new Set<FollowupStatus>([
  "none",
  "needs_followup",
  "contacted",
  "waiting_reply",
  "healthy",
  "churned",
]);

const VALID_FOLLOWUP_CHANNELS = new Set<FollowupChannel>([
  "call",
  "whatsapp",
  "email",
  "note",
]);

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getPrimaryMode(mods: Record<string, any> | null | undefined): PrimaryMode {
  if (mods?.b2c_mode) return "b2c";
  if (mods?.baker_mode) return "b2b";
  return "pos";
}

function parseIsoMs(val: string | null | undefined): number {
  if (!val) return NaN;
  return Date.parse(val);
}

function maxIso(a: string | null | undefined, b: string | null | undefined): string | null {
  const aMs = parseIsoMs(a);
  const bMs = parseIsoMs(b);
  if (!Number.isFinite(aMs) && !Number.isFinite(bMs)) return null;
  if (!Number.isFinite(aMs)) return b || null;
  if (!Number.isFinite(bMs)) return a || null;
  return bMs > aMs ? (b || null) : (a || null);
}

function buildCheckinEmailContent(params: {
  storeName: string;
  slug: string;
  adminName: string;
  healthStatus: ClientHealthStatus;
  primaryMode: PrimaryMode;
  customNote?: string;
}): { subject: string; html: string; text: string } {
  const loginUrl = `https://${params.slug}.countercub.com/login`;
  const actionLabel =
    params.primaryMode === "b2b"
      ? "first B2B dispatch"
      : params.primaryMode === "b2c"
        ? "first daily delivery"
        : "first POS bill";

  let subject = `Quick check-in for ${params.storeName} on CounterCub`;
  let headline = `Need any help getting ${params.storeName} running?`;
  let intro = `We noticed your CounterCub workspace is ready, and we wanted to check if you need any help getting started.`;

  if (params.healthStatus === "never_used") {
    subject = `Your ${params.storeName} CounterCub workspace is ready — need a hand logging in?`;
    headline = `Let's get ${params.storeName} set up in 5 minutes`;
    intro = `We saw that you haven't signed into your CounterCub workspace yet. If you had any trouble logging in or want us to import your starter menu/products for you, simply reply to this email.`;
  } else if (params.healthStatus === "browsing_only") {
    subject = `Need help recording your ${actionLabel} on CounterCub?`;
    headline = `Quick setup tip for ${params.storeName}`;
    intro = `We noticed you explored ${params.storeName} on CounterCub recently, and we'd love to help you record your ${actionLabel}. Reply to this email and our team will gladly walk you through it on a quick 5-minute call.`;
  } else if (params.healthStatus === "dormant" || params.healthStatus === "at_risk") {
    subject = `Checking in on ${params.storeName} — anything we can improve?`;
    headline = `We haven't seen ${params.storeName} active recently`;
    intro = `We noticed your team hasn't logged into CounterCub recently. If you ran into any issue, missing feature, or need help configuring your workflow, just reply to this email and we'll fix it right away.`;
  }

  const customParagraph = params.customNote?.trim()
    ? `<p style="margin:0 0 16px;padding:12px 14px;background:#F8FAFC;border-left:3px solid #2563EB;border-radius:6px;color:#0F172A;font-size:14px;line-height:1.5;">${escapeHtml(
        params.customNote.trim()
      ).replace(/\n/g, "<br/>")}</p>`
    : "";

  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#ffffff;color:#0F172A;border:1px solid #E2E8F0;border-radius:14px;">
    <div style="font-size:12px;font-weight:700;color:#2563EB;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px;">CounterCub Support</div>
    <h2 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#0F172A;">${escapeHtml(headline)}</h2>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">Hi ${escapeHtml(params.adminName)},</p>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(intro)}</p>
    ${customParagraph}
    <div style="margin:20px 0;">
      <a href="${escapeHtml(loginUrl)}" style="display:inline-block;background:#2563EB;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 20px;border-radius:10px;">Open ${escapeHtml(params.storeName)} Workspace</a>
    </div>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#64748B;">
      Just reply to this email if you'd like a free 1-on-1 onboarding call.<br/>
      — Team CounterCub
    </p>
  </div>`.trim();

  const text = [
    `Hi ${params.adminName},`,
    "",
    intro,
    params.customNote?.trim() ? `\nNote from CounterCub: ${params.customNote.trim()}` : "",
    "",
    `Open your workspace: ${loginUrl}`,
    "",
    "Just reply to this email if you'd like a free 1-on-1 onboarding call.",
    "— Team CounterCub",
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  return { subject, html, text };
}

/**
 * GET /api/super-admin/activity
 * Aggregates engagement telemetry, active screen time, feature breakdowns,
 * non-financial operational usage counts, and follow-up CRM state across all workspaces.
 *
 * SECURITY: Strictly zero private merchant financial exposure (never queries
 * daily_sales, daily_expenses, or monetary columns).
 */
export async function GET(request: Request) {
  try {
    const auth = await authenticateRequest(request, {
      requireSuperAdmin: true,
      requireAAL2: true,
    });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { supa } = auth;
    const now = new Date();
    const nowMs = now.getTime();
    const todayIso = now.toISOString().slice(0, 10);
    const msPerDay = 24 * 60 * 60 * 1000;
    const thirtyDaysAgoDate = new Date(nowMs - 30 * msPerDay).toISOString().slice(0, 10);
    const sevenDaysAgoMs = nowMs - 7 * msPerDay;
    const fourteenDaysAgoMs = nowMs - 14 * msPerDay;
    const thirtyDaysAgoMs = nowMs - 30 * msPerDay;

    // Build last 14 ISO dates ascending for daily bar series
    const last14Dates: string[] = [];
    for (let i = 13; i >= 0; i--) {
      last14Dates.push(new Date(nowMs - i * msPerDay).toISOString().slice(0, 10));
    }

    const [
      businessesRes,
      profilesRes,
      authUsersRes,
      dailyActivityRes,
      followupsRes,
      ordersRes,
      b2bDispatchesRes,
      b2bPaymentsRes,
      posProductsRes,
      b2bProductsRes,
      customersRes,
      b2bClientsRes,
    ] = await Promise.all([
      supa
        .from("businesses")
        .select("id, name, slug, plan_type, is_active, phone, enabled_modules, created_at")
        .order("created_at", { ascending: false }),
      supa
        .from("profiles")
        .select(
          "id, business_id, email, contact_email, full_name, is_admin, is_stock_manager, is_super_admin, onboarding_completed_at"
        )
        .or("is_super_admin.is.null,is_super_admin.eq.false"),
      supa.auth.admin.listUsers({ page: 1, perPage: 1000 }).catch(() => ({ data: { users: [] }, error: null })),
      supa
        .from("tenant_daily_activity")
        .select(
          "business_id, user_id, activity_date, user_role, active_seconds, session_count, page_views, feature_breakdown, last_seen_at, last_path, device_type"
        )
        .gte("activity_date", thirtyDaysAgoDate),
      supa
        .from("tenant_followups")
        .select(
          "business_id, followup_status, notes, last_contacted_at, last_contact_channel, next_followup_at, history, updated_at"
        ),
      // Operational counts & timestamps ONLY — zero monetary columns!
      supa
        .from("orders")
        .select("business_id, created_at, status")
        .neq("status", "cancelled"),
      supa
        .from("b2b_dispatches")
        .select("business_id, channel, date, created_at"),
      supa
        .from("b2b_payments")
        .select("business_id, channel, date, created_at"),
      supa
        .from("products")
        .select("business_id")
        .or("active.is.null,active.eq.true"),
      supa
        .from("b2b_products")
        .select("business_id, channel")
        .or("is_active.is.null,is_active.eq.true"),
      supa.from("pos_customers").select("business_id, channel"),
      supa.from("b2b_clients").select("business_id, channel"),
    ]);

    if (businessesRes.error) {
      return NextResponse.json({ error: businessesRes.error.message }, { status: 500 });
    }

    const telemetryMigrationReady = !dailyActivityRes.error && !followupsRes.error;
    const dailyRows = dailyActivityRes.error ? [] : dailyActivityRes.data || [];
    const followupRows = followupsRes.error ? [] : followupsRes.data || [];

    // Index auth.users.last_sign_in_at by userId
    const lastSignInByUser = new Map<string, string | null>();
    for (const u of (authUsersRes?.data?.users || []) as Array<{ id: string; last_sign_in_at?: string | null }>) {
      if (u?.id) lastSignInByUser.set(u.id, u.last_sign_in_at || null);
    }

    // Group profiles by business_id
    const profilesByBiz = new Map<string, any[]>();
    for (const p of profilesRes.data || []) {
      if (!p?.business_id) continue;
      const list = profilesByBiz.get(p.business_id) || [];
      list.push(p);
      profilesByBiz.set(p.business_id, list);
    }

    // Index followups by business_id
    const followupByBiz = new Map<string, any>();
    for (const f of followupRows) {
      if (f?.business_id) followupByBiz.set(f.business_id, f);
    }

    // Index daily activity rows by business_id
    const activityByBiz = new Map<string, any[]>();
    for (const row of dailyRows) {
      if (!row?.business_id) continue;
      const list = activityByBiz.get(row.business_id) || [];
      list.push(row);
      activityByBiz.set(row.business_id, list);
    }

    // Index operational counts by business_id (timestamps & counts only)
    type OpsCounter = {
      posOrdersTotal: number;
      posOrders7d: number;
      posOrders30d: number;
      posLastAt: string | null;
      b2bDispatchesTotal: number;
      b2bDispatches7d: number;
      b2bDispatches30d: number;
      b2bLastAt: string | null;
      b2cDeliveriesTotal: number;
      b2cDeliveries7d: number;
      b2cDeliveries30d: number;
      b2cLastAt: string | null;
      posProducts: number;
      b2bProducts: number;
      b2cProducts: number;
      posCustomers: number;
      b2bClients: number;
      b2cClients: number;
      dailyActionsByDate: Record<string, number>;
    };

    const opsByBiz = new Map<string, OpsCounter>();
    const getOps = (bizId: string): OpsCounter => {
      let entry = opsByBiz.get(bizId);
      if (!entry) {
        entry = {
          posOrdersTotal: 0,
          posOrders7d: 0,
          posOrders30d: 0,
          posLastAt: null,
          b2bDispatchesTotal: 0,
          b2bDispatches7d: 0,
          b2bDispatches30d: 0,
          b2bLastAt: null,
          b2cDeliveriesTotal: 0,
          b2cDeliveries7d: 0,
          b2cDeliveries30d: 0,
          b2cLastAt: null,
          posProducts: 0,
          b2bProducts: 0,
          b2cProducts: 0,
          posCustomers: 0,
          b2bClients: 0,
          b2cClients: 0,
          dailyActionsByDate: {},
        };
        opsByBiz.set(bizId, entry);
      }
      return entry;
    };

    const bumpDailyAction = (ops: OpsCounter, iso: string | null | undefined) => {
      if (!iso) return;
      const d = String(iso).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        ops.dailyActionsByDate[d] = (ops.dailyActionsByDate[d] || 0) + 1;
      }
    };

    for (const o of ordersRes.data || []) {
      if (!o?.business_id) continue;
      const ops = getOps(o.business_id);
      ops.posOrdersTotal += 1;
      const ts = parseIsoMs(o.created_at);
      if (Number.isFinite(ts)) {
        if (ts >= sevenDaysAgoMs) ops.posOrders7d += 1;
        if (ts >= thirtyDaysAgoMs) ops.posOrders30d += 1;
        ops.posLastAt = maxIso(ops.posLastAt, o.created_at);
        bumpDailyAction(ops, o.created_at);
      }
    }

    for (const d of b2bDispatchesRes.data || []) {
      if (!d?.business_id) continue;
      const ops = getOps(d.business_id);
      const isB2c = String(d.channel || "b2b").toLowerCase() === "b2c";
      const iso = d.created_at || (d.date ? `${d.date}T12:00:00.000Z` : null);
      const ts = parseIsoMs(iso);
      bumpDailyAction(ops, d.date || d.created_at);

      if (isB2c) {
        ops.b2cDeliveriesTotal += 1;
        if (Number.isFinite(ts)) {
          if (ts >= sevenDaysAgoMs) ops.b2cDeliveries7d += 1;
          if (ts >= thirtyDaysAgoMs) ops.b2cDeliveries30d += 1;
          ops.b2cLastAt = maxIso(ops.b2cLastAt, iso);
        }
      } else {
        ops.b2bDispatchesTotal += 1;
        if (Number.isFinite(ts)) {
          if (ts >= sevenDaysAgoMs) ops.b2bDispatches7d += 1;
          if (ts >= thirtyDaysAgoMs) ops.b2bDispatches30d += 1;
          ops.b2bLastAt = maxIso(ops.b2bLastAt, iso);
        }
      }
    }

    for (const p of b2bPaymentsRes.data || []) {
      if (!p?.business_id) continue;
      const ops = getOps(p.business_id);
      const isB2c = String(p.channel || "b2b").toLowerCase() === "b2c";
      const iso = p.created_at || (p.date ? `${p.date}T12:00:00.000Z` : null);
      bumpDailyAction(ops, p.date || p.created_at);
      if (isB2c) {
        ops.b2cLastAt = maxIso(ops.b2cLastAt, iso);
      } else {
        ops.b2bLastAt = maxIso(ops.b2bLastAt, iso);
      }
    }

    for (const prod of posProductsRes.data || []) {
      if (prod?.business_id) getOps(prod.business_id).posProducts += 1;
    }
    for (const prod of b2bProductsRes.data || []) {
      if (!prod?.business_id) continue;
      const ops = getOps(prod.business_id);
      if (String(prod.channel || "b2b").toLowerCase() === "b2c") ops.b2cProducts += 1;
      else ops.b2bProducts += 1;
    }
    for (const c of customersRes.data || []) {
      if (!c?.business_id) continue;
      if (!c.channel || String(c.channel).toLowerCase() === "pos") {
        getOps(c.business_id).posCustomers += 1;
      }
    }
    for (const c of b2bClientsRes.data || []) {
      if (!c?.business_id) continue;
      const ops = getOps(c.business_id);
      if (String(c.channel || "b2b").toLowerCase() === "b2c") ops.b2cClients += 1;
      else ops.b2bClients += 1;
    }

    const clients: ClientActivityReport[] = [];

    for (const biz of businessesRes.data || []) {
      const mods = (biz.enabled_modules || {}) as Record<string, any>;
      const primaryMode = getPrimaryMode(mods);
      const bizProfiles = profilesByBiz.get(biz.id) || [];
      const bizDaily = activityByBiz.get(biz.id) || [];
      const ops = getOps(biz.id);

      // Fallback counts from legacy embedded JSONB arrays (counts & dates only — never exposed!)
      let fallbackB2bProducts = 0;
      let fallbackB2bClients = 0;
      let fallbackB2bActions = 0;
      if (primaryMode === "b2b" && mods._b2b_data) {
        if (ops.b2bProducts === 0 && Array.isArray(mods._b2b_data.products)) {
          fallbackB2bProducts = mods._b2b_data.products.filter((x: any) => x?.is_active !== false).length;
        }
        if (ops.b2bClients === 0 && Array.isArray(mods._b2b_data.clients)) {
          fallbackB2bClients = mods._b2b_data.clients.length;
        }
        if (ops.b2bDispatchesTotal === 0 && Array.isArray(mods._b2b_data.invoices)) {
          fallbackB2bActions = mods._b2b_data.invoices.length;
        }
      }

      let fallbackB2cProducts = 0;
      let fallbackB2cClients = 0;
      let fallbackB2cActions = 0;
      if (primaryMode === "b2c" && mods._b2c_data) {
        if (ops.b2cProducts === 0 && Array.isArray(mods._b2c_data.products)) {
          fallbackB2cProducts = mods._b2c_data.products.filter((x: any) => x?.is_active !== false).length;
        }
        if (ops.b2cClients === 0 && Array.isArray(mods._b2c_data.customers)) {
          fallbackB2cClients = mods._b2c_data.customers.length;
        }
        if (ops.b2cDeliveriesTotal === 0 && Array.isArray(mods._b2c_data.deliveries)) {
          fallbackB2cActions = mods._b2c_data.deliveries.length;
        }
      }

      const actionsTotal =
        primaryMode === "b2b"
          ? ops.b2bDispatchesTotal + fallbackB2bActions
          : primaryMode === "b2c"
            ? ops.b2cDeliveriesTotal + fallbackB2cActions
            : ops.posOrdersTotal;

      const actions7d =
        primaryMode === "b2b"
          ? ops.b2bDispatches7d
          : primaryMode === "b2c"
            ? ops.b2cDeliveries7d
            : ops.posOrders7d;

      const actions30d =
        primaryMode === "b2b"
          ? ops.b2bDispatches30d
          : primaryMode === "b2c"
            ? ops.b2cDeliveries30d
            : ops.posOrders30d;

      const lastActionAt =
        primaryMode === "b2b"
          ? ops.b2bLastAt
          : primaryMode === "b2c"
            ? ops.b2cLastAt
            : ops.posLastAt;

      const productsCount =
        primaryMode === "b2b"
          ? ops.b2bProducts + fallbackB2bProducts
          : primaryMode === "b2c"
            ? ops.b2cProducts + fallbackB2cProducts
            : ops.posProducts;

      const customersCount =
        primaryMode === "b2b"
          ? ops.b2bClients + fallbackB2bClients
          : primaryMode === "b2c"
            ? ops.b2cClients + fallbackB2cClients
            : ops.posCustomers;

      // Aggregate screen time, sessions, daily series, feature breakdown & per-user stats
      let activeSecondsToday = 0;
      let activeSeconds7d = 0;
      let activeSecondsPrior7d = 0;
      let activeSeconds30d = 0;
      let sessions7d = 0;
      let sessions30d = 0;
      let lastSeenFromTelemetry: string | null = null;
      let lastDeviceType: string | null = null;
      let lastPath: string | null = null;

      const activeDaySet = new Set<string>();
      const dailyMap = new Map<string, { seconds: number; sessions: number }>();
      const featureMap = new Map<string, { seconds: number; views: number }>();
      const userStatsMap = new Map<
        string,
        { sec7d: number; sec30d: number; lastSeenAt: string | null }
      >();

      for (const row of bizDaily) {
        const sec = Math.max(0, Number(row.active_seconds) || 0);
        const sess = Math.max(0, Number(row.session_count) || 0);
        const rowDate = String(row.activity_date || "");
        const rowMs = Date.parse(`${rowDate}T12:00:00.000Z`);

        if (sec > 0 || sess > 0) activeDaySet.add(rowDate);
        activeSeconds30d += sec;
        sessions30d += sess;

        if (rowDate === todayIso) {
          activeSecondsToday += sec;
        }
        if (Number.isFinite(rowMs)) {
          if (rowMs >= sevenDaysAgoMs) {
            activeSeconds7d += sec;
            sessions7d += sess;
          } else if (rowMs >= fourteenDaysAgoMs) {
            activeSecondsPrior7d += sec;
          }
        }

        const prevDaily = dailyMap.get(rowDate) || { seconds: 0, sessions: 0 };
        dailyMap.set(rowDate, {
          seconds: prevDaily.seconds + sec,
          sessions: prevDaily.sessions + sess,
        });

        // Track latest heartbeat metadata
        if (row.last_seen_at) {
          const prevMs = parseIsoMs(lastSeenFromTelemetry);
          const curMs = parseIsoMs(row.last_seen_at);
          if (!Number.isFinite(prevMs) || (Number.isFinite(curMs) && curMs > prevMs)) {
            lastSeenFromTelemetry = row.last_seen_at;
            lastDeviceType = row.device_type || lastDeviceType;
            lastPath = row.last_path || lastPath;
          }
        }

        // Merge feature breakdown
        if (row.feature_breakdown && typeof row.feature_breakdown === "object") {
          for (const [fKey, fVal] of Object.entries(
            row.feature_breakdown as Record<string, { seconds?: number; views?: number }>
          )) {
            const prevF = featureMap.get(fKey) || { seconds: 0, views: 0 };
            featureMap.set(fKey, {
              seconds: prevF.seconds + Math.max(0, Number(fVal?.seconds) || 0),
              views: prevF.views + Math.max(0, Number(fVal?.views) || 0),
            });
          }
        }

        // Per-user rollup
        if (row.user_id) {
          const uPrev = userStatsMap.get(row.user_id) || {
            sec7d: 0,
            sec30d: 0,
            lastSeenAt: null,
          };
          uPrev.sec30d += sec;
          if (Number.isFinite(rowMs) && rowMs >= sevenDaysAgoMs) {
            uPrev.sec7d += sec;
          }
          uPrev.lastSeenAt = maxIso(uPrev.lastSeenAt, row.last_seen_at);
          userStatsMap.set(row.user_id, uPrev);
        }
      }

      // Combine profiles with auth.users.last_sign_in_at
      let adminEmail = "None";
      let staffCount = 0;
      let completedOnboarding = false;
      let hasSignedIn = false;
      let latestAuthSignIn: string | null = null;

      const teamActivity: TeamMemberActivity[] = bizProfiles.map((p) => {
        if (p.is_admin && adminEmail === "None" && p.email) {
          adminEmail = p.contact_email || p.email;
        }
        if (!p.is_admin) staffCount += 1;
        if (p.onboarding_completed_at) completedOnboarding = true;

        const authSignIn = lastSignInByUser.get(p.id) || null;
        if (authSignIn) {
          hasSignedIn = true;
          latestAuthSignIn = maxIso(latestAuthSignIn, authSignIn);
        }

        const uStats = userStatsMap.get(p.id);
        const memberLastSeen = maxIso(uStats?.lastSeenAt, authSignIn);

        return {
          userId: p.id,
          email: p.contact_email || p.email || "user",
          role: p.is_admin ? "admin" : p.is_stock_manager ? "stock_manager" : "staff",
          lastSeenAt: memberLastSeen,
          activeSeconds7d: uStats?.sec7d || 0,
          activeSeconds30d: uStats?.sec30d || 0,
          completedOnboarding: Boolean(p.onboarding_completed_at),
        };
      });

      teamActivity.sort((a, b) => {
        if (a.role === "admin" && b.role !== "admin") return -1;
        if (b.role === "admin" && a.role !== "admin") return 1;
        return (b.activeSeconds7d || 0) - (a.activeSeconds7d || 0);
      });

      const effectiveLastSeenAt = maxIso(
        maxIso(lastSeenFromTelemetry, latestAuthSignIn),
        lastActionAt
      );

      const evaluation = evaluateClientEngagementHealth({
        planType: biz.plan_type || "free",
        primaryMode,
        createdAt: biz.created_at,
        lastSeenAt: effectiveLastSeenAt,
        lastActionAt,
        activeSecondsToday,
        activeSeconds7d,
        activeSecondsPrior7d,
        activeSeconds30d,
        activeDays30d: activeDaySet.size,
        sessions30d,
        actions7d,
        actions30d,
        actionsTotal,
        productsCount,
        customersCount,
        staffCount,
        completedOnboarding,
        hasSignedIn,
        nowMs,
      });

      const dailySeries14d: DailyActivityPoint[] = last14Dates.map((d) => {
        const entry = dailyMap.get(d);
        return {
          date: d,
          activeMinutes: entry ? Math.round(entry.seconds / 60) : 0,
          sessions: entry?.sessions || 0,
          actions: ops.dailyActionsByDate[d] || 0,
        };
      });

      const totalFeatureSeconds = Array.from(featureMap.values()).reduce(
        (sum, x) => sum + x.seconds,
        0
      );
      const totalFeatureViews = Array.from(featureMap.values()).reduce(
        (sum, x) => sum + x.views,
        0
      );

      const featureBreakdown30d: FeatureUsageItem[] = Array.from(featureMap.entries())
        .map(([featureKey, val]) => {
          const pct =
            totalFeatureSeconds > 0
              ? Math.round((val.seconds / totalFeatureSeconds) * 100)
              : totalFeatureViews > 0
                ? Math.round((val.views / totalFeatureViews) * 100)
                : 0;
          return {
            featureKey,
            label:
              FEATURE_AREA_LABELS[featureKey as FeatureAreaKey] || featureKey,
            seconds: val.seconds,
            views: val.views,
            percentage: pct,
          };
        })
        .sort((a, b) => b.seconds - a.seconds || b.views - a.views);

      const rawFollowup = followupByBiz.get(biz.id);
      const followup: ClientFollowupState = {
        status: (rawFollowup?.followup_status as FollowupStatus) || "none",
        notes: String(rawFollowup?.notes || ""),
        lastContactedAt: rawFollowup?.last_contacted_at || null,
        lastContactChannel:
          (rawFollowup?.last_contact_channel as FollowupChannel) || null,
        nextFollowupAt: rawFollowup?.next_followup_at || null,
        history: Array.isArray(rawFollowup?.history) ? rawFollowup.history : [],
        updatedAt: rawFollowup?.updated_at || null,
      };

      const sanitizedPhone = sanitizeBusinessPhone(
        biz.phone || mods.gpay_number || "",
        biz.id
      );

      const actionLabels = getPrimaryActionLabel(primaryMode);

      clients.push({
        businessId: biz.id,
        name: biz.name,
        slug: biz.slug,
        planType: biz.plan_type || "free",
        isActive: Boolean(biz.is_active),
        primaryMode,
        createdAt: biz.created_at,
        adminEmail,
        sanitizedPhone,
        ...evaluation,
        activeSecondsToday,
        activeSeconds7d,
        activeSeconds30d,
        activeDays30d: activeDaySet.size,
        sessions7d,
        sessions30d,
        lastSeenAt: effectiveLastSeenAt,
        lastDeviceType,
        lastPath,
        dailySeries14d,
        featureBreakdown30d,
        realUsage: {
          primaryActionLabel: actionLabels.plural,
          actions7d,
          actions30d,
          actionsTotal,
          productsCount,
          customersCount,
          staffCount,
          lastActionAt,
        },
        teamActivity,
        followup,
      });
    }

    // Platform summary metrics
    const activeStores = clients.filter((c) => c.isActive);
    const healthyCount = activeStores.filter((c) => c.healthStatus === "healthy").length;
    const freeAtRiskCount = activeStores.filter(
      (c) => c.planType.toLowerCase() === "free" && c.needsFollowup
    ).length;
    const needsFollowupCount = activeStores.filter((c) => c.needsFollowup).length;
    const neverUsedCount = activeStores.filter((c) => c.healthStatus === "never_used").length;
    const browsingOnlyCount = activeStores.filter((c) => c.healthStatus === "browsing_only").length;
    const dormantOrRiskCount = activeStores.filter(
      (c) => c.healthStatus === "at_risk" || c.healthStatus === "dormant"
    ).length;
    const totalActiveSeconds7d = activeStores.reduce((s, c) => s + c.activeSeconds7d, 0);
    const contactedThisWeekCount = activeStores.filter((c) => {
      const ts = parseIsoMs(c.followup.lastContactedAt);
      return Number.isFinite(ts) && ts >= sevenDaysAgoMs;
    }).length;

    return NextResponse.json(
      {
        telemetryMigrationReady,
        summary: {
          totalActiveStores: activeStores.length,
          healthyCount,
          freeAtRiskCount,
          needsFollowupCount,
          neverUsedCount,
          browsingOnlyCount,
          dormantOrRiskCount,
          totalActiveSeconds7d,
          contactedThisWeekCount,
        },
        clients,
      },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
        },
      }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/super-admin/activity
 * Actions:
 *  - `save_followup`: Persist Super Admin follow-up status, notes, channel & next date
 *  - `preview_checkin_email`: Build preview HTML/subject for a client check-in email
 *  - `send_checkin_email`: Dispatch check-in email via Resend & log touchpoint
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticateRequest(request, {
      requireSuperAdmin: true,
      requireAAL2: true,
    });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { supa, user: caller } = auth;
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "").trim();
    const businessId = String(body?.businessId || "").trim();

    if (!isValidUuid(businessId)) {
      return NextResponse.json({ error: "Valid businessId UUID is required." }, { status: 400 });
    }

    const clientMeta = extractClientMetadata(request);

    if (action === "save_followup") {
      const rawStatus = String(body?.status || "none").trim() as FollowupStatus;
      if (!VALID_FOLLOWUP_STATUSES.has(rawStatus)) {
        return NextResponse.json({ error: "Invalid follow-up status." }, { status: 400 });
      }

      const rawChannel = body?.channel ? (String(body.channel).trim() as FollowupChannel) : null;
      const channel: FollowupChannel | null =
        rawChannel && VALID_FOLLOWUP_CHANNELS.has(rawChannel) ? rawChannel : null;

      const notes = String(body?.notes || "").trim().slice(0, 1000);
      const nextFollowupAt =
        typeof body?.nextFollowupAt === "string" && body.nextFollowupAt.trim()
          ? new Date(body.nextFollowupAt.trim()).toISOString()
          : null;

      const { data: existing, error: existingErr } = await supa
        .from("tenant_followups")
        .select("*")
        .eq("business_id", businessId)
        .maybeSingle();

      if (existingErr && existingErr.message?.toLowerCase().includes("does not exist")) {
        return NextResponse.json(
          {
            error:
              "Activity monitor SQL migration (202612300001_client_activity_monitor.up.sql) has not been applied yet.",
          },
          { status: 503 }
        );
      }

      const nowIso = new Date().toISOString();
      const prevHistory: FollowupHistoryEntry[] = Array.isArray(existing?.history)
        ? existing.history
        : [];

      const shouldRecordTouchpoint = Boolean(channel || notes || rawStatus !== existing?.followup_status);
      const nextHistory: FollowupHistoryEntry[] = shouldRecordTouchpoint
        ? [
            {
              at: nowIso,
              channel: channel || "note",
              status: rawStatus,
              note: notes || `Updated status to ${rawStatus.replace("_", " ")}`,
              actorEmail: caller.email,
            },
            ...prevHistory,
          ].slice(0, 30)
        : prevHistory;

      const contactedChannels = new Set<FollowupChannel>(["call", "whatsapp", "email"]);
      const didContactNow = Boolean(
        (channel && contactedChannels.has(channel)) || rawStatus === "contacted"
      );

      const upsertPayload = {
        business_id: businessId,
        followup_status: rawStatus,
        notes,
        last_contacted_at: didContactNow ? nowIso : existing?.last_contacted_at || null,
        last_contact_channel: channel || existing?.last_contact_channel || null,
        next_followup_at: nextFollowupAt,
        history: nextHistory,
        updated_by: caller.id,
        updated_at: nowIso,
      };

      const { data: saved, error: saveErr } = await supa
        .from("tenant_followups")
        .upsert(upsertPayload, { onConflict: "business_id" })
        .select("*")
        .single();

      if (saveErr) {
        return NextResponse.json({ error: saveErr.message }, { status: 500 });
      }

      await logAuditEvent({
        businessId,
        actorId: caller.id,
        actorEmail: caller.email,
        action: "CLIENT_FOLLOWUP_LOGGED",
        targetType: "business",
        targetId: businessId,
        details: {
          followup_status: rawStatus,
          channel: channel || "note",
        },
        ...clientMeta,
      });

      return NextResponse.json({
        ok: true,
        followup: {
          status: saved.followup_status,
          notes: saved.notes,
          lastContactedAt: saved.last_contacted_at,
          lastContactChannel: saved.last_contact_channel,
          nextFollowupAt: saved.next_followup_at,
          history: saved.history || [],
          updatedAt: saved.updated_at,
        },
      });
    }

    if (action === "preview_checkin_email" || action === "send_checkin_email") {
      const contact = await resolveStoreAdminContact(supa, businessId);
      if (!contact || !contact.contactEmail) {
        return NextResponse.json(
          { error: "No valid external Store Admin email found for this workspace." },
          { status: 400 }
        );
      }

      const { data: biz } = await supa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", businessId)
        .maybeSingle();

      const primaryMode = getPrimaryMode(biz?.enabled_modules as Record<string, any>);
      const healthStatus = (String(body?.healthStatus || "browsing_only") as ClientHealthStatus);
      const customNote = typeof body?.customNote === "string" ? body.customNote.slice(0, 600) : "";

      const emailContent = buildCheckinEmailContent({
        storeName: contact.storeName,
        slug: contact.slug,
        adminName: contact.adminName,
        healthStatus,
        primaryMode,
        customNote,
      });

      if (action === "preview_checkin_email") {
        return NextResponse.json({
          ok: true,
          recipientEmail: contact.contactEmail,
          adminName: contact.adminName,
          storeName: contact.storeName,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text,
        });
      }

      // Rate limit manual check-in emails (max 20 per 10 min)
      const rate = checkRateLimit(`client_checkin_email:${caller.id}`, 20, 10 * 60_000);
      if (!rate.allowed) {
        return NextResponse.json(
          { error: "Rate limit exceeded. Please wait before sending more check-in emails." },
          { status: 429 }
        );
      }

      const sendRes = await sendTransactionalEmail({
        to: [contact.contactEmail],
        from: COUNTERCUB_EMAIL_FROM,
        replyTo: COUNTERCUB_EMAIL_REPLY_TO,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
        tags: [
          { name: "category", value: "client_checkin" },
          { name: "business_id", value: businessId },
        ],
      });

      if (!sendRes.ok) {
        return NextResponse.json({ ok: false, error: sendRes.error }, { status: sendRes.statusCode });
      }

      // Auto-log email touchpoint into tenant_followups (best-effort if migrated)
      const nowIso = new Date().toISOString();
      try {
        const { data: existing } = await supa
          .from("tenant_followups")
          .select("*")
          .eq("business_id", businessId)
          .maybeSingle();

        const prevHistory: FollowupHistoryEntry[] = Array.isArray(existing?.history)
          ? existing.history
          : [];
        const entry: FollowupHistoryEntry = {
          at: nowIso,
          channel: "email",
          status: "contacted",
          note: customNote.trim()
            ? `Sent check-in email: "${customNote.trim().slice(0, 120)}"`
            : `Sent check-in email (${emailContent.subject})`,
          actorEmail: caller.email,
        };

        await supa.from("tenant_followups").upsert(
          {
            business_id: businessId,
            followup_status: "contacted",
            notes: existing?.notes || "",
            last_contacted_at: nowIso,
            last_contact_channel: "email",
            next_followup_at: existing?.next_followup_at || null,
            history: [entry, ...prevHistory].slice(0, 30),
            updated_by: caller.id,
            updated_at: nowIso,
          },
          { onConflict: "business_id" }
        );
      } catch {
        // Non-fatal if migration pending
      }

      await logAuditEvent({
        businessId,
        actorId: caller.id,
        actorEmail: caller.email,
        action: "CLIENT_CHECKIN_EMAIL_SENT",
        targetType: "business",
        targetId: businessId,
        details: {
          recipient_email: contact.contactEmail,
          subject: emailContent.subject,
          message_id: sendRes.messageId,
        },
        ...clientMeta,
      });

      return NextResponse.json({
        ok: true,
        messageId: sendRes.messageId,
        recipientEmail: contact.contactEmail,
      });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
