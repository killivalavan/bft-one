import { NextResponse } from "next/server";
import { authenticateRequest, checkRateLimit } from "@/lib/auth/serverAuth";
import { verifySameOriginCsrf } from "@/lib/security/csrf";

export const dynamic = "force-dynamic";

type OnboardingAction =
  | "complete_tour"
  | "skip_all"
  | "mark_page_seen"
  | "dismiss_page_tips"
  | "reset_page_tips";

interface StoredOnboardingState {
  first_login_cohort?: boolean;
  page_tips_dismissed?: boolean;
  seen_pages?: string[];
  [key: string]: unknown;
}

const VALID_ACTIONS = new Set<OnboardingAction>([
  "complete_tour",
  "skip_all",
  "mark_page_seen",
  "dismiss_page_tips",
  "reset_page_tips",
]);

const MAX_SEEN_PAGES = 100;

function normalizePageKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 64) return null;
  if (!/^[a-z0-9/_-]+$/.test(trimmed)) return null;
  return trimmed;
}

function normalizeState(raw: unknown): {
  first_login_cohort: boolean;
  page_tips_dismissed: boolean;
  seen_pages: string[];
} {
  const obj = raw && typeof raw === "object" ? (raw as StoredOnboardingState) : {};
  const seen = Array.isArray(obj.seen_pages)
    ? Array.from(
        new Set(
          obj.seen_pages
            .map((k) => normalizePageKey(k))
            .filter((k): k is string => Boolean(k))
        )
      ).slice(0, MAX_SEEN_PAGES)
    : [];
  return {
    first_login_cohort: Boolean(obj.first_login_cohort),
    page_tips_dismissed: Boolean(obj.page_tips_dismissed),
    seen_pages: seen,
  };
}

/**
 * PATCH /api/user/onboarding
 * Persists first-login welcome modal, guided tour completion, and per-page intro card state
 * for the authenticated Store Admin strictly scoped to their own profile row.
 */
export async function PATCH(request: Request) {
  try {
    const csrfCheck = verifySameOriginCsrf(request);
    if (!csrfCheck.ok) {
      return NextResponse.json(
        {
          error: csrfCheck.reason || "Forbidden: Cross-origin request rejected.",
          code: "CSRF_ORIGIN_MISMATCH",
        },
        { status: 403 }
      );
    }

    const auth = await authenticateRequest(request);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const caller = auth.user;
    if (!caller.isAdmin || caller.isSuperAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Store Admin access required." },
        { status: 403 }
      );
    }

    if (!checkRateLimit(`onboarding:${caller.id}`, 60, 60_000)) {
      return NextResponse.json(
        { error: "Too many onboarding updates. Please slow down." },
        { status: 429 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: unknown;
      pageKey?: unknown;
    };

    const action = typeof body.action === "string" ? (body.action as OnboardingAction) : null;
    if (!action || !VALID_ACTIONS.has(action)) {
      return NextResponse.json({ error: "Invalid onboarding action." }, { status: 400 });
    }

    const { supa } = auth;
    const { data: currentRow, error: fetchErr } = await supa
      .from("profiles")
      .select("onboarding_completed_at, onboarding_state")
      .eq("id", caller.id)
      .maybeSingle();

    if (fetchErr) {
      const msg = fetchErr.message?.toLowerCase() || "";
      if (msg.includes("onboarding_completed_at") || msg.includes("onboarding_state")) {
        return NextResponse.json({
          ok: true,
          unmigrated: true,
          onboarding: {
            completedAt: new Date().toISOString(),
            firstLoginCohort: false,
            pageTipsDismissed: action === "skip_all" || action === "dismiss_page_tips",
            seenPages: [],
          },
        });
      }
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    const existingCompletedAt: string | null = currentRow?.onboarding_completed_at ?? null;
    const currentState = normalizeState(currentRow?.onboarding_state);

    let nextCompletedAt: string | null = existingCompletedAt;
    const nextState = {
      first_login_cohort: currentState.first_login_cohort,
      page_tips_dismissed: currentState.page_tips_dismissed,
      seen_pages: [...currentState.seen_pages],
    };

    const nowIso = new Date().toISOString();

    if (action === "complete_tour") {
      nextCompletedAt = existingCompletedAt || nowIso;
    } else if (action === "skip_all") {
      nextCompletedAt = existingCompletedAt || nowIso;
      nextState.page_tips_dismissed = true;
    } else if (action === "mark_page_seen") {
      const pageKey = normalizePageKey(body.pageKey);
      if (!pageKey) {
        return NextResponse.json({ error: "Valid pageKey is required." }, { status: 400 });
      }
      if (!nextState.seen_pages.includes(pageKey)) {
        nextState.seen_pages = [...nextState.seen_pages, pageKey].slice(-MAX_SEEN_PAGES);
      }
    } else if (action === "dismiss_page_tips") {
      nextState.page_tips_dismissed = true;
    } else if (action === "reset_page_tips") {
      nextState.first_login_cohort = true;
      nextState.page_tips_dismissed = false;
      nextState.seen_pages = [];
    }

    const { error: updateErr } = await supa
      .from("profiles")
      .update({
        onboarding_completed_at: nextCompletedAt,
        onboarding_state: nextState,
      })
      .eq("id", caller.id);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json(
      {
        ok: true,
        onboarding: {
          completedAt: nextCompletedAt,
          firstLoginCohort: nextState.first_login_cohort,
          pageTipsDismissed: nextState.page_tips_dismissed,
          seenPages: nextState.seen_pages,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
        },
      }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update onboarding state." },
      { status: 500 }
    );
  }
}
