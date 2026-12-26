"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabaseClient } from "@/lib/supabaseClient";
import { useUser } from "@/lib/hooks/useUser";
import {
  useProfile,
  OnboardingState,
  updateCachedOnboarding,
  readCachedOnboarding,
} from "@/lib/hooks/useProfile";
import { useTenant } from "@/lib/context/TenantContext";
import {
  EnabledWorkspaceModules,
  TourCatalogEntry,
  WorkspaceMode,
  getPageIntroForPathname,
  getTourStepsForMode,
} from "@/lib/onboarding/tourCatalog";

export type OnboardingPhase = "idle" | "welcome" | "tour";

interface OnboardingTourContextValue {
  phase: OnboardingPhase;
  activeMode: WorkspaceMode;
  enabledModules: EnabledWorkspaceModules;
  steps: TourCatalogEntry[];
  stepIndex: number;
  currentStep: TourCatalogEntry | null;
  currentPageIntro: TourCatalogEntry | null;
  showPageIntroBanner: boolean;
  isEligibleAdmin: boolean;
  startTour: () => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (index: number) => void;
  openCurrentStepPage: () => void;
  quickJumpToPage: (href: string) => void;
  skipWelcomeKeepPageTips: () => void;
  skipEverything: () => void;
  finishTour: () => void;
  dismissCurrentPageIntro: () => void;
  dismissAllPageIntros: () => void;
  replayTour: (options?: { resetPageTips?: boolean; mode?: "welcome" | "tour" }) => void;
  setVisibleSidebarNavIds: (ids: string[]) => void;
}

const OnboardingTourContext = createContext<OnboardingTourContextValue | null>(null);

export function useOnboardingTour() {
  return useContext(OnboardingTourContext);
}

interface OnboardingTourProviderProps {
  children: React.ReactNode;
  bootSplashDone: boolean;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onOpenMobileSidebar?: () => void;
  onCloseMobileSidebar?: () => void;
}

