"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { useUser } from "@/lib/hooks/useUser";
import { useProfile } from "@/lib/hooks/useProfile";
import { useTenant } from "@/lib/context/TenantContext";
import { useUnreadNotificationsCount } from "@/lib/hooks/useUnreadNotificationsCount";
import Navbar from "@/components/Navbar";
import { AdminSidebar } from "@/components/admin-dashboard/AdminSidebar";
import { SeyalLogo, CounterCubMark } from "@/components/ui/SeyalLogo";
import { performClientLogout } from "@/lib/auth/clientLogout";
import { getPlatformAdminUrl, getTenantUrl } from "@/lib/tenant/hostUrls";
import { resolveCanonicalHostname } from "@/lib/tenant/hostnameResolver";
import { getBusinessStoreId } from "@/lib/utils/storeIdGenerator";
import { formatCafeName } from "@/lib/utils/bakerUtils";
import { SyncStatusBadge } from "@/components/offline/SyncStatusBadge";
import { supabaseClient } from "@/lib/supabaseClient";
import { cn } from "@/lib/utils/cn";
import { Menu, Bell, ShieldAlert, LogOut, Globe } from "lucide-react";
import { SubscriptionExpiryBanner } from "@/components/admin/SubscriptionExpiryBanner";
import { BrandSplash } from "@/components/ui/BrandSplash";
import { OnboardingTourProvider } from "@/components/onboarding/OnboardingTourContext";
import { ClientWelcomeModal } from "@/components/onboarding/ClientWelcomeModal";
import { SidebarSpotlightTour } from "@/components/onboarding/SidebarSpotlightTour";
import { PageFirstVisitBanner } from "@/components/onboarding/PageFirstVisitBanner";
import { MobileAppInstallPrompt } from "@/components/offline/MobileAppInstallPrompt";
import { WorkspaceActivityTracker } from "@/components/activity/WorkspaceActivityTracker";

// Module scope: survives client-side navigation, resets only on a full page load,
// so the splash appears once per app open.
let hasShownBootSplash = false;

const SPLASH_EXCLUDED_PREFIXES = [
  "/login",
  "/site",
  "/super-admin-login",
  "/super-admin/login",
  "/reset-password",
  "/set-password",
  "/auth",
  "/tenant-not-found",
  "/email-preferences",
];
const SPLASH_MIN_MS = 1700; // let the paw walk + logo pop finish
const SPLASH_FADE_MS = 350;
const SPLASH_MAX_MS = 10000;

