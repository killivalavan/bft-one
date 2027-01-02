/**
 * CounterCub — Client Activity, Real-Usage & Churn-Risk Classification Engine
 *
 * Pure deterministic helpers shared by the client heartbeat tracker,
 * Super Admin Activity Monitor API, and UI components.
 * Zero private merchant financial figures (₹ totals/margins) are ever processed here.
 */

export type FeatureAreaKey =
  | "dashboard"
  | "pos_billing"
  | "b2b_dispatch"
  | "b2b_ledgers"
  | "b2c_route"
  | "products_inventory"
  | "finance_reports"
  | "team_staff"
  | "workspace_settings";

export const FEATURE_AREA_LABELS: Record<FeatureAreaKey, string> = {
  dashboard: "Dashboard",
  pos_billing: "POS Billing & Orders",
  b2b_dispatch: "B2B Quick Dispatch",
  b2b_ledgers: "B2B Client Ledgers & Payments",
  b2c_route: "B2C Daily Route & Deliveries",
  products_inventory: "Products & Inventory",
  finance_reports: "Finance & Reports",
  team_staff: "Team, Timesheets & HR",
  workspace_settings: "Store Settings & Support",
};

export const ALLOWED_FEATURE_AREA_KEYS = new Set<string>(
  Object.keys(FEATURE_AREA_LABELS)
);

export type ClientHealthStatus =
  | "never_used"
  | "browsing_only"
  | "at_risk"
  | "dormant"
  | "healthy";

export type FollowupStatus =
  | "none"
  | "needs_followup"
  | "contacted"
  | "waiting_reply"
  | "healthy"
  | "churned";

export type FollowupChannel = "call" | "whatsapp" | "email" | "note";

export type PrimaryMode = "pos" | "b2b" | "b2c";

export interface AdoptionMilestones {
  signedIn: boolean;
  completedOnboarding: boolean;
  addedCatalog: boolean;
  addedCustomersOrStaff: boolean;
  recordedFirstTransaction: boolean;
}

export interface EngagementEvaluationInput {
  planType: string;
  primaryMode: PrimaryMode;
  createdAt: string;
  lastSeenAt: string | null;
  lastActionAt: string | null;
  activeSecondsToday: number;
  activeSeconds7d: number;
  activeSecondsPrior7d: number;
  activeSeconds30d: number;
  activeDays30d: number;
  sessions30d: number;
  actions7d: number;
  actions30d: number;
  actionsTotal: number;
  productsCount: number;
  customersCount: number;
  staffCount: number;
  completedOnboarding: boolean;
  hasSignedIn: boolean;
  nowMs?: number;
}

export interface EngagementEvaluationResult {
  healthStatus: ClientHealthStatus;
  churnRiskScore: number;
  needsFollowup: boolean;
  reasonSummary: string;
  daysSinceSignup: number;
  daysSinceLastSeen: number | null;
  daysSinceLastAction: number | null;
  adoptionMilestones: AdoptionMilestones;
  adoptionScore: number; // 0..4
}

/**
 * Maps any workspace pathname into a clean, privacy-safe feature bucket.
 */
export function classifyFeatureArea(pathname: string | null | undefined): FeatureAreaKey {
  const path = String(pathname || "/").split("?")[0].toLowerCase();

  if (path === "/" || path === "/dashboard") return "dashboard";

  // B2C Delivery Mode
  if (path.startsWith("/b2c/products")) return "products_inventory";
  if (path.startsWith("/b2c")) return "b2c_route";

  // B2B Wholesale Mode
  if (path.startsWith("/b2b/products") || path.startsWith("/b2b/smart-import")) {
    return "products_inventory";
  }
  if (
    path.startsWith("/b2b/customers") ||
    path.startsWith("/b2b/payments") ||
    path.startsWith("/b2b/broadcasts")
  ) {
    return "b2b_ledgers";
  }
  if (path.startsWith("/b2b/reports") || path.startsWith("/b2b/expenses")) {
    return "finance_reports";
  }
  if (path.startsWith("/b2b/users")) return "team_staff";
  if (path.startsWith("/b2b/store") || path.startsWith("/b2b/support")) {
    return "workspace_settings";
  }
  if (path.startsWith("/b2b") || path.startsWith("/baker")) {
    return "b2b_dispatch";
  }

  // POS & Retail Mode
  if (
    path.startsWith("/billing") ||
    path.startsWith("/orders") ||
    path.startsWith("/daily-sales") ||
    path.startsWith("/customers")
  ) {
    return "pos_billing";
  }
  if (
    path.startsWith("/products") ||
    path.startsWith("/inventory") ||
    path.startsWith("/stock") ||
    path.startsWith("/smart-import")
  ) {
    return "products_inventory";
  }
  if (
    path.startsWith("/invoices") ||
    path.startsWith("/sales") ||
    path.startsWith("/expenses") ||
    path.startsWith("/admin/sales")
  ) {
    return "finance_reports";
  }
  if (
    path.startsWith("/timesheet") ||
    path.startsWith("/admin/fill-timesheet") ||
    path.startsWith("/admin/users") ||
    path.startsWith("/mysalary") ||
    path.startsWith("/deductions") ||
    path.startsWith("/calendar") ||
    path.startsWith("/contacts") ||
    path.startsWith("/notice-board")
  ) {
    return "team_staff";
  }
  if (
    path.startsWith("/admin/store") ||
    path.startsWith("/admin/subscription") ||
    path.startsWith("/admin/support") ||
    path.startsWith("/profile") ||
    path.startsWith("/notifications")
  ) {
    return "workspace_settings";
  }

  return "dashboard";
}

