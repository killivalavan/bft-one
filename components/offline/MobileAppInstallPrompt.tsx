"use client";

import React, { useEffect, useState, useRef } from "react";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  X,
  Download,
  Share,
  PlusSquare,
  MoreVertical,
  Smartphone,
  Copy,
  Layers,
  Lock,
  Home,
  Plus,
  Monitor,
  Settings,
  HelpCircle,
  Sparkles,
  ChevronRight,
  Bookmark,
  Search,
  MonitorDown,
  Star,
  Check,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useToast } from "@/components/ui/Toast";
import { useUser } from "@/lib/hooks/useUser";
import { resolveCanonicalHostname } from "@/lib/tenant/hostnameResolver";

const PUBLIC_AUTH_PATHS = [
  "/login",
  "/set-password",
  "/reset-password",
  "/super-admin-login",
  "/super-admin/login",
  "/tenant-not-found",
  "/site",
];

function isPublicOrAuthPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return PUBLIC_AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export const INSTALL_PROMPT_OPEN_EVENT = "bftone_open_install_prompt";
const STORAGE_KEY = "bftone_pwa_install_prompt_v1";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000; // Re-prompt after 7 days if still not installed

export interface InstallPromptOpenDetail {
  tab?: BrowserGuideTab;
  preview?: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface StoredPromptState {
  status: "snoozed" | "installed" | "dismissed";
  ts: number;
}

type BrowserGuideTab = "safari" | "chrome" | "desktop";

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    nav.standalone === true
  );
}

function detectMobileBrowser(): {
  isMobile: boolean;
  isIOS: boolean;
  isIOSSafari: boolean;
  defaultTab: BrowserGuideTab;
} {
  if (typeof window === "undefined") {
    return { isMobile: false, isIOS: false, isIOSSafari: false, defaultTab: "chrome" };
  }
  const ua = window.navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobileViewport = window.innerWidth < 768;
  const isMobile = isIOS || isAndroid || isMobileViewport;
  const isIOSSafari = isIOS && /Safari/i.test(ua) && !/CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua);
  return {
    isMobile,
    isIOS,
    isIOSSafari,
    defaultTab: isIOS ? "safari" : "chrome",
  };
}

export function isPwaInstalled(): boolean {
  if (typeof window === "undefined") return false;
  if (isStandaloneMode()) return true;
  return readStoredState()?.status === "installed";
}

function readStoredState(): StoredPromptState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPromptState;
    if (parsed && typeof parsed.status === "string" && typeof parsed.ts === "number") {
      return parsed;
    }
  } catch {}
  return null;
}