/** Full-screen CounterCub splash on initial open, until auth + profile + tenant are resolved. */
function BootSplash({ onDone }: { onDone?: () => void }) {
  const pathname = usePathname();
  const selectedSegment = useSelectedLayoutSegment();
  const { user, loading: userLoading } = useUser();
  const { loading: profileLoading } = useProfile();
  const { status } = useTenant();

  const eligible =
    selectedSegment !== "site" &&
    !SPLASH_EXCLUDED_PREFIXES.some((p) => pathname?.startsWith(p));
  const bootLoading = userLoading || (user ? profileLoading : false) || status === "resolving";

  const [phase, setPhase] = useState<"show" | "leaving" | "done">(() =>
    !hasShownBootSplash && eligible ? "show" : "done"
  );
  const [mountedAt] = useState(() => Date.now());

  useEffect(() => {
    if (phase === "done") {
      onDone?.();
    }
  }, [phase, onDone]);

  useEffect(() => {
    if (phase !== "show") return;
    // Marketing host rewrites "/" to /site; never splash there.
    const isMarketingHost =
      resolveCanonicalHostname(window.location.host)?.kind === "marketing";
    const elapsed = Date.now() - mountedAt;
    const ready = !bootLoading || !eligible || isMarketingHost;
    const wait = ready
      ? isMarketingHost || !eligible
        ? 0
        : Math.max(0, SPLASH_MIN_MS - elapsed)
      : Math.max(0, SPLASH_MAX_MS - elapsed); // safety cap if a request hangs
    const t = setTimeout(() => setPhase("leaving"), wait);
    return () => clearTimeout(t);
  }, [phase, bootLoading, eligible, mountedAt]);

  useEffect(() => {
    if (phase !== "leaving") return;
    hasShownBootSplash = true;
    const t = setTimeout(() => setPhase("done"), SPLASH_FADE_MS);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "done") return null;
  return <BrandSplash leaving={phase === "leaving"} />;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [bootSplashDone, setBootSplashDone] = useState(hasShownBootSplash);
  return (
    <>
      <BootSplash onDone={() => setBootSplashDone(true)} />
      <AppShellContent bootSplashDone={bootSplashDone}>{children}</AppShellContent>
    </>
  );
}

function AppShellContent({
  children,
  bootSplashDone,
}: {
  children: React.ReactNode;
  bootSplashDone: boolean;
}) {
  const pathname = usePathname();
  const selectedSegment = useSelectedLayoutSegment();
  const { user, loading: userLoading } = useUser();
  const { flags } = useProfile();
  const {
    business,
    status,
    tenantError,
    userHomeBusiness,
    impersonationSession,
    refreshBusiness,
  } = useTenant();
  const { unreadCount } = useUnreadNotificationsCount();
  const [endingImpersonation, setEndingImpersonation] = useState(false);
  const exitingImpersonationRef = useRef(false);
  const [cachedModeLabel, setCachedModeLabel] = useState<string>("Business OS");

  useEffect(() => {
    if (pathname?.startsWith("/b2c")) {
      setCachedModeLabel("B2C Delivery");
      return;
    }
    if (pathname?.startsWith("/b2b")) {
      setCachedModeLabel("B2B Supply");
      return;
    }
    try {
      const mode = localStorage.getItem("seyalpro_app_mode") || localStorage.getItem("countercub_app_mode");
      if (mode === "b2c") setCachedModeLabel("B2C Delivery");
      else if (mode === "baker") setCachedModeLabel("B2B Supply");
      else if (mode === "cafe") setCachedModeLabel("Cafe POS");
    } catch { }
  }, [pathname]);

  // Responsive initial state: on tablet/laptop (< 1280px), default to collapsed (64px icon rail)
  // On desktop (>= 1280px), default to open. Respects user manual preference.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("bftone_admin_sidebar_collapsed");
      } catch { }
      const saved = sessionStorage.getItem("bftone_admin_sidebar_collapsed");
      if (saved !== null) return saved === "true";
      // Auto-collapse on tablet / compact laptop (< 1280px)
      return window.innerWidth < 1280;
    }
    return false;
  });

  const handleToggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        sessionStorage.setItem("bftone_admin_sidebar_collapsed", String(next));
      } catch { }
      return next;
    });
  };

  // Synchronize sidebar state on window resize if no manual override is set
  useEffect(() => {
    const handleResize = () => {
      if (typeof window === "undefined") return;
      const saved = sessionStorage.getItem("bftone_admin_sidebar_collapsed");
      if (saved === null) {
        setIsSidebarCollapsed(window.innerWidth < 1280);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Keyboard shortcut Ctrl+B / Cmd+B to toggle sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        const target = e.target as HTMLElement;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        handleToggleSidebar();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Mobile drawer state for small viewports (< md)
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  // Auto-close mobile drawer on page navigation
  useEffect(() => {
    setIsMobileDrawerOpen(false);
  }, [pathname]);

  // Allow mobile mode shells (like B2CMobileShell) to open the AdminSidebar drawer
  useEffect(() => {
    const handleOpenDrawer = () => setIsMobileDrawerOpen(true);
    window.addEventListener("countercub_open_mobile_drawer", handleOpenDrawer);
    return () => window.removeEventListener("countercub_open_mobile_drawer", handleOpenDrawer);
  }, []);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const hostKind =
    mounted && typeof window !== "undefined"
      ? resolveCanonicalHostname(window.location.host)?.kind
      : null;

  // On client workspace hosts (<slug>.countercub.com or <slug>.localhost):
  // If user is unauthenticated and not already on /login, immediately push to /login.
  // Skip while exiting a support impersonation session so we redirect to the Super Admin dashboard instead.
  useEffect(() => {
    if (endingImpersonation || exitingImpersonationRef.current) return;
    if (
      hostKind === "tenant_workspace" &&
      !userLoading &&
      !user &&
      pathname !== "/login" &&
      pathname !== "/set-password" &&
      pathname !== "/reset-password" &&
      pathname !== "/super-admin-login" &&
      pathname !== "/tenant-not-found"
    ) {
      window.location.href = "/login";
    }
  }, [hostKind, user, userLoading, pathname, endingImpersonation]);

  const isMarketingLanding =
    selectedSegment === "site" || hostKind === "marketing" || pathname === "/site";
  const isPublicAuthPage =
    pathname === "/login" ||
    pathname === "/set-password" ||
    pathname === "/reset-password" ||
    pathname === "/super-admin-login" ||
    pathname.startsWith("/super-admin/login") ||
    pathname === "/tenant-not-found" ||
    isMarketingLanding;
  const isSuperAdminView =
    hostKind === "platform_admin" ||
    pathname.startsWith("/super-admin");
  const showSidebar = !isSuperAdminView && !isPublicAuthPage;
  const isBillingPage =
    pathname === "/billing" || pathname.startsWith("/billing");
  const isB2CPage =
    pathname === "/b2c" || pathname.startsWith("/b2c/");
  const { storeId } = getBusinessStoreId(business);
  const homeHref =
    pathname?.startsWith("/b2b") || pathname?.startsWith("/baker") ? "/b2b" : "/";

  // Prevent window-level bounce/scrolling on billing POS so right side remains completely sticky
  useEffect(() => {
    if (isBillingPage && typeof document !== "undefined") {
      const prevHtmlOverflow = document.documentElement.style.overflow;
      const prevBodyOverflow = document.body.style.overflow;
      document.documentElement.style.overflow = "hidden";
      document.body.style.overflow = "hidden";
      return () => {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
      };
    }
  }, [isBillingPage]);

  const handleExitImpersonation = async () => {
    if (!impersonationSession) return;
    exitingImpersonationRef.current = true;
    setEndingImpersonation(true);
    try {
      window.sessionStorage.setItem("cc_exiting_impersonation", "1");
    } catch {}
    let returnUrl = getPlatformAdminUrl("/");
    try {
      const {
        data: { session },
      } = await supabaseClient.auth.getSession();
      const token = session?.access_token;
      const refreshToken = session?.refresh_token;

      await fetch(
        `/api/super-admin/impersonation?sessionId=${encodeURIComponent(
          impersonationSession.sessionId
        )}`,
        {
          method: "DELETE",
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            "x-impersonation-session-id": impersonationSession.sessionId,
          },
          signal: AbortSignal.timeout(4000),
        }
      ).catch(() => {});

      // Hand the fresh (rotated) AAL2 Super Admin session tokens back to app.* so the
      // dashboard stays signed in instead of bouncing to /super-admin-login.
      if (token && refreshToken) {
        const returnPayload = JSON.stringify({
          access_token: token,
          refresh_token: refreshToken,
        });
        returnUrl = `${getPlatformAdminUrl("/")}#cc_support_handoff=${encodeURIComponent(
          btoa(returnPayload)
        )}`;
      }

      // Clear tenant-origin client state and remove Supabase auth tokens from THIS tenant
      // subdomain's localStorage WITHOUT calling supabaseClient.auth.signOut({ scope: "local" }).
      // GoTrue's signOut({ scope: "local" }) hits POST /auth/v1/logout?scope=local and revokes
      // the session_id server-side, which would kill the Super Admin session on app.* too.
      await Promise.race([
        (async () => {
          const { clearTenantClientState } = await import("@/lib/auth/clientLogout");
          await clearTenantClientState();
        })(),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]).catch(() => {});

      try {
        if (typeof window !== "undefined" && window.localStorage) {
          const sbKeys: string[] = [];
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (k && (k.startsWith("sb-") || k.includes("supabase.auth"))) {
              sbKeys.push(k);
            }
          }
          for (const k of sbKeys) {
            try {
              window.localStorage.removeItem(k);
            } catch {}
          }
        }
      } catch {}

      // Re-set after clearTenantClientState() clears sessionStorage so ProtectedLayout
      // never redirects to /login before window.location.replace completes.
      try {
        window.sessionStorage.setItem("cc_exiting_impersonation", "1");
      } catch {}
    } finally {
      if (typeof window !== "undefined") {
        window.location.replace(returnUrl);
      }
    }
  };

  useEffect(() => {
    if (!impersonationSession?.expiresAt) return;
    const expiresAtMs = Date.parse(impersonationSession.expiresAt);
    if (!Number.isFinite(expiresAtMs)) return;

    let triggered = false;
    const checkAndExpire = () => {
      if (triggered) return;
      if (Date.now() >= expiresAtMs) {
        triggered = true;
        void handleExitImpersonation();
      }
    };

    const delayMs = Math.max(0, expiresAtMs - Date.now());
    const timer = window.setTimeout(checkAndExpire, delayMs);
    window.addEventListener("focus", checkAndExpire);
    document.addEventListener("visibilitychange", checkAndExpire);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", checkAndExpire);
      document.removeEventListener("visibilitychange", checkAndExpire);
    };
  }, [impersonationSession]);

  if (isPublicAuthPage) {
    return <>{children}</>;
  }

  // Neutral loader while tenant is resolving: never flash any store identity
  if (status === "resolving") {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-6">
        <div className="flex items-center gap-2 select-none">
          <CounterCubMark size={30} className="text-[#2563EB] shrink-0" title="CounterCub" />
          <div className="min-w-0 flex flex-col justify-center">
            <h2 className="font-extrabold tracking-tight leading-none text-base text-[#0F172A]">
              Counter<span className="text-[#2563EB] font-black">Cub</span>
            </h2>
            <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 leading-none truncate">
              {cachedModeLabel}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">
            Loading workspace...
          </span>
        </div>
      </div>
    );
  }

  if (status === "error") {
    const errorTitle =
      tenantError === "TENANT_NOT_FOUND"
        ? "Workspace Not Found"
        : tenantError === "TENANT_RETIRED"
          ? "Workspace Subdomain Retired"
          : tenantError === "TENANT_SUSPENDED"
            ? "Workspace Suspended"
            : tenantError === "TENANT_HOSTNAME_MISMATCH"
              ? "Cross-Tenant Access Blocked"
              : tenantError === "IMPERSONATION_REQUIRED"
                ? "Support Impersonation Required"
                : "Workspace Unavailable";

    const errorDescription =
      tenantError === "TENANT_NOT_FOUND"
        ? "No active CounterCub shop workspace matches this subdomain."
        : tenantError === "TENANT_RETIRED"
          ? "This shop subdomain has been retired after a slug update and is permanently reserved."
          : tenantError === "TENANT_SUSPENDED"
            ? "This shop workspace is currently suspended. Please contact CounterCub platform support."
            : tenantError === "TENANT_HOSTNAME_MISMATCH"
              ? "Your account belongs to a different CounterCub shop workspace and is not authorized for this subdomain."
              : tenantError === "IMPERSONATION_REQUIRED"
                ? "Super Admin access to customer workspaces requires launching an audited, time-boxed support impersonation session from app.countercub.com."
                : "We could not connect to your assigned store workspace. Please retry or sign in with an authorized account.";

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <div className="flex justify-center">
            <SeyalLogo size={36} showWordmark theme="light" />
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <ShieldAlert size={24} />
          </div>
          <h2 className="text-base font-bold text-slate-900">{errorTitle}</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            {errorDescription}
          </p>
          <div className="flex flex-wrap gap-2 justify-center pt-2">
            {tenantError === "TENANT_HOSTNAME_MISMATCH" && userHomeBusiness?.slug ? (
              <a
                href={getTenantUrl(userHomeBusiness.slug, "/")}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
              >
                Go to {userHomeBusiness.name} Workspace &rarr;
              </a>
            ) : (
              <button
                onClick={() => refreshBusiness()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Retry
              </button>
            )}
            <button
              onClick={async () => {
                await performClientLogout("/login");
              }}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition border border-slate-200 cursor-pointer inline-flex items-center gap-1.5"
            >
              <LogOut size={13} />
              Switch Account
            </button>
            <a
              href="https://www.countercub.com"
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition border border-slate-200 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Globe size={13} />
              CounterCub.com
            </a>
          </div>
        </div>
      </div>
    );
  }

  const impersonationBanner = impersonationSession ? (
    <div className="bg-amber-500 text-slate-950 px-3 sm:px-5 py-2 text-xs font-bold flex flex-wrap items-center justify-between gap-2 border-b border-amber-600 z-50 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <ShieldAlert size={15} className="shrink-0" />
        <span className="truncate">
          AUDITED SUPPORT SESSION:{" "}
          <strong className="underline">
            {impersonationSession.targetBusinessSlug || business?.slug}
          </strong>{" "}
          &bull; Reason: &ldquo;{impersonationSession.reason}&rdquo; &bull; Expires{" "}
          {new Date(impersonationSession.expiresAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
      </div>
      <button
        onClick={handleExitImpersonation}
        disabled={endingImpersonation}
        className="px-2.5 py-1 rounded-lg bg-slate-950 text-amber-300 hover:bg-slate-900 text-[11px] font-extrabold uppercase tracking-wider transition cursor-pointer shrink-0"
      >
        {endingImpersonation ? "Ending..." : "Exit Support Session"}
      </button>
    </div>
  ) : null;

  if (showSidebar) {
    return (
      <OnboardingTourProvider
        bootSplashDone={bootSplashDone}
        isSidebarCollapsed={isSidebarCollapsed}
        onExpandSidebar={() => {
          setIsSidebarCollapsed(false);
          try {
            sessionStorage.setItem("bftone_admin_sidebar_collapsed", "false");
          } catch {}
        }}
        onOpenMobileSidebar={() => setIsMobileDrawerOpen(true)}
        onCloseMobileSidebar={() => setIsMobileDrawerOpen(false)}
      >
      <div
        className={cn(
          "group min-h-screen flex bg-[#0B132B]",
          isBillingPage && "h-screen max-h-screen overflow-hidden"
        )}
        data-sidebar-collapsed={isSidebarCollapsed}
      >
        {/* Full-Height Left Sidebar on Desktop & Off-Canvas Drawer on Mobile */}
        <AdminSidebar
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebar}
          storeName={business?.name ? formatCafeName(business.name) : "CounterCub Store"}
          isMobileOpen={isMobileDrawerOpen}
          onCloseMobile={() => setIsMobileDrawerOpen(false)}
        />

        {/* Right Main Column: Zero top navbar on desktop; minimal drawer trigger on mobile */}
        <div
          className={cn(
            "flex-1 flex flex-col min-w-0 bg-[#F8FAFC]",
            isBillingPage
              ? "h-dvh max-h-dvh overflow-hidden"
              : "min-h-screen",
            isMobileDrawerOpen &&
            "transition-transform duration-250 ease-out will-change-transform md:transform-none transform scale-[0.97] translate-y-2.5 origin-top-left rounded-2xl md:rounded-none overflow-hidden shadow-2xl"
          )}
        >
          {impersonationBanner}
          <SubscriptionExpiryBanner />
          {!isBillingPage && !isB2CPage && (
            <header className="md:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] pt-[env(safe-area-inset-top)] shadow-[0_1px_2px_rgba(15,23,42,0.04)] shrink-0">
              <div className="flex items-center justify-between h-[60px] px-3.5 gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setIsMobileDrawerOpen(true)}
                    className="w-11 h-11 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 text-[#0F172A] flex items-center justify-center transition-colors border border-[#E2E8F0] shadow-2xs shrink-0 cursor-pointer"
                    title="Open Navigation Menu"
                    aria-label="Open Navigation Menu"
                  >
                    <Menu size={19} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                  <Link href={homeHref} className="min-w-0 flex-1">
                    <div className="text-[14px] font-extrabold text-[#0F172A] tracking-tight truncate leading-tight">
                      {business?.name ? formatCafeName(business.name) : "CounterCub"}
                    </div>
                    {storeId && (
                      <div className="text-[11px] font-semibold text-[#64748B] truncate leading-tight mt-0.5">
                        {storeId}
                      </div>
                    )}
                  </Link>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <SyncStatusBadge variant="compact" />
                  {/* Mobile alerts icon trigger (hidden in B2B Supply mode) */}
                  {!pathname?.startsWith("/b2b") &&
                    !pathname?.startsWith("/baker") && (
                      <Link
                        href="/notifications"
                        className="w-11 h-11 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 border border-[#E2E8F0] flex items-center justify-center text-[#0F172A] transition-colors relative shadow-2xs"
                        aria-label={
                          unreadCount > 0
                            ? `${unreadCount} unread alert${unreadCount === 1 ? "" : "s"}`
                            : "Alerts & Notifications"
                        }
                        title={
                          unreadCount > 0
                            ? `${unreadCount} unread alert${unreadCount === 1 ? "" : "s"}`
                            : "Alerts & Notifications"
                        }
                      >
                        <Bell
                          size={19}
                          aria-hidden="true"
                          className={
                            unreadCount > 0 ? "text-[#0F172A]" : "text-slate-600"
                          }
                        />
                        {unreadCount > 0 ? (
                          <span className="absolute -top-1 -right-1 min-w-[19px] h-[19px] px-1 bg-rose-600 text-white text-[10px] font-black rounded-full flex items-center justify-center ring-2 ring-white shadow-xs">
                            {unreadCount > 9 ? "9+" : unreadCount}
                          </span>
                        ) : (
                          <span className="absolute top-2.5 right-2.5 w-1.5 h-1.5 bg-slate-300 rounded-full" />
                        )}
                      </Link>
                    )}
                </div>
              </div>
            </header>
          )}
          <main
            className={cn(
              "flex-1 min-w-0 overflow-x-clip",
              isBillingPage
                ? "p-0 h-full overflow-hidden flex flex-col"
                : isB2CPage
                  ? "p-0"
                  : "px-2.5 sm:px-4 md:px-6 lg:px-8 py-3 sm:py-5"
            )}
          >
            <PageFirstVisitBanner />
            {children}
          </main>
        </div>
      </div>
      <ClientWelcomeModal />
      <SidebarSpotlightTour />
      <MobileAppInstallPrompt />
      <WorkspaceActivityTracker />
      </OnboardingTourProvider>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      {impersonationBanner}
      {/* Top Navbar for super admin */}
      <Navbar />
      <main className="mx-auto w-full max-w-7xl 2xl:max-w-[1600px] px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-24 md:pb-6 flex-1">
        {children}
      </main>
    </div>
  );
}