export function getPrimaryActionLabel(mode: PrimaryMode): {
  singular: string;
  plural: string;
} {
  if (mode === "b2b") return { singular: "dispatch", plural: "dispatches" };
  if (mode === "b2c") return { singular: "delivery", plural: "deliveries" };
  return { singular: "bill", plural: "bills" };
}

export function formatActiveDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  if (safe === 0) return "0m";
  if (safe < 60) return "< 1m";
  const totalMinutes = Math.round(safe / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function formatRelativeActivityTime(
  isoString: string | null | undefined,
  nowMs = Date.now()
): string {
  if (!isoString) return "Never";
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return "Never";
  const diffMs = Math.max(0, nowMs - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 2) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

/**
 * Classifies a workspace into an actionable engagement & churn-risk state.
 */
export function evaluateClientEngagementHealth(
  input: EngagementEvaluationInput
): EngagementEvaluationResult {
  const nowMs = input.nowMs ?? Date.now();
  const msPerDay = 24 * 60 * 60 * 1000;
  const createdMs = Date.parse(input.createdAt);
  const daysSinceSignup = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((nowMs - createdMs) / msPerDay))
    : 0;

  const lastSeenMs = input.lastSeenAt ? Date.parse(input.lastSeenAt) : NaN;
  const daysSinceLastSeen = Number.isFinite(lastSeenMs)
    ? Math.max(0, Math.floor((nowMs - lastSeenMs) / msPerDay))
    : null;

  const lastActionMs = input.lastActionAt ? Date.parse(input.lastActionAt) : NaN;
  const daysSinceLastAction = Number.isFinite(lastActionMs)
    ? Math.max(0, Math.floor((nowMs - lastActionMs) / msPerDay))
    : null;

  const isFree = String(input.planType || "free").toLowerCase() === "free";
  const actionLabels = getPrimaryActionLabel(input.primaryMode);

  const signedIn =
    input.hasSignedIn ||
    input.sessions30d > 0 ||
    input.activeSeconds30d > 0 ||
    daysSinceLastSeen !== null ||
    input.actionsTotal > 0;

  const adoptionMilestones: AdoptionMilestones = {
    signedIn,
    completedOnboarding: Boolean(input.completedOnboarding),
    addedCatalog: input.productsCount > 0,
    addedCustomersOrStaff: input.customersCount > 0 || input.staffCount > 0,
    recordedFirstTransaction: input.actionsTotal > 0,
  };

  const adoptionScore =
    (adoptionMilestones.signedIn ? 1 : 0) +
    (adoptionMilestones.completedOnboarding ? 1 : 0) +
    (adoptionMilestones.addedCatalog ? 1 : 0) +
    (adoptionMilestones.recordedFirstTransaction ? 1 : 0);

  const planPrefix = isFree ? "Free plan" : `${String(input.planType || "pro").toUpperCase()} plan`;

  // 1. NEVER LOGGED IN
  if (!signedIn && input.actionsTotal === 0) {
    const risk = Math.min(100, 75 + Math.min(20, daysSinceSignup * 3) + (isFree ? 5 : 0));
    const ageLabel =
      daysSinceSignup === 0
        ? "Onboarded today"
        : daysSinceSignup === 1
          ? "Onboarded yesterday"
          : `Onboarded ${daysSinceSignup}d ago`;
    return {
      healthStatus: "never_used",
      churnRiskScore: risk,
      needsFollowup: true,
      reasonSummary: `${planPrefix} · ${ageLabel} · Never logged in yet.`,
      daysSinceSignup,
      daysSinceLastSeen,
      daysSinceLastAction,
      adoptionMilestones,
      adoptionScore,
    };
  }

  // Most recent signal (either screen activity or operational action)
  const effectiveDaysInactive =
    daysSinceLastSeen !== null && daysSinceLastAction !== null
      ? Math.min(daysSinceLastSeen, daysSinceLastAction)
      : daysSinceLastSeen ?? daysSinceLastAction;

  // 2. DORMANT (14+ days with zero logins and zero operational actions)
  if (effectiveDaysInactive !== null && effectiveDaysInactive >= 14) {
    const risk = Math.min(100, 82 + Math.min(13, Math.floor((effectiveDaysInactive - 14) / 2)) + (isFree ? 5 : 0));
    const priorNote =
      input.actionsTotal > 0
        ? `${input.actionsTotal} prior ${input.actionsTotal === 1 ? actionLabels.singular : actionLabels.plural}`
        : `0 ${actionLabels.plural} ever recorded`;
    return {
      healthStatus: "dormant",
      churnRiskScore: risk,
      needsFollowup: true,
      reasonSummary: `${planPrefix} · No activity for ${effectiveDaysInactive}d (${priorNote}).`,
      daysSinceSignup,
      daysSinceLastSeen,
      daysSinceLastAction,
      adoptionMilestones,
      adoptionScore,
    };
  }

  // 3. BROWSING / EXPLORING ONLY (logged in or spent time, but 0 real transactions ever)
  if (input.actionsTotal === 0) {
    const timeStr = formatActiveDuration(input.activeSeconds30d);
    const catalogNote =
      input.productsCount > 0 ? `${input.productsCount} items added` : "no catalog setup";
    const risk = Math.min(
      95,
      60 + Math.min(20, daysSinceSignup * 3) + (isFree ? 10 : 0) + (effectiveDaysInactive && effectiveDaysInactive >= 7 ? 10 : 0)
    );
    return {
      healthStatus: "browsing_only",
      churnRiskScore: risk,
      needsFollowup: true,
      reasonSummary: `${planPrefix} · Logged in (${timeStr} tracked, ${catalogNote}) · 0 ${actionLabels.plural} created yet.`,
      daysSinceSignup,
      daysSinceLastSeen,
      daysSinceLastAction,
      adoptionMilestones,
      adoptionScore,
    };
  }

  // 4. SLIPPING / AT RISK (7–13 days inactive, OR had prior real usage but 0 actions in last 7d & steep drop)
  const isInactive7To13 = effectiveDaysInactive !== null && effectiveDaysInactive >= 7;
  const noRecentOperationalActions =
    input.actions7d === 0 && (daysSinceLastAction === null || daysSinceLastAction >= 7);

  if (isInactive7To13 || noRecentOperationalActions) {
    const gap = daysSinceLastAction ?? effectiveDaysInactive ?? 7;
    const risk = Math.min(88, 55 + Math.min(25, gap * 2) + (isFree ? 8 : 0));
    return {
      healthStatus: "at_risk",
      churnRiskScore: risk,
      needsFollowup: true,
      reasonSummary: `${planPrefix} · No ${actionLabels.plural} for ${gap}d (${input.actionsTotal} total previously).`,
      daysSinceSignup,
      daysSinceLastSeen,
      daysSinceLastAction,
      adoptionMilestones,
      adoptionScore,
    };
  }

  // 5. HEALTHY / ACTIVELY USING (real operational usage within the last 7 days)
  const time7dStr = formatActiveDuration(input.activeSeconds7d);
  const actionsWord = input.actions7d === 1 ? actionLabels.singular : actionLabels.plural;
  const baseRisk = Math.max(
    5,
    25 - Math.min(15, input.actions7d) - Math.min(10, input.activeDays30d) + (isFree ? 5 : 0)
  );
  return {
    healthStatus: "healthy",
    churnRiskScore: Math.max(5, Math.min(35, baseRisk)),
    needsFollowup: false,
    reasonSummary: `Actively using · ${input.actions7d} ${actionsWord} & ${time7dStr} active in last 7d.`,
    daysSinceSignup,
    daysSinceLastSeen,
    daysSinceLastAction,
    adoptionMilestones,
    adoptionScore,
  };
}

/**
 * Builds a friendly, context-aware WhatsApp check-in message for Super Admin follow-ups.
 */
export function buildFollowupWhatsAppMessage(params: {
  storeName: string;
  adminName?: string;
  healthStatus: ClientHealthStatus;
  primaryMode: PrimaryMode;
  planType: string;
}): string {
  const greeting = params.adminName ? `Hi ${params.adminName}` : `Hi team`;
  const actionWord =
    params.primaryMode === "b2b"
      ? "B2B dispatch"
      : params.primaryMode === "b2c"
        ? "daily delivery"
        : "POS bill";

  if (params.healthStatus === "never_used") {
    return `${greeting}, this is from CounterCub support! We noticed your ${params.storeName} workspace is ready, but you haven't logged in yet. Would you like a quick 5-minute call to help you get started?`;
  }
  if (params.healthStatus === "browsing_only") {
    return `${greeting}, checking in from CounterCub! Saw that you logged into ${params.storeName} recently. Need any help adding your items or recording your first ${actionWord}? Happy to walk you through it on a quick call.`;
  }
  if (params.healthStatus === "dormant" || params.healthStatus === "at_risk") {
    return `${greeting}, checking in from CounterCub! We noticed ${params.storeName} hasn't been active recently. Did you run into any issue or need help with setup? Let us know—we'd love to help.`;
  }
  return `${greeting}, hope ${params.storeName} is running smoothly on CounterCub! Let us know if you need any help or have feedback for us.`;
}