function writeStoredState(status: StoredPromptState["status"]) {
  try {
    const payload: StoredPromptState = { status, ts: Date.now() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {}
}

function BrandAppIcon({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dims =
    size === "sm"
      ? "w-8 h-8 rounded-lg"
      : size === "lg"
      ? "w-11 h-11 rounded-2xl"
      : "w-9 h-9 rounded-xl";
  return (
    <img
      src="/icon-maskable-512x512.png"
      alt="CounterCub"
      className={cn(dims, "object-cover bg-[#2563EB] shadow-sm ring-1 ring-blue-500/20 shrink-0")}
    />
  );
}

/**
 * Modern iOS Safari visual reference mockup matching the real Safari dark UI:
 * Bottom bar (Share ↑) -> Share Sheet ("Add to Home Screen") -> Confirmation card ("Add")
 */
function SafariInstallReference({ hostLabel = "countercub.com" }: { hostLabel?: string }) {
  return (
    <div className="space-y-2.5">
      {/* Step 1: Real Safari Bottom Address Bar & Toolbar */}
      <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
            1
          </span>
          Tap the <strong className="text-slate-900">Share</strong> button at the bottom of Safari
        </p>

        <div className="rounded-xl bg-[#1F1F23] text-slate-300 p-2.5 space-y-2 shadow-xs">
          <div className="h-7 rounded-lg bg-[#2B2B30] px-3 flex items-center justify-center gap-1.5 text-[10.5px] font-semibold text-slate-300 border border-white/5">
            <Lock size={10} className="text-slate-400 shrink-0" aria-hidden="true" />
            <span className="truncate">{hostLabel}</span>
          </div>

          <div className="flex items-center justify-around pt-0.5 text-slate-400">
            <span className="text-base font-medium px-2 select-none" aria-hidden="true">‹</span>
            <span className="text-base font-medium px-2 select-none opacity-35" aria-hidden="true">›</span>

            <div className="relative flex items-center justify-center">
              <span
                className="absolute -inset-1.5 rounded-full bg-blue-400/35 animate-ping"
                aria-hidden="true"
              />
              <span className="relative w-7 h-7 rounded-full bg-[#2563EB] text-white flex items-center justify-center ring-2 ring-blue-300/60">
                <Share size={14} strokeWidth={2.4} aria-hidden="true" />
              </span>
            </div>

            <Copy size={14} className="opacity-70" aria-hidden="true" />
            <Layers size={14} className="opacity-70" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Step 2: Real iOS Share Sheet showing "Add to Home Screen" */}
      <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
            2
          </span>
          Scroll down &amp; tap <strong className="text-slate-900">Add to Home Screen</strong>
        </p>

        <div className="rounded-xl bg-[#2B2B30] text-slate-200 shadow-xs divide-y divide-white/5 overflow-hidden text-[11.5px]">
          <div className="px-3 py-1.5 flex items-center justify-between text-slate-400">
            <span>Copy</span>
            <Copy size={13} aria-hidden="true" />
          </div>
          <div className="px-3 py-1.5 flex items-center justify-between text-slate-400">
            <span>Add Bookmark</span>
            <Bookmark size={13} aria-hidden="true" />
          </div>
          <div className="px-3 py-2 flex items-center justify-between bg-[#2563EB]/25 text-white font-bold ring-1 ring-inset ring-blue-400/60">
            <span>Add to Home Screen</span>
            <PlusSquare size={15} className="text-blue-300 shrink-0" aria-hidden="true" />
          </div>
          <div className="px-3 py-1.5 flex items-center justify-between text-slate-400">
            <span>Find on Page</span>
            <Search size={13} aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Step 3: Real iOS "Add to Home Screen" Confirmation Preview */}
      <div className="rounded-2xl bg-[#1F1F23] text-white p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-emerald-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">
            3
          </span>
          Tap <strong className="text-emerald-300">Add</strong> — saved on your Home Screen
        </p>

        <div className="rounded-xl bg-[#2B2B30] border border-emerald-400/40 p-2.5 space-y-2">
          <div className="flex items-center justify-between text-[10.5px] pb-1.5 border-b border-white/10">
            <span className="text-slate-400 font-medium">Cancel</span>
            <span className="text-white font-bold">Add to Home Screen</span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-extrabold ring-1 ring-emerald-400/50">
              Add
            </span>
          </div>

          <div className="flex items-center gap-2.5 pt-0.5">
            <BrandAppIcon size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-extrabold leading-tight text-white">CounterCub</p>
              <p className="text-[10px] text-slate-400 leading-tight mt-0.5 truncate">
                https://{hostLabel}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Modern Android Chrome visual reference mockup matching the real Chrome UI:
 * Bottom bar (⋮) -> "Install and create shortcut" -> Install / Create shortcut sheet
 */
function ChromeInstallReference() {
  return (
    <div className="space-y-2.5">
      {/* Step 1: Real Chrome Bottom Toolbar with ⋮ Menu */}
      <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
            1
          </span>
          Tap the <strong className="text-slate-900">⋮ Menu</strong> at the bottom right
        </p>

        <div className="rounded-xl bg-[#1F1F23] text-slate-300 px-3 py-2 flex items-center justify-between shadow-xs">
          <Home size={16} className="opacity-70" aria-hidden="true" />
          <Sparkles size={15} className="opacity-70" aria-hidden="true" />
          <span className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center">
            <Plus size={15} aria-hidden="true" />
          </span>
          <span className="w-5 h-5 rounded-md border border-slate-400/70 text-[10px] font-bold flex items-center justify-center leading-none">
            2
          </span>
          <div className="relative flex items-center justify-center">
            <span
              className="absolute -inset-1.5 rounded-full bg-blue-400/35 animate-ping"
              aria-hidden="true"
            />
            <span className="relative w-7 h-7 rounded-full bg-[#2563EB] text-white flex items-center justify-center ring-2 ring-blue-300/60">
              <MoreVertical size={15} strokeWidth={2.5} aria-hidden="true" />
            </span>
          </div>
        </div>
      </div>

      {/* Step 2: Real Chrome Menu showing "Install and create shortcut" */}
      <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
            2
          </span>
          Select <strong className="text-slate-900">Install and create shortcut</strong>
        </p>

        <div className="rounded-xl bg-[#2B2B30] text-slate-200 shadow-xs divide-y divide-white/5 overflow-hidden text-[11.5px]">
          <div className="px-3 py-1.5 flex items-center gap-2.5 text-slate-400">
            <Share size={13} aria-hidden="true" />
            <span>Share...</span>
          </div>
          <div className="px-3 py-2 flex items-center justify-between bg-[#2563EB]/25 text-white font-bold ring-1 ring-inset ring-blue-400/60">
            <span className="inline-flex items-center gap-2.5">
              <Smartphone size={14} className="text-blue-300 shrink-0" aria-hidden="true" />
              <span>Install and create shortcut</span>
            </span>
            <Download size={13} className="text-blue-300 shrink-0" aria-hidden="true" />
          </div>
          <div className="px-3 py-1.5 flex items-center gap-2.5 text-slate-400">
            <Monitor size={13} aria-hidden="true" />
            <span>Desktop site</span>
          </div>
          <div className="px-3 py-1.5 flex items-center gap-2.5 text-slate-400">
            <Settings size={13} aria-hidden="true" />
            <span>Settings</span>
          </div>
          <div className="px-3 py-1.5 flex items-center gap-2.5 text-slate-400">
            <HelpCircle size={13} aria-hidden="true" />
            <span>Help &amp; feedback</span>
          </div>
        </div>
      </div>

      {/* Step 3: Chrome's Actual Dialog Preview */}
      <div className="rounded-2xl bg-[#1F1F23] text-white p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-emerald-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">
            3
          </span>
          Tap <strong className="text-emerald-300">Install</strong> or{" "}
          <strong className="text-blue-300">Create shortcut</strong>
        </p>

        <div className="space-y-1.5">
          <div className="rounded-xl bg-[#2B2B30] border border-emerald-400/40 px-3 py-2 flex items-center gap-2.5">
            <div className="relative shrink-0">
              <BrandAppIcon size="sm" />
              <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-xs">
                <Download size={9} strokeWidth={3} aria-hidden="true" />
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-extrabold leading-tight">Install</p>
              <p className="text-[10px] text-slate-400 leading-tight mt-0.5">
                Opens CounterCub like a native app
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#2B2B30]/80 border border-white/10 px-3 py-2 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandAppIcon size="sm" />
              <div className="min-w-0">
                <p className="text-[11.5px] font-bold leading-tight text-slate-200">
                  Create shortcut
                </p>
                <p className="text-[10px] text-slate-400 leading-tight mt-0.5">
                  Shortcuts open in Chrome
                </p>
              </div>
            </div>
            <ChevronRight size={14} className="text-slate-400 shrink-0" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Modern Desktop Chrome visual reference mockup matching the real Chrome desktop UI:
 * Address bar monitor-download icon -> "Install app" (Next) -> "Add desktop shortcut" (Install)
 */
function DesktopChromeInstallReference({ hostLabel = "countercub.com" }: { hostLabel?: string }) {
  return (
    <div className="space-y-2.5">
      {/* Step 1: Chrome Desktop Address Bar with Monitor-Download Icon + Star */}
      <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
            1
          </span>
          Click the <strong className="text-slate-900">Install</strong> icon in Chrome&apos;s address bar
        </p>

        <div className="rounded-xl bg-[#1F1F23] text-slate-300 px-2.5 py-2 flex items-center gap-2 shadow-xs">
          <div className="flex-1 min-w-0 h-8 rounded-full bg-[#2B2B30] px-3 flex items-center justify-between gap-2 border border-white/5">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-300 truncate">
              <Lock size={10} className="text-slate-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{hostLabel}</span>
            </span>

            <div className="flex items-center gap-2 shrink-0">
              <div className="relative flex items-center justify-center">
                <span
                  className="absolute -inset-1 rounded-full bg-blue-400/35 animate-ping"
                  aria-hidden="true"
                />
                <span className="relative w-6 h-6 rounded-full bg-[#2563EB] text-white flex items-center justify-center ring-2 ring-blue-300/60">
                  <MonitorDown size={13} strokeWidth={2.2} aria-hidden="true" />
                </span>
              </div>
              <Star size={14} className="text-slate-400 shrink-0" aria-hidden="true" />
            </div>
          </div>
          <MoreVertical size={14} className="text-slate-400 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {/* Step 2: Real Chrome "Install app" Dialog ("Next") */}
      <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
            2
          </span>
          Click <strong className="text-slate-900">Next</strong> in the Install app popup
        </p>

        <div className="rounded-xl bg-[#2B2B30] text-slate-200 p-3 shadow-xs space-y-2.5 border border-white/10">
          <div>
            <p className="text-[12px] font-bold text-white leading-tight">Install app</p>
            <p className="text-[9.5px] text-slate-400 mt-0.5 leading-snug">
              Access this site in a dedicated window on your computer
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <BrandAppIcon size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-bold text-white leading-tight truncate">
                CounterCub — Free POS &amp; B2B Billing
              </p>
              <p className="text-[9.5px] text-slate-400 leading-tight mt-0.5 truncate">
                {hostLabel}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="px-2.5 py-1 rounded-full border border-white/20 text-slate-300 text-[10px] font-semibold">
              Learn more
            </span>
            <div className="flex items-center gap-1.5">
              <span className="px-3.5 py-1 rounded-full bg-[#2563EB] text-white text-[10px] font-extrabold ring-2 ring-blue-300/40">
                Next
              </span>
              <span className="px-3 py-1 rounded-full bg-blue-200/90 text-slate-900 text-[10px] font-semibold">
                Cancel
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Step 3: Real Chrome Start Menu & Desktop Shortcut Dialog ("Install") */}
      <div className="rounded-2xl bg-[#1F1F23] text-white p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5">
          <span className="w-4.5 h-4.5 rounded-full bg-emerald-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">
            3
          </span>
          Keep shortcut checked &amp; click <strong className="text-emerald-300">Install</strong>
        </p>

        <div className="rounded-xl bg-[#2B2B30] border border-emerald-400/40 p-3 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <BrandAppIcon size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[9.5px] text-slate-400 leading-tight">Adding to Start Menu</p>
              <p className="text-[10.5px] font-bold leading-tight text-white truncate mt-0.5">
                Chrome Apps &gt; CounterCub
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[10.5px] text-slate-200 font-medium">
            <span className="w-4 h-4 rounded-sm bg-blue-400 text-slate-950 flex items-center justify-center shrink-0">
              <Check size={11} strokeWidth={3.2} aria-hidden="true" />
            </span>
            <span>Add desktop shortcut</span>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="px-2.5 py-1 rounded-full border border-white/20 text-slate-300 text-[10px] font-semibold">
              Learn more
            </span>
            <div className="flex items-center gap-1.5">
              <span className="px-3.5 py-1 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-extrabold ring-2 ring-emerald-300/40">
                Install
              </span>
              <span className="px-3 py-1 rounded-full bg-blue-200/90 text-slate-900 text-[10px] font-semibold">
                Cancel
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MobileAppInstallPrompt() {
  const { toast } = useToast();
  const { user, loading: userLoading } = useUser();
  const pathname = usePathname();
  const prefersReducedMotion = useReducedMotion();
  const [isOpen, setIsOpen] = useState(false);
  const [hostLabel, setHostLabel] = useState("countercub.com");
  const prevUrlRef = useRef<string | null>(null);
  const [isManualPreview, setIsManualPreview] = useState(false);
  const [activeTab, setActiveTab] = useState<BrowserGuideTab>("chrome");
  const [isIOSSafari, setIsIOSSafari] = useState(true);
  const [isIOS, setIsIOS] = useState(false);
  const [canNativeInstall, setCanNativeInstall] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const modalBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || userLoading) return;

    // Never show on marketing website, public auth pages (/login), or if already installed
    const hostKind = resolveCanonicalHostname(window.location.host)?.kind;
    if (hostKind === "marketing" || isStandaloneMode() || !user || isPublicOrAuthPath(pathname)) {
      return;
    }

    setHostLabel(window.location.host || "countercub.com");

    const env = detectMobileBrowser();
    setActiveTab(env.defaultTab);
    setIsIOS(env.isIOS);
    setIsIOSSafari(env.isIOSSafari);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setCanNativeInstall(true);
    };

    const handleAppInstalled = () => {
      writeStoredState("installed");
      deferredPromptRef.current = null;
      setCanNativeInstall(false);
      setIsOpen(false);
      toast({
        title: "CounterCub Installed!",
        description: "Find the CounterCub icon on your home screen for 1-tap access.",
        variant: "success",
      });
    };

    const handleManualOpen = (e: Event) => {
      const detail = (e as CustomEvent<InstallPromptOpenDetail>)?.detail;
      const latest = detectMobileBrowser();
      setActiveTab(detail?.tab || latest.defaultTab);
      setIsIOS(latest.isIOS);
      setIsIOSSafari(latest.isIOSSafari);
      setIsManualPreview(Boolean(detail?.preview));
      setIsOpen(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener(INSTALL_PROMPT_OPEN_EVENT, handleManualOpen);

    // Auto-prompt politely on mobile if first visit OR 7+ days after last snooze
    let timer: number | undefined;
    if (env.isMobile) {
      const saved = readStoredState();
      const shouldShow =
        !saved ||
        (saved.status === "snoozed" && Date.now() - saved.ts >= SNOOZE_MS);

      if (shouldShow) {
        timer = window.setTimeout(() => {
          if (!isStandaloneMode()) {
            setIsOpen(true);
          }
        }, 2500);
      }
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener(INSTALL_PROMPT_OPEN_EVENT, handleManualOpen);
      if (timer) window.clearTimeout(timer);
    };
  }, [toast, user, userLoading, pathname]);

  // Temporarily set address bar to "/" while modal is open so iOS Safari "Add to Home Screen"
  // and Chrome "Create shortcut" save the tenant root URL (https://<tenant>.countercub.com/)
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const currentUrl =
      window.location.pathname + window.location.search + window.location.hash;
    if (currentUrl !== "/") {
      prevUrlRef.current = currentUrl;
      window.history.replaceState(window.history.state, "", "/");
    }
    return () => {
      if (prevUrlRef.current) {
        const restoreUrl = prevUrlRef.current;
        prevUrlRef.current = null;
        window.history.replaceState(window.history.state, "", restoreUrl);
      }
    };
  }, [isOpen]);

  // Lock background page scroll without setting overflow:hidden on html/body
  // (which jumps the sticky desktop sidebar to the top of the document)
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const preventBgScroll = (e: WheelEvent | TouchEvent) => {
      const body = modalBodyRef.current;
      if (body && body.contains(e.target as Node)) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("wheel", preventBgScroll, { passive: false });
    window.addEventListener("touchmove", preventBgScroll, { passive: false });
    return () => {
      window.removeEventListener("wheel", preventBgScroll);
      window.removeEventListener("touchmove", preventBgScroll);
    };
  }, [isOpen]);

  const handleSnooze = () => {
    writeStoredState("snoozed");
    setIsOpen(false);
  };

  const handleDismissForever = () => {
    writeStoredState("dismissed");
    setIsOpen(false);
  };

  const handleNativeInstall = async () => {
    const promptEvent = deferredPromptRef.current;
    if (!promptEvent) return;
    setIsInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") {
        writeStoredState("installed");
        setIsOpen(false);
      } else {
        // User cancelled native dialog — snooze for 7 days and ask again if not installed
        writeStoredState("snoozed");
      }
    } catch {
      // Leave visual guide open as fallback
    } finally {
      setIsInstalling(false);
      deferredPromptRef.current = null;
      setCanNativeInstall(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className={cn(
            "fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 overscroll-contain",
            isManualPreview ? "" : "md:hidden"
          )}
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-install-prompt-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
            onClick={handleSnooze}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px] touch-none"
          />

          {/* Centered Modal Card */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: "spring", stiffness: 360, damping: 30 }
            }
            className="relative z-10 w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden max-h-[calc(100dvh-1.5rem)] sm:max-h-[90vh] flex flex-col"
          >
            {/* Header */}
            <div className="px-4 pt-4 pb-3 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <BrandAppIcon size="lg" />
                <div className="min-w-0">
                  <h2
                    id="mobile-install-prompt-title"
                    className="text-sm sm:text-[15px] font-black text-slate-900 tracking-tight leading-tight"
                  >
                    Install CounterCub App
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    Open from your Home Screen like a native app
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSnooze}
                aria-label="Remind me in 7 days"
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            {/* Body */}
            <div
              ref={modalBodyRef}
              className="px-4 py-3 overflow-y-auto overscroll-contain space-y-3 flex-1"
            >
              {/* 1-Tap Native Install CTA (Android Chrome when supported) */}
              {canNativeInstall && (
                <button
                  type="button"
                  onClick={() => void handleNativeInstall()}
                  disabled={isInstalling}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer active:scale-[0.99] transition-all disabled:opacity-60"
                >
                  <Download size={15} aria-hidden="true" />
                  <span>{isInstalling ? "Opening Installer..." : "Install App Now (1 Tap)"}</span>
                </button>
              )}

              {/* Non-Safari iOS Tip */}
              {isIOS && !isIOSSafari && activeTab === "safari" && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[10.5px] font-semibold text-amber-900 leading-snug">
                  Tip: Open <strong>{hostLabel}</strong> in <strong>Safari</strong> to add it to your iPhone Home Screen.
                </div>
              )}

              {/* Browser Reference Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTab("safari")}
                  className={cn(
                    "py-1.5 rounded-lg transition-all cursor-pointer truncate px-1",
                    activeTab === "safari"
                      ? "bg-white text-slate-900 shadow-2xs font-extrabold"
                      : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  Safari
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("chrome")}
                  className={cn(
                    "py-1.5 rounded-lg transition-all cursor-pointer truncate px-1",
                    activeTab === "chrome"
                      ? "bg-white text-slate-900 shadow-2xs font-extrabold"
                      : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  Android
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("desktop")}
                  className={cn(
                    "py-1.5 rounded-lg transition-all cursor-pointer truncate px-1",
                    activeTab === "desktop"
                      ? "bg-white text-slate-900 shadow-2xs font-extrabold"
                      : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  Desktop
                </button>
              </div>

              {/* Visual Browser Reference Guide */}
              {activeTab === "safari" ? (
                <SafariInstallReference hostLabel={hostLabel} />
              ) : activeTab === "chrome" ? (
                <ChromeInstallReference />
              ) : (
                <DesktopChromeInstallReference hostLabel={hostLabel} />
              )}
            </div>

            {/* Footer Controls */}
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleDismissForever}
                className="text-[10.5px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer whitespace-nowrap"
              >
                Don&apos;t show again
              </button>

              <button
                type="button"
                onClick={handleSnooze}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer transition-colors whitespace-nowrap"
              >
                Maybe Later
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/**
 * Compact Support-page demo card matching ReplayTourCard style so users & admins
 * can preview the mobile Chrome / Safari install guide anytime on desktop or mobile.
 */
export function InstallAppDemoCard() {
  const openDemo = (tab: BrowserGuideTab) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent<InstallPromptOpenDetail>(INSTALL_PROMPT_OPEN_EVENT, {
        detail: { tab, preview: true },
      })
    );
  };

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
          <Smartphone size={17} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">
            App Install Guide &amp; Demo
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-snug">
            Preview the Safari (iPhone), Chrome (Android), and Chrome (Desktop) install guides (repeats every 7 days on mobile until installed).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => openDemo("safari")}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Share size={12} aria-hidden="true" />
          <span>Safari</span>
        </button>
        <button
          type="button"
          onClick={() => openDemo("chrome")}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download size={12} aria-hidden="true" />
          <span>Android</span>
        </button>
        <button
          type="button"
          onClick={() => openDemo("desktop")}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Monitor size={12} aria-hidden="true" />
          <span>Desktop</span>
        </button>
      </div>
    </div>
  );
}