export function OnboardingTourProvider({
  children,
  bootSplashDone,
  isSidebarCollapsed,
  onExpandSidebar,
  onOpenMobileSidebar,
  onCloseMobileSidebar,
}: OnboardingTourProviderProps) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { user, loading: userLoading } = useUser();
  const { flags, loading: profileLoading } = useProfile();
  const { business, status: tenantStatus, isModuleEnabled, impersonationSession } = useTenant();

  const [phase, setPhase] = useState<OnboardingPhase>("idle");
  const [stepIndex, setStepIndex] = useState(0);
  const [isReplaySession, setIsReplaySession] = useState(false);
  const [localOnboarding, setLocalOnboarding] = useState<OnboardingState | null>(null);
  const [appModePref, setAppModePref] = useState<WorkspaceMode>("cafe");
  const [visibleSidebarNavIds, setVisibleSidebarNavIdsState] = useState<string[] | null>(null);
  const visibleSidebarNavIdsKeyRef = useRef<string | null>(null);
  const autoTriggeredForUserRef = useRef<string | null>(null);

  const setVisibleSidebarNavIds = useCallback((ids: string[]) => {
    const key = ids.join("|");
    if (visibleSidebarNavIdsKeyRef.current === key) return;
    visibleSidebarNavIdsKeyRef.current = key;
    setVisibleSidebarNavIdsState(ids);
  }, []);

  const isFreePlan = (business?.plan_type || "").toLowerCase() === "free";
  const isPaymentAnalyticsEnabled =
    business?.enabled_modules?.payment_analytics !== undefined
      ? Boolean(business.enabled_modules.payment_analytics)
      : !isFreePlan;

  const enabledModules: EnabledWorkspaceModules = useMemo(
    () => ({
      billing: isModuleEnabled ? isModuleEnabled("billing") : true,
      bakerMode: isModuleEnabled ? isModuleEnabled("baker_mode") : false,
      b2cMode: isModuleEnabled ? isModuleEnabled("b2c_mode") : false,
      timesheet: isModuleEnabled ? isModuleEnabled("timesheet") : false,
      posInventory: isModuleEnabled ? isModuleEnabled("pos_inventory_enabled") : false,
      b2bInventory: isModuleEnabled ? isModuleEnabled("b2b_inventory_enabled") : false,
      b2cInventory: isModuleEnabled ? isModuleEnabled("b2c_inventory_enabled") : false,
      paymentAnalytics: isPaymentAnalyticsEnabled,
    }),
    [isModuleEnabled, isPaymentAnalyticsEnabled]
  );

  // Sync preferred workspace mode from localStorage and custom events
  useEffect(() => {
    if (typeof window === "undefined") return;
    const readPref = () => {
      try {
        const raw =
          localStorage.getItem("seyalpro_app_mode") || localStorage.getItem("countercub_app_mode");
        if (raw === "baker" || raw === "b2c" || raw === "cafe") {
          setAppModePref(raw);
        }
      } catch {}
    };
    readPref();
    const onCustom = (e: Event) => {
      const ev = e as CustomEvent<{ mode?: WorkspaceMode }>;
      if (ev.detail?.mode === "baker" || ev.detail?.mode === "b2c" || ev.detail?.mode === "cafe") {
        setAppModePref(ev.detail.mode);
      }
    };
    window.addEventListener("seyalpro_mode_change", onCustom);
    window.addEventListener("storage", readPref);
    return () => {
      window.removeEventListener("seyalpro_mode_change", onCustom);
      window.removeEventListener("storage", readPref);
    };
  }, []);

  const activeMode: WorkspaceMode = useMemo(() => {
    if (
      enabledModules.b2cMode &&
      (pathname.startsWith("/b2c") ||
        (!enabledModules.billing && !enabledModules.bakerMode) ||
        appModePref === "b2c")
    ) {
      return "b2c";
    }
    if (enabledModules.bakerMode && (!enabledModules.billing || appModePref === "baker")) {
      return "baker";
    }
    return "cafe";
  }, [enabledModules.b2cMode, enabledModules.bakerMode, enabledModules.billing, pathname, appModePref]);

  const isEligibleAdmin = Boolean(
    user && flags?.isAdmin && !flags?.isSuperAdmin && !impersonationSession
  );

  // Keep local onboarding state synchronized with server profile response
  useEffect(() => {
    if (!user?.id) {
      setLocalOnboarding(null);
      setPhase("idle");
      autoTriggeredForUserRef.current = null;
      return;
    }
    const serverOnboarding = flags?.onboarding ?? null;
    if (serverOnboarding) {
      setLocalOnboarding(serverOnboarding);
    } else {
      const cached = readCachedOnboarding(user.id);
      if (cached) setLocalOnboarding(cached);
    }
  }, [user?.id, flags?.onboarding]);

  // Auto-open Welcome Modal strictly ONCE on a newly onboarded Store Admin's first login
  useEffect(() => {
    if (phase !== "idle") return;
    if (!bootSplashDone || userLoading || profileLoading || tenantStatus !== "ready") return;
    if (!isEligibleAdmin || !user?.id) return;
    if (!localOnboarding) return;
    if (autoTriggeredForUserRef.current === user.id) return;

    if (localOnboarding.completedAt === null) {
      autoTriggeredForUserRef.current = user.id;
      const timer = window.setTimeout(() => {
        setIsReplaySession(false);
        setStepIndex(0);
        setPhase("welcome");
      }, 280);
      return () => window.clearTimeout(timer);
    }
  }, [
    phase,
    bootSplashDone,
    userLoading,
    profileLoading,
    tenantStatus,
    isEligibleAdmin,
    user?.id,
    localOnboarding,
  ]);

  const persistAction = useCallback(
    async (
      action:
        | "complete_tour"
        | "skip_all"
        | "mark_page_seen"
        | "dismiss_page_tips"
        | "reset_page_tips",
      pageKey?: string
    ) => {
      if (!user?.id || impersonationSession) return;

      // Optimistic local state update for instant 0ms UI response
      setLocalOnboarding((prev) => {
        const base: OnboardingState = prev || {
          completedAt: null,
          firstLoginCohort: true,
          pageTipsDismissed: false,
          seenPages: [],
        };
        let next: OnboardingState = { ...base, seenPages: [...base.seenPages] };
        const nowIso = new Date().toISOString();

        if (action === "complete_tour") {
          next.completedAt = base.completedAt || nowIso;
        } else if (action === "skip_all") {
          next.completedAt = base.completedAt || nowIso;
          next.pageTipsDismissed = true;
        } else if (action === "mark_page_seen" && pageKey) {
          if (!next.seenPages.includes(pageKey)) {
            next.seenPages.push(pageKey);
          }
        } else if (action === "dismiss_page_tips") {
          next.pageTipsDismissed = true;
        } else if (action === "reset_page_tips") {
          next.firstLoginCohort = true;
          next.pageTipsDismissed = false;
          next.seenPages = [];
        }

        updateCachedOnboarding(user.id, next);
        return next;
      });

      try {
        const {
          data: { session },
        } = await supabaseClient.auth.getSession();
        const token = session?.access_token;
        if (!token) return;

        const res = await fetch("/api/user/onboarding", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action, ...(pageKey ? { pageKey } : {}) }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.onboarding) {
            setLocalOnboarding(data.onboarding);
            updateCachedOnboarding(user.id, data.onboarding);
          }
        }
      } catch {
        // Optimistic local state prevents repeated nagging while offline
      }
    },
    [user?.id, impersonationSession]
  );

  const steps = useMemo(
    () => getTourStepsForMode(activeMode, enabledModules, visibleSidebarNavIds),
    [activeMode, enabledModules, visibleSidebarNavIds]
  );

  // Keep stepIndex in bounds if visible sidebar items change while tour is open
  useEffect(() => {
    if (steps.length > 0 && stepIndex >= steps.length) {
      setStepIndex(steps.length - 1);
    }
  }, [steps.length, stepIndex]);

  const currentStep = phase === "tour" ? steps[stepIndex] || steps[0] || null : null;

  const startTour = useCallback(() => {
    if (isSidebarCollapsed) {
      onExpandSidebar();
    }
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      onOpenMobileSidebar?.();
    }
    setStepIndex(0);
    setPhase("tour");
  }, [isSidebarCollapsed, onExpandSidebar, onOpenMobileSidebar]);

  const finishTour = useCallback(() => {
    setPhase("idle");
    onCloseMobileSidebar?.();
    if (!isReplaySession || localOnboarding?.completedAt === null) {
      void persistAction("complete_tour");
    }
  }, [isReplaySession, localOnboarding?.completedAt, persistAction, onCloseMobileSidebar]);

  const nextStep = useCallback(() => {
    if (stepIndex < steps.length - 1) {
      setStepIndex((i) => i + 1);
    } else {
      finishTour();
    }
  }, [stepIndex, steps.length, finishTour]);

  const prevStep = useCallback(() => {
    if (stepIndex > 0) {
      setStepIndex((i) => i - 1);
    }
  }, [stepIndex]);

  const goToStep = useCallback(
    (idx: number) => {
      if (idx >= 0 && idx < steps.length) {
        setStepIndex(idx);
      }
    },
    [steps.length]
  );

  const openCurrentStepPage = useCallback(() => {
    const step = steps[stepIndex];
    if (!step) return;
    if (step.navId === "__mode_switcher__") return;
    setPhase("idle");
    onCloseMobileSidebar?.();
    if (!isReplaySession || localOnboarding?.completedAt === null) {
      void persistAction("complete_tour");
    }
    router.push(step.href);
  }, [steps, stepIndex, isReplaySession, localOnboarding?.completedAt, persistAction, router, onCloseMobileSidebar]);

  const quickJumpToPage = useCallback(
    (href: string) => {
      setPhase("idle");
      if (!isReplaySession || localOnboarding?.completedAt === null) {
        void persistAction("complete_tour");
      }
      router.push(href);
    },
    [isReplaySession, localOnboarding?.completedAt, persistAction, router]
  );

  const skipWelcomeKeepPageTips = useCallback(() => {
    setPhase("idle");
    if (!isReplaySession || localOnboarding?.completedAt === null) {
      void persistAction("complete_tour");
    }
  }, [isReplaySession, localOnboarding?.completedAt, persistAction]);

  const skipEverything = useCallback(() => {
    setPhase("idle");
    if (!isReplaySession || localOnboarding?.completedAt === null) {
      void persistAction("skip_all");
    }
  }, [isReplaySession, localOnboarding?.completedAt, persistAction]);

  const currentPageIntro = useMemo(
    () => getPageIntroForPathname(pathname, activeMode, enabledModules),
    [pathname, activeMode, enabledModules]
  );

  const showPageIntroBanner = Boolean(
    isEligibleAdmin &&
      phase === "idle" &&
      localOnboarding &&
      localOnboarding.firstLoginCohort &&
      !localOnboarding.pageTipsDismissed &&
      currentPageIntro &&
      !localOnboarding.seenPages.includes(currentPageIntro.routeKey.toLowerCase())
  );

  const dismissCurrentPageIntro = useCallback(() => {
    if (!currentPageIntro) return;
    void persistAction("mark_page_seen", currentPageIntro.routeKey.toLowerCase());
  }, [currentPageIntro, persistAction]);

  const dismissAllPageIntros = useCallback(() => {
    void persistAction("dismiss_page_tips");
  }, [persistAction]);

  const replayTour = useCallback(
    (options?: { resetPageTips?: boolean; mode?: "welcome" | "tour" }) => {
      if (!isEligibleAdmin) return;
      if (options?.resetPageTips) {
        void persistAction("reset_page_tips");
      }
      setIsReplaySession(true);
      setStepIndex(0);
      if (options?.mode === "tour") {
        if (isSidebarCollapsed) onExpandSidebar();
        if (typeof window !== "undefined" && window.innerWidth < 768) {
          onOpenMobileSidebar?.();
        }
        setPhase("tour");
      } else {
        setPhase("welcome");
      }
    },
    [isEligibleAdmin, persistAction, isSidebarCollapsed, onExpandSidebar, onOpenMobileSidebar]
  );

  const value: OnboardingTourContextValue = useMemo(
    () => ({
      phase,
      activeMode,
      enabledModules,
      steps,
      stepIndex,
      currentStep,
      currentPageIntro,
      showPageIntroBanner,
      isEligibleAdmin,
      startTour,
      nextStep,
      prevStep,
      goToStep,
      openCurrentStepPage,
      quickJumpToPage,
      skipWelcomeKeepPageTips,
      skipEverything,
      finishTour,
      dismissCurrentPageIntro,
      dismissAllPageIntros,
      replayTour,
      setVisibleSidebarNavIds,
    }),
    [
      phase,
      activeMode,
      enabledModules,
      steps,
      stepIndex,
      currentStep,
      currentPageIntro,
      showPageIntroBanner,
      isEligibleAdmin,
      startTour,
      nextStep,
      prevStep,
      goToStep,
      openCurrentStepPage,
      quickJumpToPage,
      skipWelcomeKeepPageTips,
      skipEverything,
      finishTour,
      dismissCurrentPageIntro,
      dismissAllPageIntros,
      replayTour,
      setVisibleSidebarNavIds,
    ]
  );

  return (
    <OnboardingTourContext.Provider value={value}>
      {children}
    </OnboardingTourContext.Provider>
  );
}
