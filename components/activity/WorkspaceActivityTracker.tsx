"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { supabaseClient } from "@/lib/supabaseClient";
import { useUser } from "@/lib/hooks/useUser";
import { useProfile } from "@/lib/hooks/useProfile";
import { useTenant } from "@/lib/context/TenantContext";
import { resolveCanonicalHostname } from "@/lib/tenant/hostnameResolver";
import {
  classifyFeatureArea,
  type FeatureAreaKey,
} from "@/lib/services/clientActivityEngine";

const TICK_INTERVAL_MS = 5_000;
const FLUSH_INTERVAL_MS = 60_000;
const IDLE_CUTOFF_MS = 120_000; // Only count time while actively engaged within 2m
const INTERACTION_THROTTLE_MS = 2_000;
const SESSION_MARKER_KEY = "cc_activity_session_started";

const EXCLUDED_PATH_PREFIXES = [
  "/login",
  "/site",
  "/super-admin",
  "/super-admin-login",
  "/reset-password",
  "/set-password",
  "/auth",
  "/tenant-not-found",
  "/email-preferences",
];

function detectDeviceType(): "desktop" | "tablet" | "mobile" {
  if (typeof window === "undefined") return "desktop";
  const w = window.innerWidth;
  if (w < 768) return "mobile";
  if (w < 1024) return "tablet";
  return "desktop";
}

function getLocalIsoDate(timezone?: string): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const formatted = formatter.format(new Date());
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) return formatted;
  } catch {
    // Fallback to UTC date
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Headless tenant workspace engagement tracker.
 * Accumulates true active screen time & feature-area visits in memory and
 * flushes compact batched heartbeats once per minute (and on tab hide/close).
 * Strictly disabled for Super Admin & Support Access impersonation sessions.
 */
export function WorkspaceActivityTracker() {
  const pathname = usePathname() || "/";
  const { user } = useUser();
  const { flags } = useProfile();
  const { business, status, impersonationSession } = useTenant();

  const pathnameRef = useRef<string>(pathname);
  const lastInteractionRef = useRef<number>(Date.now());
  const pendingSecondsRef = useRef<number>(0);
  const pendingViewsRef = useRef<number>(0);
  const featureDeltasRef = useRef<Record<string, { seconds: number; views: number }>>({});
  const isNewSessionPendingRef = useRef<boolean>(false);
  const accessTokenRef = useRef<string | null>(null);
  const migrationPendingRef = useRef<boolean>(false);
  const flushingRef = useRef<boolean>(false);

  const isExcludedPath = EXCLUDED_PATH_PREFIXES.some((p) => pathname.startsWith(p));
  const isPlatformAdminHost =
    typeof window !== "undefined" &&
    resolveCanonicalHostname(window.location.host)?.kind === "platform_admin";

  const isEligible = Boolean(
    user?.id &&
      business?.id &&
      status === "ready" &&
      !flags?.isSuperAdmin &&
      !impersonationSession &&
      !isExcludedPath &&
      !isPlatformAdminHost
  );

  // Keep fresh session access token cached in a ref so synchronous pagehide flushes work
  useEffect(() => {
    if (!isEligible) return;
    let active = true;
    supabaseClient.auth.getSession().then(({ data }) => {
      if (active) accessTokenRef.current = data?.session?.access_token || null;
    });
    const { data: sub } = supabaseClient.auth.onAuthStateChange((_ev, session) => {
      accessTokenRef.current = session?.access_token || null;
    });
    return () => {
      active = false;
      sub?.subscription?.unsubscribe();
    };
  }, [isEligible]);

  // Mark first page view of a browser tab session
  useEffect(() => {
    if (!isEligible || typeof window === "undefined") return;
    try {
      const marker = `${business.id}:${user?.id}`;
      if (sessionStorage.getItem(SESSION_MARKER_KEY) !== marker) {
        sessionStorage.setItem(SESSION_MARKER_KEY, marker);
        isNewSessionPendingRef.current = true;
      }
    } catch {
      // Ignore storage access errors
    }
  }, [isEligible, business?.id, user?.id]);

  // Track route changes as feature page views
  useEffect(() => {
    pathnameRef.current = pathname;
    if (!isEligible) return;

    lastInteractionRef.current = Date.now();
    const area: FeatureAreaKey = classifyFeatureArea(pathname);
    pendingViewsRef.current += 1;
    const prev = featureDeltasRef.current[area] || { seconds: 0, views: 0 };
    featureDeltasRef.current[area] = {
      seconds: prev.seconds,
      views: prev.views + 1,
    };
  }, [pathname, isEligible]);

  useEffect(() => {
    if (!isEligible || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    const flush = (useKeepalive = false) => {
      if (migrationPendingRef.current) return;
      if (flushingRef.current && !useKeepalive) return;

      const activeSeconds = pendingSecondsRef.current;
      const pageViews = pendingViewsRef.current;
      const isNewSession = isNewSessionPendingRef.current;
      if (activeSeconds === 0 && pageViews === 0 && !isNewSession) return;

      const token = accessTokenRef.current;
      if (!token) return;

      const featureDeltas = featureDeltasRef.current;
      pendingSecondsRef.current = 0;
      pendingViewsRef.current = 0;
      featureDeltasRef.current = {};
      isNewSessionPendingRef.current = false;

      const payload = JSON.stringify({
        activeSeconds: Math.min(90, activeSeconds),
        pageViews: Math.min(30, pageViews),
        featureDeltas,
        lastPath: pathnameRef.current,
        deviceType: detectDeviceType(),
        activityDate: getLocalIsoDate(business?.timezone),
        isNewSession,
      });

      flushingRef.current = true;
      fetch("/api/activity/heartbeat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: payload,
        keepalive: useKeepalive,
      })
        .then((res) => {
          if (res.status === 202) {
            migrationPendingRef.current = true;
          }
        })
        .catch(() => {
          // Non-fatal: never interrupt tenant workflow
        })
        .finally(() => {
          flushingRef.current = false;
        });
    };

    const bumpInteraction = () => {
      const now = Date.now();
      if (now - lastInteractionRef.current >= INTERACTION_THROTTLE_MS) {
        lastInteractionRef.current = now;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flush(true);
      } else {
        lastInteractionRef.current = Date.now();
      }
    };

    const onPageHide = () => {
      flush(true);
    };

    window.addEventListener("pointerdown", bumpInteraction, { passive: true });
    window.addEventListener("keydown", bumpInteraction, { passive: true });
    window.addEventListener("touchstart", bumpInteraction, { passive: true });
    window.addEventListener("scroll", bumpInteraction, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    // Flush initial session arrival quickly (after 6s) so even short visits register
    const initialTimer = window.setTimeout(() => flush(false), 6_000);

    const tickTimer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastInteractionRef.current > IDLE_CUTOFF_MS) return;

      const deltaSec = Math.round(TICK_INTERVAL_MS / 1000);
      const area: FeatureAreaKey = classifyFeatureArea(pathnameRef.current);
      pendingSecondsRef.current += deltaSec;
      const prev = featureDeltasRef.current[area] || { seconds: 0, views: 0 };
      featureDeltasRef.current[area] = {
        seconds: prev.seconds + deltaSec,
        views: prev.views,
      };
    }, TICK_INTERVAL_MS);

    const flushTimer = window.setInterval(() => {
      flush(false);
    }, FLUSH_INTERVAL_MS);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(tickTimer);
      window.clearInterval(flushTimer);
      window.removeEventListener("pointerdown", bumpInteraction);
      window.removeEventListener("keydown", bumpInteraction);
      window.removeEventListener("touchstart", bumpInteraction);
      window.removeEventListener("scroll", bumpInteraction);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      flush(true);
    };
  }, [isEligible, business?.timezone]);

  return null;
}
