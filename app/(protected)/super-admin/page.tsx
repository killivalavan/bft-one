"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import { supabaseClient } from "@/lib/supabaseClient";
import { waitForSupportHandoff } from "@/lib/hooks/useUser";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { sanitizeCsvCell } from "@/lib/utils/csv";
import {
  Globe, Plus, Shield, ShieldCheck, Users, CheckCircle, XCircle, ExternalLink,
  Loader2, Building2, Sliders, Lock, Sparkles, AlertTriangle, ArrowLeft,
  TrendingUp, Wallet, ArrowRightLeft, Search, Filter, RefreshCw, Copy,
  Check, Edit3, Coffee, Receipt, CalendarCheck2, Boxes, Contact, Eye, EyeOff,
  ChevronRight, KeyRound, Sparkle, Store, BarChart3, Layers, Trash2, Download,
  MapPin, Clock, DollarSign, LayoutGrid, List, AlertOctagon, CheckSquare, ShieldAlert,
  LifeBuoy, Bug, MessageSquare, Tag, Image as ImageIcon, Send, FileText, PackageCheck, Smartphone,
  Droplets, UtensilsCrossed, Milk, Activity
} from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils/cn";
import {
  generateStoreReferenceId,
  getBusinessStoreId,
  normalizeStorePrefix,
} from "@/lib/utils/storeIdGenerator";
import { CURRENCY_OPTIONS } from "@/lib/utils/currencies";
import {
  addCalendarMonths,
  DEFAULT_PLAN_DEFINITIONS,
  type SubscriptionPlan,
  type SubscriptionRequest,
  type TenantSubscription,
} from "@/lib/subscription/plans";
import { B2C_VENDOR_PRESETS, type B2CVendorPresetKey } from "@/lib/services/b2cEngine";
import { PlanConfigurationPanel } from "@/components/super-admin/PlanConfigurationPanel";
import { SubscriptionManagementModal } from "@/components/super-admin/SubscriptionManagementModal";
import { RenewalRequestsPanel } from "@/components/super-admin/RenewalRequestsPanel";
import { ManageMfaModal } from "@/components/super-admin/ManageMfaModal";
import { EmailCentrePanel } from "@/components/super-admin/EmailCentrePanel";
import { SubscriptionAlertsPanel } from "@/components/super-admin/SubscriptionAlertsPanel";
import { ActivityMonitorPanel } from "@/components/super-admin/ActivityMonitorPanel";
import {
  ClientActivityDrawer,
  FOLLOWUP_STATUS_META,
  HEALTH_STATUS_META,
} from "@/components/super-admin/ClientActivityDrawer";
import {
  formatActiveDuration,
  formatRelativeActivityTime,
} from "@/lib/services/clientActivityEngine";
import type { ClientActivityReport } from "@/app/api/super-admin/activity/route";
import {
  KpiStripShimmer,
  StoreCardsShimmer,
  StoreTableShimmer,
  TopRefreshShimmerBar,
} from "@/components/super-admin/SuperAdminShimmer";
import { validatePasswordPolicy } from "@/lib/utils/passwordPolicy";

const LOCKED_SUPER_ADMIN_EMAIL = "support@countercub.com";
const IDLE_WARNING_MS = 14 * 60 * 1000;
const IDLE_LOCK_MS = 15 * 60 * 1000;

function maskEmailAddress(rawEmail: string): string {
  const trimmed = (rawEmail || "").trim();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0) return "•••";
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visiblePrefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visiblePrefix}•••@${domain}`;
}

export interface SupportTicket {
  id: string;
  ticket_number: string;
  business_id: string;
  creator_email: string;
  creator_name?: string;
  title: string;
  category: string;
  priority: string;
  status: "open" | "in_progress" | "resolved" | "closed";
  description: string;
  attachment_url?: string;
  resolution_notes?: string;
  created_at: string;
  businesses?: { name: string; slug: string };
}

export interface ClientBusiness {
  id: string;
  name: string;
  slug: string;
  plan_type: string;
  max_users: number;
  is_active: boolean;
  user_count: number;
  admin_email: string;
  currency_symbol?: string;
  timezone?: string;
  geofence_lat?: number | null;
  geofence_lng?: number | null;
  geofence_radius_meters?: number;
  geofence_enabled?: boolean;
  enabled_modules: Record<string, any>;
  b2c_vendor_preset?: string | null;
  created_at: string;
  open_issues_count?: number;
  total_issues_count?: number;
  subscription?: TenantSubscription | null;
  active_products_count?: number;
  employee_seats_count?: number;
}

interface PlatformAnalytics {
  totalUsers: number;
  totalBusinesses: number;
  activeTenants: number;
  totalIssues: number;
  openIssues: number;
}

interface DeletedBusinessRecord {
  id: string;
  name: string;
  slug: string;
  store_id?: string;
  admin_email: string;
  plan_type: string;
  deleted_by: string;
  deleted_at: string;
}

type PrimaryBusinessModule = "pos" | "b2b" | "b2c";

const PRIMARY_BUSINESS_MODULES: {
  id: PrimaryBusinessModule;
  label: string;
  desc: string;
  icon: typeof Coffee;
}[] = [
  {
    id: "pos",
    label: "Cafe / Retail POS",
    desc: "Full counter POS, GST & staff",
    icon: Coffee,
  },
  {
    id: "b2b",
    label: "B2B Supply & Wholesale",
    desc: "Wholesale dispatches & ledgers",
    icon: PackageCheck,
  },
  {
    id: "b2c",
    label: "B2C Mobile Delivery",
    desc: "Water cans, tiffin & small vendors",
    icon: Smartphone,
  },
];

const CORE_MODULE_DEFINITIONS = [
  { key: "invoices", label: "Generate Invoices", icon: FileText, desc: "B2B tax invoices, custom rates, PDF generation & history" },
  { key: "sales", label: "Daily Sales", icon: TrendingUp, desc: "Cash & UPI register settlements" },
  { key: "payment_analytics", label: "Payment Analytics", icon: BarChart3, desc: "UPI vs cash trends & payment analytics (disabled on Free plan)" },
  { key: "expenses", label: "Daily Expenses", icon: Receipt, desc: "Purchases, vendor invoices & costs" },
  { key: "timesheet", label: "Timesheets & GPS", icon: CalendarCheck2, desc: "Staff clock-in & GPS geofencing" },
  { key: "stock", label: "Stock Inventory", icon: Boxes, desc: "Inventory quantities, alerts & counts" },
  { key: "salary", label: "Payroll & Salary", icon: Wallet, desc: "Staff compensation & payslips" },
  { key: "contacts", label: "Contacts Directory", icon: Contact, desc: "Staff, emergency & vendor database" },
  { key: "b2b_bridge", label: "B2B Supply Bridge", icon: ArrowRightLeft, desc: "Inter-tenant supplier delivery, auto-stock-in & payment sync" },
];

function getActivePrimaryModule(mods?: Record<string, any> | null): PrimaryBusinessModule {
  if (mods?.b2c_mode) return "b2c";
  if (mods?.baker_mode) return "b2b";
  return "pos";
}

function buildDefaultModulesForPrimary(
  mode: PrimaryBusinessModule,
  planType: string = "pro"
): Record<string, boolean> {
  return {
    billing: mode === "pos",
    invoices: true,
    sales: true,
    payment_analytics: planType !== "free",
    expenses: true,
    timesheet: true,
    stock: true,
    salary: true,
    contacts: true,
    b2b_bridge: mode === "b2b",
    baker_mode: mode === "b2b",
    b2c_mode: mode === "b2c",
  };
}

type B2CPresetSelection = B2CVendorPresetKey | "custom";

function formatB2CModuleBadge(vendorPreset?: string | null): string {
  if (vendorPreset === "water_can") return "B2C · Water";
  if (vendorPreset === "home_food") return "B2C · Tiffin";
  if (vendorPreset === "milk_daily") return "B2C · Milk";
  return "B2C";
}

function B2CPresetSelectorPanel(props: {
  selectedPreset: B2CPresetSelection;
  onSelectPreset: (preset: B2CPresetSelection) => void;
  showSeedCheckbox?: boolean;
  seedProducts?: boolean;
  onToggleSeedProducts?: (checked: boolean) => void;
}) {
  const {
    selectedPreset,
    onSelectPreset,
    showSeedCheckbox = false,
    seedProducts = false,
    onToggleSeedProducts,
  } = props;

  return (
    <div className="p-3.5 rounded-2xl border border-blue-200 bg-[#EFF6FF]/60 space-y-3">
      <div>
        <div className="text-xs font-black text-[#1E3A8A]">
          B2C Business Type &amp; Starter Catalog
        </div>
        <p className="text-[11px] text-[#3B82F6]">
          {showSeedCheckbox
            ? "Configure the B2C business type and optionally load missing starter items."
            : "Creates a B2C workspace pre-loaded with starter items and container tracking."}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {B2C_VENDOR_PRESETS.map((preset) => {
          const PresetIcon =
            preset.key === "water_can"
              ? Droplets
              : preset.key === "home_food"
                ? UtensilsCrossed
                : Milk;
          const isSelected = selectedPreset === preset.key;
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() => onSelectPreset(preset.key)}
              className={cn(
                "p-2.5 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer",
                isSelected
                  ? "bg-white border-[#2563EB] ring-2 ring-[#2563EB]/15 shadow-xs"
                  : "bg-white/80 border-blue-100 hover:border-blue-300"
              )}
            >
              <div
                className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border",
                  isSelected
                    ? "bg-[#2563EB] text-white border-[#2563EB]"
                    : "bg-[#EFF6FF] text-[#2563EB] border-blue-100"
                )}
              >
                <PresetIcon size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold text-[#0F172A] truncate">
                    {preset.title}
                  </span>
                  {isSelected && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-[#DBEAFE] text-[#1E40AF] shrink-0">
                      Selected
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-[#64748B] mt-0.5 leading-snug">
                  {preset.subtitle}
                </p>
                <div className="text-[10px] font-bold text-[#2563EB] mt-1">
                  Pre-loads {preset.products.length} items · Tracks {preset.containerLabel}
                </div>
              </div>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onSelectPreset("custom")}
          className={cn(
            "p-2.5 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer",
            selectedPreset === "custom"
              ? "bg-white border-[#2563EB] ring-2 ring-[#2563EB]/15 shadow-xs"
              : "bg-white/80 border-blue-100 hover:border-blue-300"
          )}
        >
          <div
            className={cn(
              "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border",
              selectedPreset === "custom"
                ? "bg-[#2563EB] text-white border-[#2563EB]"
                : "bg-slate-100 text-slate-600 border-slate-200"
            )}
          >
            <Sliders size={15} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-[#0F172A]">Custom / Empty Catalog</span>
              {selectedPreset === "custom" && (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-[#DBEAFE] text-[#1E40AF] shrink-0">
                  Selected
                </span>
              )}
            </div>
            <p className="text-[10px] text-[#64748B] mt-0.5 leading-snug">
              Start with an empty catalog so items can be added manually later.
            </p>
          </div>
        </button>
      </div>

      {showSeedCheckbox && selectedPreset !== "custom" && onToggleSeedProducts && (
        <label className="flex items-center gap-2 text-xs font-semibold text-[#1E3A8A] bg-white/80 border border-blue-100 rounded-xl px-3 py-2 cursor-pointer">
          <input
            type="checkbox"
            checked={seedProducts}
            onChange={(e) => onToggleSeedProducts(e.target.checked)}
            className="rounded text-[#2563EB] focus:ring-[#2563EB] w-4 h-4 cursor-pointer"
          />
          <span>Pre-load starter items for selected preset (skips existing item names)</span>
        </label>
      )}
    </div>
  );
}

enum SuperAdminView {
  Loading,
  Restricted,
  Ready,
}

export default function SuperAdminPage() {
  const { toast } = useToast();

  const [viewState, setViewState] = useState<SuperAdminView>(SuperAdminView.Loading);
  const [isInitialDataLoading, setIsInitialDataLoading] = useState<boolean>(true);
  const [businesses, setBusinesses] = useState<ClientBusiness[]>([]);
  const [deletedBusinesses, setDeletedBusinesses] = useState<DeletedBusinessRecord[]>([]);
  const [allTickets, setAllTickets] = useState<SupportTicket[]>([]);
  const [analytics, setAnalytics] = useState<PlatformAnalytics | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Privacy Shield (Default Masked PII) & Idle Auto-Lock State
  const [piiMasked, setPiiMasked] = useState<boolean>(true);
  const [revealedEmails, setRevealedEmails] = useState<Record<string, boolean>>({});
  const [idleWarningSeconds, setIdleWarningSeconds] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // View Layout: Table or Cards
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [planFilter, setPlanFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [usageFilter, setUsageFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("newest");

  // Onboard modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Super Admin self-service password change modal state
  const [showChangePassModal, setShowChangePassModal] = useState(false);
  const [saNewPassword, setSaNewPassword] = useState("");
  const [saConfirmPassword, setSaConfirmPassword] = useState("");
  const [saChangePassTotp, setSaChangePassTotp] = useState("");
  const [isUpdatingSaPass, setIsUpdatingSaPass] = useState(false);
  const [showManageMfaModal, setShowManageMfaModal] = useState(false);

  // Edit modal state & tab
  const [editingBiz, setEditingBiz] = useState<ClientBusiness | null>(null);
  const [editTab, setEditTab] = useState<"profile" | "modules" | "geofence" | "password">("profile");
  const [editFormData, setEditFormData] = useState<{
    name: string;
    slug: string;
    plan_type: string;
    max_users: number;
    currency_symbol: string;
    timezone: string;
    geofence_lat: string;
    geofence_lng: string;
    geofence_radius_meters: number;
    geofence_enabled: boolean;
    enabled_modules: Record<string, any>;
    b2cVendorPreset: B2CVendorPresetKey | "custom";
    seedB2cPresetProducts: boolean;
    newAdminPassword?: string;
    tenantResetTotp?: string;
  }>({
    name: "",
    slug: "",
    plan_type: "pro",
    max_users: 25,
    currency_symbol: "₹",
    timezone: "Asia/Kolkata",
    geofence_lat: "",
    geofence_lng: "",
    geofence_radius_meters: 150,
    geofence_enabled: true,
    enabled_modules: {},
    b2cVendorPreset: "water_can",
    seedB2cPresetProducts: false,
    newAdminPassword: "",
    tenantResetTotp: "",
  });
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);

  // Danger Zone: Delete Store Modal state
  const [deletingBiz, setDeletingBiz] = useState<ClientBusiness | null>(null);
  const [confirmDeleteInput, setConfirmDeleteInput] = useState("");
  const [deleteTotpCode, setDeleteTotpCode] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  // Status Toggle Confirmation Modal state (Suspend / Reactivate)
  const [statusConfirmBiz, setStatusConfirmBiz] = useState<ClientBusiness | null>(null);
  const [isTogglingStatus, setIsTogglingStatus] = useState(false);

  // Support Issues Drawer state
  const [selectedBizForIssues, setSelectedBizForIssues] = useState<ClientBusiness | null>(null);
  const [showAllTicketsModal, setShowAllTicketsModal] = useState(false);
  const [ticketStatusFilter, setTicketStatusFilter] = useState<string>("all");
  const [viewingScreenshotUrl, setViewingScreenshotUrl] = useState<string | null>(null);
  const [updatingTicketId, setUpdatingTicketId] = useState<string | null>(null);

  // Clipboard copy state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Plans & Subscriptions state
  const [superAdminSection, setSuperAdminSection] = useState<"tenants" | "activity" | "plans" | "alerts" | "email">("tenants");
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>(() =>
    DEFAULT_PLAN_DEFINITIONS.map((p, idx) => ({ ...p, id: `default-${idx}` }))
  );
  const [subscriptionRequests, setSubscriptionRequests] = useState<SubscriptionRequest[]>([]);
  const [managingSubBiz, setManagingSubBiz] = useState<ClientBusiness | null>(null);

  // Client Activity & Follow-up Monitor state
  const [activityClients, setActivityClients] = useState<ClientActivityReport[]>([]);
  const [activitySummary, setActivitySummary] = useState<{
    totalActiveStores: number;
    healthyCount: number;
    freeAtRiskCount: number;
    needsFollowupCount: number;
    neverUsedCount: number;
    browsingOnlyCount: number;
    dormantOrRiskCount: number;
    totalActiveSeconds7d: number;
    contactedThisWeekCount: number;
  } | null>(null);
  const [telemetryMigrationReady, setTelemetryMigrationReady] = useState<boolean>(true);
  const [selectedActivityBizId, setSelectedActivityBizId] = useState<string | null>(null);

  const activityByBizId = useMemo(() => {
    const map = new Map<string, ClientActivityReport>();
    for (const item of activityClients) {
      map.set(item.businessId, item);
    }
    return map;
  }, [activityClients]);

  const selectedActivityClient = useMemo(
    () => (selectedActivityBizId ? activityByBizId.get(selectedActivityBizId) || null : null),
    [selectedActivityBizId, activityByBizId]
  );

  // New business form state
  const [formData, setFormData] = useState({
    name: "",
    slug: "",
    storePrefix: "",
    storeId: "",
    adminEmail: "",
    adminPassword: "",
    planType: "free",
    maxUsers: 0,
    billingDurationMonths: 1,
    monthlyPrice: 0,
    maxActiveProducts: "5",
    isUnlimitedProducts: false,
    supportLevel: "standard" as "standard" | "priority",
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: "",
    subscriptionStatus: "active" as "active" | "pending",
    useCustomConfig: false,
    currencySymbol: "₹",
    timezone: "Asia/Kolkata",
    geofenceLat: "",
    geofenceLng: "",
    geofenceRadius: 150,
    geofenceEnabled: false,
    modules: buildDefaultModulesForPrimary("pos", "free"),
    b2cVendorPreset: "water_can" as B2CVendorPresetKey | "custom",
  });

  function copyToClipboard(text: string, key: string, label: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast({
        title: "Copied to Clipboard",
        description: `${label}: ${text}`,
        variant: "info",
      });
      setTimeout(() => setCopiedKey(null), 2000);
    }
  }

  // Audited Support Impersonation Modal State (Section 4)
  const [impersonatingBiz, setImpersonatingBiz] = useState<ClientBusiness | null>(null);
  const [impersonationReason, setImpersonationReason] = useState("");
  const [impersonationDuration, setImpersonationDuration] = useState<number>(15);
  const [isStartingImpersonation, setIsStartingImpersonation] = useState(false);
  const [impersonationReauthMode, setImpersonationReauthMode] = useState<"totp" | "password" | null>(null);
  const [reauthFactorId, setReauthFactorId] = useState<string>("");
  const [reauthSecretInput, setReauthSecretInput] = useState<string>("");
  const [isReauthenticating, setIsReauthenticating] = useState(false);
  const [activeSupportSession, setActiveSupportSession] = useState<{
    sessionId: string;
    targetBusinessId: string;
    targetBusinessSlug?: string | null;
    reason?: string;
    expiresAt: string;
  } | null>(null);
  const [isEndingActiveSession, setIsEndingActiveSession] = useState(false);

  useEffect(() => {
    if (!activeSupportSession?.expiresAt) return;
    const expiresAtMs = Date.parse(activeSupportSession.expiresAt);
    if (!Number.isFinite(expiresAtMs)) return;

    const checkExpiry = () => {
      if (Date.now() >= expiresAtMs) {
        setActiveSupportSession(null);
      }
    };

    const delayMs = Math.max(0, expiresAtMs - Date.now());
    const timer = window.setTimeout(checkExpiry, delayMs);
    window.addEventListener("focus", checkExpiry);
    document.addEventListener("visibilitychange", checkExpiry);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", checkExpiry);
      document.removeEventListener("visibilitychange", checkExpiry);
    };
  }, [activeSupportSession]);

  // Lock background page scroll whenever a modal is open
  useEffect(() => {
    const anyModalOpen = Boolean(
      showAddModal ||
      editingBiz ||
      deletingBiz ||
      statusConfirmBiz ||
      impersonatingBiz ||
      selectedBizForIssues ||
      showAllTicketsModal ||
      selectedActivityBizId
    );
    if (!anyModalOpen || typeof document === "undefined") return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [showAddModal, editingBiz, deletingBiz, statusConfirmBiz, impersonatingBiz, selectedBizForIssues, showAllTicketsModal, selectedActivityBizId]);

  function handleSwitchWorkspace(slug: string, name: string, bizId?: string) {
    const matched = businesses.find((b) => (bizId && b.id === bizId) || b.slug === slug);
    setImpersonatingBiz(
      matched || {
        id: bizId || "",
        name,
        slug,
        plan_type: "pro",
        max_users: 25,
        is_active: true,
        enabled_modules: {},
        created_at: new Date().toISOString(),
        user_count: 0,
        admin_email: "",
      }
    );
    setImpersonationReason("");
    setImpersonationDuration(15);
    setImpersonationReauthMode(null);
    setReauthFactorId("");
    setReauthSecretInput("");
  }

  async function handleConfirmSupportImpersonation(e: React.FormEvent) {
    e.preventDefault();
    if (!impersonatingBiz?.id) {
      toast({
        title: "Missing Target Workspace",
        description: "Could not identify target business ID for support impersonation.",
        variant: "error",
      });
      return;
    }

    const trimmedReason = impersonationReason.trim();
    if (trimmedReason.length < 10) {
      toast({
        title: "Audit Reason Required",
        description: "Please provide a specific support reason (at least 10 characters) for the audit log.",
        variant: "error",
      });
      return;
    }

    setIsStartingImpersonation(true);
    try {
      const {
        data: { session },
      } = await supabaseClient.auth.getSession();
      const token = session?.access_token;

      const res = await fetch("/api/super-admin/impersonation", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          target_business_id: impersonatingBiz.id,
          reason: trimmedReason,
          duration_minutes: impersonationDuration,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403 && (data.reauthRequired || data.mfaRequired)) {
          try {
            const { data: factorsData } = await supabaseClient.auth.mfa.listFactors();
            const verifiedTotp = (factorsData?.totp || []).find(
              (f: any) => f.status === "verified"
            );
            if (verifiedTotp) {
              setReauthFactorId(verifiedTotp.id);
              setImpersonationReauthMode("totp");
            } else {
              setImpersonationReauthMode("password");
            }
          } catch {
            setImpersonationReauthMode("password");
          }
          setReauthSecretInput("");
          toast({
            title: "Quick Verification Required",
            description: "Your session is over 30 minutes old. Please verify below to launch support access.",
            variant: "info",
          });
          return;
        }
        throw new Error(data.error || "Failed to authorize support impersonation session.");
      }

      try {
        const { clearTenantClientState } = await import("@/lib/auth/clientLogout");
        await clearTenantClientState();
      } catch { }

      const targetSlug = impersonatingBiz.slug;
      const targetName = impersonatingBiz.name;
      const launchedSessionId: string | undefined = data?.session?.sessionId;
      setImpersonatingBiz(null);

      toast({
        title: `Audited Support Session Active`,
        description: `Opening ${targetName} (${targetSlug}.countercub.com) for ${impersonationDuration} minutes...`,
        variant: "success",
      });

      setTimeout(() => {
        void navigateToTenantWorkspace(targetSlug, launchedSessionId);
      }, 300);
    } catch (err: any) {
      toast({
        title: "Support Impersonation Denied",
        description: err.message || "Could not start support impersonation session.",
        variant: "error",
      });
    } finally {
      setIsStartingImpersonation(false);
    }
  }

  async function navigateToTenantWorkspace(targetSlug: string, sessionId?: string) {
    if (typeof window === "undefined") return;
    const isLocal =
      window.location.hostname === "localhost" ||
      window.location.hostname.endsWith(".localhost") ||
      window.location.hostname === "127.0.0.1";
    const port = window.location.port ? `:${window.location.port}` : "";
    const baseUrl = isLocal
      ? `http://${targetSlug}.localhost${port}/`
      : `https://${targetSlug}.countercub.com/`;

    let handoffHash = "";
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      if (session?.access_token && session?.refresh_token) {
        const payload = JSON.stringify({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          ...(sessionId ? { sessionId } : {}),
        });
        handoffHash = `#cc_support_handoff=${encodeURIComponent(btoa(payload))}`;
      }
    } catch { }

    window.location.href = `${baseUrl}${handoffHash}`;
  }

  async function handleEndActiveSupportSession() {
    setIsEndingActiveSession(true);
    try {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      const token = sessionData?.session?.access_token;
      const res = await fetch("/api/super-admin/impersonation", {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to end active support session.");
      }
      setActiveSupportSession(null);
      toast({
        title: "Support Session Ended",
        description: "The active support impersonation session has been revoked.",
        variant: "info",
      });
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message || "Could not end support session.",
        variant: "error",
      });
    } finally {
      setIsEndingActiveSession(false);
    }
  }

  async function handleStepUpReauthAndLaunch(e: React.FormEvent) {
    e.preventDefault();
    if (!impersonationReauthMode || !reauthSecretInput.trim()) return;

    setIsReauthenticating(true);
    try {
      if (impersonationReauthMode === "totp") {
        const { error: mfaErr } = await supabaseClient.auth.mfa.challengeAndVerify({
          factorId: reauthFactorId,
          code: reauthSecretInput.trim(),
        });
        if (mfaErr) throw mfaErr;
      } else {
        const { data: userData } = await supabaseClient.auth.getUser();
        const email = userData?.user?.email;
        if (!email) throw new Error("Unable to determine Super Admin email.");
        const { error: signErr } = await supabaseClient.auth.signInWithPassword({
          email,
          password: reauthSecretInput,
        });
        if (signErr) throw signErr;
      }

      setImpersonationReauthMode(null);
      setReauthSecretInput("");
      await handleConfirmSupportImpersonation(e);
    } catch (err: any) {
      toast({
        title: "Verification Failed",
        description: err?.message || "Invalid verification code or password.",
        variant: "error",
      });
    } finally {
      setIsReauthenticating(false);
    }
  }

  // Auto re-enable Privacy Shield 2 minutes after global reveal so PII is never left exposed
  useEffect(() => {
    if (piiMasked) return;
    const timer = window.setTimeout(() => {
      setPiiMasked(true);
      setRevealedEmails({});
    }, 2 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [piiMasked]);

  // 15-Minute Idle Auto-Lock for unattended Super Admin sessions + '/' or Ctrl+K search shortcut
  useEffect(() => {
    if (viewState !== SuperAdminView.Ready || typeof window === "undefined") return;

    const bumpActivity = () => {
      lastActivityRef.current = Date.now();
      setIdleWarningSeconds((prev) => (prev !== null ? null : prev));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      bumpActivity();
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (!isTyping && e.key === "/")) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("pointerdown", bumpActivity, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", bumpActivity, { passive: true });
    window.addEventListener("touchstart", bumpActivity, { passive: true });

    const interval = window.setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= IDLE_LOCK_MS) {
        window.clearInterval(interval);
        void supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
        window.location.href = "/super-admin-login";
      } else if (idleMs >= IDLE_WARNING_MS) {
        const remaining = Math.max(1, Math.ceil((IDLE_LOCK_MS - idleMs) / 1000));
        setIdleWarningSeconds(remaining);
      }
    }, 1000);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pointerdown", bumpActivity);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", bumpActivity);
      window.removeEventListener("touchstart", bumpActivity);
    };
  }, [viewState]);

  async function handleUpdateSuperAdminPassword(e: React.FormEvent) {
    e.preventDefault();
    if (saNewPassword !== saConfirmPassword) {
      toast({ title: "Passwords do not match", variant: "error" });
      return;
    }
    const check = validatePasswordPolicy(saNewPassword, "super_admin");
    if (!check.valid) {
      toast({ title: "Weak Password", description: check.errors[0], variant: "error" });
      return;
    }
    const cleanTotp = saChangePassTotp.replace(/\D/g, "");
    if (cleanTotp.length !== 6) {
      toast({
        title: "2FA Code Required",
        description: "Enter the 6-digit code from your Authenticator app to confirm.",
        variant: "error",
      });
      return;
    }
    setIsUpdatingSaPass(true);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;
      const res = await fetch("/api/super-admin/account/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          newPassword: saNewPassword,
          totpCode: cleanTotp,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Could not update Super Admin password.");
      }
      toast({
        title: "Password Updated",
        description: "Your Super Admin password was updated with 2FA verification.",
        variant: "success",
      });
      setShowChangePassModal(false);
      setSaNewPassword("");
      setSaConfirmPassword("");
      setSaChangePassTotp("");
    } catch (err: any) {
      toast({ title: "Update Failed", description: err?.message || "Could not update password.", variant: "error" });
    } finally {
      setIsUpdatingSaPass(false);
    }
  }

  // Export privacy-safe SaaS tenant inventory CSV (zero private merchant sales/expenses/profits)
  function handleExportCSV() {
    if (!businesses.length) {
      toast({ title: "No client data to export", variant: "error" });
      return;
    }

    const headers = [
      "Workspace Name",
      "Store ID",
      "Subdomain",
      "Status",
      "Plan Tier",
      "Seats Used",
      "Seat Limit",
      "Plan Expiry",
      "Admin Contact",
      "Open Tickets",
      "Usage Health",
      "Last Active",
      "7d Active Minutes",
      "30d Real Transactions",
      "Follow-up Status",
      "Created Date",
    ];

    const rows = businesses.map((b) => {
      const act = activityByBizId.get(b.id);
      return [
        sanitizeCsvCell(b.name),
        sanitizeCsvCell(getBusinessStoreId(b).storeId),
        sanitizeCsvCell(`${b.slug}.countercub.com`),
        b.is_active ? "Active" : "Suspended",
        b.plan_type.toUpperCase(),
        b.user_count,
        b.max_users,
        b.subscription?.expiry_date
          ? new Date(b.subscription.expiry_date).toLocaleDateString()
          : "No Expiry",
        sanitizeCsvCell(piiMasked ? maskEmailAddress(b.admin_email) : b.admin_email),
        b.open_issues_count || 0,
        sanitizeCsvCell(act ? HEALTH_STATUS_META[act.healthStatus].shortLabel : "Unknown"),
        sanitizeCsvCell(act?.lastSeenAt ? new Date(act.lastSeenAt).toLocaleDateString() : "Never"),
        act ? Math.round(act.activeSeconds7d / 60) : 0,
        act ? act.realUsage.actions30d : 0,
        sanitizeCsvCell(act ? FOLLOWUP_STATUS_META[act.followup.status].label : "Not Contacted"),
        new Date(b.created_at).toLocaleDateString(),
      ];
    });

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `countercub_workspaces_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: "Export Successful",
      description: `Downloaded SaaS inventory for ${businesses.length} workspaces${piiMasked ? " (emails masked)" : ""}.`,
      variant: "success",
    });
  }

  async function loadBusinessesData(quiet = false) {
    if (quiet) setIsRefreshing(true);

    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;
      const userEmail = session?.user?.email || "support@countercub.com";

      // 0. Prefer authoritative server API (/api/super-admin/businesses) which aggregates across all tenants
      let bizApiError: string | null = null;
      let bizApiStatus: number | null = null;
      const [apiBizRes, ticketsRes, impersonationRes, plansRes, subsRes, activityRes] = await Promise.all([
        fetch("/api/super-admin/businesses", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        })
          .then(async (r) => {
            if (!r.ok) {
              bizApiStatus = r.status;
              const errBody = await r.json().catch(() => ({}));
              bizApiError = errBody?.error || `HTTP ${r.status}`;
              return null;
            }
            return r.json();
          })
          .catch((e) => {
            bizApiError = e?.message || "Network error";
            return null;
          }),
        fetch("/api/support/tickets", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        })
          .then((r) => (r.ok ? r.json() : { tickets: [] }))
          .catch(() => ({ tickets: [] })),
        fetch("/api/super-admin/impersonation", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/super-admin/plans", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/super-admin/subscriptions", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/super-admin/activity", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      if (bizApiStatus === 401) {
        void supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
        if (typeof window !== "undefined") {
          window.location.href = "/super-admin-login";
        }
        return;
      }

      if (bizApiError && !apiBizRes) {
        toast({
          title: "Failed to Load Workspaces",
          description: bizApiError,
          variant: "error",
        });
      }

      if (plansRes?.plans && Array.isArray(plansRes.plans) && plansRes.plans.length > 0) {
        setSubscriptionPlans(plansRes.plans);
      }
      if (subsRes?.requests && Array.isArray(subsRes.requests)) {
        setSubscriptionRequests(subsRes.requests);
      }
      if (activityRes && Array.isArray(activityRes.clients)) {
        setActivityClients(activityRes.clients);
        setActivitySummary(activityRes.summary || null);
        setTelemetryMigrationReady(activityRes.telemetryMigrationReady !== false);
      }

      setActiveSupportSession(
        impersonationRes?.active && impersonationRes?.session
          ? impersonationRes.session
          : null
      );

      // Process tickets per business
      const openIssuesByBiz: Record<string, number> = {};
      const totalIssuesByBiz: Record<string, number> = {};
      let platformTotalIssues = 0;
      let platformOpenIssues = 0;

      const loadedTickets: SupportTicket[] = ticketsRes?.tickets || [];
      setAllTickets(loadedTickets);

      loadedTickets.forEach((t) => {
        const bId = t.business_id;
        totalIssuesByBiz[bId] = (totalIssuesByBiz[bId] || 0) + 1;
        platformTotalIssues += 1;
        if (t.status === "open" || t.status === "in_progress") {
          openIssuesByBiz[bId] = (openIssuesByBiz[bId] || 0) + 1;
          platformOpenIssues += 1;
        }
      });

      if (apiBizRes && Array.isArray(apiBizRes.deletedBusinesses)) {
        setDeletedBusinesses(apiBizRes.deletedBusinesses);
      }

      if (apiBizRes && Array.isArray(apiBizRes.businesses)) {
        const enriched: ClientBusiness[] = apiBizRes.businesses.map((b: any) => ({
          id: b.id,
          name: b.name || "Client Shop",
          slug: b.slug || "shop",
          plan_type: b.plan_type || "pro",
          max_users: b.max_users || 25,
          currency_symbol: b.currency_symbol || "₹",
          timezone: b.timezone || "Asia/Kolkata",
          geofence_lat: b.geofence_lat !== null ? Number(b.geofence_lat) : null,
          geofence_lng: b.geofence_lng !== null ? Number(b.geofence_lng) : null,
          geofence_radius_meters: b.geofence_radius_meters ? Number(b.geofence_radius_meters) : 150,
          geofence_enabled: b.geofence_enabled !== false,
          is_active: b.is_active !== false,
          user_count: Number(b.user_count) || 1,
          admin_email: b.admin_email && b.admin_email !== "None" ? b.admin_email : userEmail,
          b2c_vendor_preset: b.b2c_vendor_preset || b.enabled_modules?._b2c_data?.vendorPreset || null,
          enabled_modules: b.enabled_modules || {
            billing: true,
            invoices: true,
            sales: true,
            expenses: true,
            timesheet: true,
            stock: true,
            salary: true,
            contacts: true,
          },
          created_at: b.created_at || new Date().toISOString(),
          subscription: b.subscription || null,
          active_products_count: Number(b.active_products_count) || 0,
          employee_seats_count: Number(b.employee_seats_count) || 0,
          open_issues_count: openIssuesByBiz[b.id] || 0,
          total_issues_count: totalIssuesByBiz[b.id] || 0,
        }));

        setBusinesses(enriched);
        setAnalytics({
          totalUsers: Number(apiBizRes.analytics?.totalUsers) || enriched.length,
          totalBusinesses: enriched.length,
          activeTenants: enriched.filter((b) => b.is_active).length,
          totalIssues: platformTotalIssues,
          openIssues: platformOpenIssues,
        });
      }
    } catch (e: any) {
      console.error("Failed to load platform data:", e);
    } finally {
      setIsInitialDataLoading(false);
      setIsRefreshing(false);
    }
  }

  // Initial Auth & Permission Gate
  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      try {
        await waitForSupportHandoff();
        const { data: { session } } = await supabaseClient.auth.getSession();
        const currentUser = session?.user;

        if (!currentUser) {
          if (isMounted) setViewState(SuperAdminView.Restricted);
          return;
        }

        // Query profiles table via /api/user/me server endpoint (immune to client RLS)
        const token = session?.access_token;
        let isSuper = false;

        try {
          const res = await fetch("/api/user/me", {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: "no-store",
          });
          if (res.ok) {
            const data = await res.json();
            isSuper = Boolean(data?.flags?.isSuperAdmin);
          }
        } catch { }

        if (!isSuper) {
          const { data: profile } = await supabaseClient
            .from("profiles")
            .select("is_super_admin")
            .eq("id", currentUser.id)
            .maybeSingle();
          isSuper = Boolean(profile?.is_super_admin);
        }

        if (!isSuper) {
          if (isMounted) setViewState(SuperAdminView.Restricted);
          return;
        }

        // Enforce mandatory AAL2 MFA before rendering Super Admin dashboard
        const aalRes = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aalRes.data?.currentLevel !== "aal2") {
          if (typeof window !== "undefined") {
            window.location.href = "/super-admin-login";
          }
          return;
        }

        if (isMounted) {
          setViewState(SuperAdminView.Ready);
        }

        await loadBusinessesData();
      } catch (err) {
        console.error("Super Admin Auth Gate error:", err);
        if (isMounted) setViewState(SuperAdminView.Restricted);
      }
    }

    initAuth();

    const onOpenChangePass = () => setShowChangePassModal(true);
    const onOpenManage2fa = () => setShowManageMfaModal(true);
    window.addEventListener("superadmin:open-change-password", onOpenChangePass);
    window.addEventListener("superadmin:open-manage-2fa", onOpenManage2fa);

    return () => {
      isMounted = false;
      window.removeEventListener("superadmin:open-change-password", onOpenChangePass);
      window.removeEventListener("superadmin:open-manage-2fa", onOpenManage2fa);
    };
  }, []);

  // Update Ticket Status
  async function handleUpdateTicketStatus(ticketId: string, newStatus: string, resolutionNotes?: string) {
    setUpdatingTicketId(ticketId);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;

      const res = await fetch("/api/support/tickets", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token || ""}`,
        },
        body: JSON.stringify({
          ticketId,
          status: newStatus,
          resolutionNotes,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to update ticket.");
      }

      toast({
        title: "Ticket Status Updated",
        description: `Marked as ${newStatus.toUpperCase()}`,
        variant: "success",
      });

      await loadBusinessesData(true);
    } catch (err: any) {
      toast({ title: "Update Failed", description: err.message, variant: "error" });
    } finally {
      setUpdatingTicketId(null);
    }
  }

  // Auto-generate slug, Store Prefix, and Store Reference ID from business name
  function handleNameChange(name: string) {
    const slug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    const { prefix, storeId: freshStoreId } = generateStoreReferenceId(name);
    setFormData((prev) => {
      const existingDigits = prev.storeId.replace(/^[A-Z]+/, "");
      const nextStoreId =
        name.trim().length > 0
          ? existingDigits && /^\d{4,5}$/.test(existingDigits)
            ? `${prefix}${existingDigits}`
            : freshStoreId
          : "";
      return {
        ...prev,
        name,
        slug,
        storePrefix: name.trim().length > 0 ? prefix : "",
        storeId: nextStoreId,
      };
    });
  }

  function generateSecurePassword(isEdit = false) {
    const charset = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*";
    let pwd = "";
    for (let i = 0; i < 14; i++) {
      pwd += charset.charAt(Math.floor(Math.random() * charset.length));
    }
    if (isEdit) {
      setEditFormData((prev) => ({ ...prev, newAdminPassword: pwd }));
    } else {
      setFormData((prev) => ({ ...prev, adminPassword: pwd }));
      setShowPassword(true);
    }
  }

  async function handleCreateBusiness(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.name || !formData.slug || !formData.adminEmail) {
      toast({ title: "Please fill all required fields", variant: "error" });
      return;
    }

    const adminMailId = formData.adminEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminMailId)) {
      toast({
        title: "Valid Mail ID Required",
        description: "Please enter a valid Store Admin Mail ID.",
        variant: "error",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;

      // Try server API first
      let createdPayload: any = null;
      try {
        const res = await fetch("/api/super-admin/businesses", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token || ""}`,
          },
          body: JSON.stringify({
            name: formData.name,
            slug: formData.slug,
            storeId: formData.storeId,
            storePrefix: formData.storePrefix,
            adminEmail: adminMailId,
            planType: formData.planType,
            maxUsers: Number(formData.maxUsers),
            billingDurationMonths: formData.planType === "free" ? null : Number(formData.billingDurationMonths),
            startDate: formData.startDate || undefined,
            expiryDate: formData.planType === "free" ? null : (formData.expiryDate || null),
            subscriptionStatus: formData.subscriptionStatus,
            customOverrides: formData.useCustomConfig
              ? {
                monthly_price: formData.monthlyPrice,
                max_active_products: formData.maxActiveProducts,
                is_unlimited_products: formData.isUnlimitedProducts,
                max_employee_seats: formData.maxUsers,
                support_level: formData.supportLevel,
              }
              : undefined,
            currencySymbol: formData.currencySymbol,
            timezone: formData.timezone,
            geofenceLat: formData.geofenceLat ? Number(formData.geofenceLat) : null,
            geofenceLng: formData.geofenceLng ? Number(formData.geofenceLng) : null,
            geofenceRadiusMeters: Number(formData.geofenceRadius) || 150,
            geofenceEnabled: formData.geofenceEnabled,
            enabledModules: formData.modules,
            b2cVendorPreset: formData.modules.b2c_mode ? formData.b2cVendorPreset : undefined,
          }),
        });

        if (res.ok) {
          createdPayload = await res.json().catch(() => null);
        } else {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "Onboarding request failed.");
        }
      } catch (apiErr: any) {
        throw apiErr;
      }

      const welcomeStatus = createdPayload?.welcomeEmail?.status;
      const welcomeRecipient = createdPayload?.welcomeEmail?.recipientEmail;
      if (welcomeStatus === "failed") {
        toast({
          title: "Client Onboarded (Welcome Email Queued)",
          description: `${formData.name} is ready at ${formData.slug}.countercub.com, but the welcome email to ${welcomeRecipient || "admin"} failed and is queued for retry.`,
          variant: "info",
        });
      } else {
        toast({
          title: "Client Onboarded Successfully!",
          description: welcomeRecipient
            ? `${formData.name} is ready at ${formData.slug}.countercub.com. Welcome email sent to ${welcomeRecipient}.`
            : `${formData.name} is ready at ${formData.slug}.countercub.com`,
          variant: "success",
        });
      }

      setShowAddModal(false);
      setFormData({
        name: "",
        slug: "",
        storePrefix: "",
        storeId: "",
        adminEmail: "",
        adminPassword: "",
        planType: "free",
        maxUsers: 0,
        billingDurationMonths: 1,
        monthlyPrice: 0,
        maxActiveProducts: "5",
        isUnlimitedProducts: false,
        supportLevel: "standard",
        startDate: new Date().toISOString().slice(0, 10),
        expiryDate: "",
        subscriptionStatus: "active",
        useCustomConfig: false,
        currencySymbol: "₹",
        timezone: "Asia/Kolkata",
        geofenceLat: "",
        geofenceLng: "",
        geofenceRadius: 150,
        geofenceEnabled: false,
        modules: buildDefaultModulesForPrimary("pos", "free"),
        b2cVendorPreset: "water_can",
      });

      await loadBusinessesData(true);
    } catch (err: any) {
      toast({
        title: "Onboarding Failed",
        description: err.message,
        variant: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function openEditModal(biz: ClientBusiness) {
    setEditingBiz(biz);
    setEditTab("profile");
    const existingPreset = biz.b2c_vendor_preset || biz.enabled_modules?._b2c_data?.vendorPreset;
    const resolvedEditPreset: B2CVendorPresetKey | "custom" =
      existingPreset === "water_can" || existingPreset === "home_food" || existingPreset === "milk_daily"
        ? existingPreset
        : Boolean(biz.enabled_modules?.b2c_mode)
          ? "custom"
          : "water_can";

    const resolvedPrimaryMode = getActivePrimaryModule(biz.enabled_modules);

    setEditFormData({
      name: biz.name || "",
      slug: biz.slug || "",
      plan_type: biz.plan_type || "pro",
      max_users: biz.max_users || 25,
      currency_symbol: biz.currency_symbol || "₹",
      timezone: biz.timezone || "Asia/Kolkata",
      geofence_lat: biz.geofence_lat ? String(biz.geofence_lat) : "",
      geofence_lng: biz.geofence_lng ? String(biz.geofence_lng) : "",
      geofence_radius_meters: biz.geofence_radius_meters || 150,
      geofence_enabled: biz.geofence_enabled !== false,
      newAdminPassword: "",
      tenantResetTotp: "",
      b2cVendorPreset: resolvedEditPreset,
      seedB2cPresetProducts: false,
      enabled_modules: {
        ...(biz.enabled_modules || {}),
        billing: resolvedPrimaryMode === "pos",
        invoices: biz.enabled_modules?.invoices ?? true,
        sales: biz.enabled_modules?.sales ?? true,
        payment_analytics:
          biz.enabled_modules?.payment_analytics !== undefined
            ? Boolean(biz.enabled_modules.payment_analytics)
            : (biz.plan_type || "").toLowerCase() !== "free",
        expenses: biz.enabled_modules?.expenses ?? true,
        timesheet: biz.enabled_modules?.timesheet ?? true,
        stock: biz.enabled_modules?.stock ?? true,
        salary: biz.enabled_modules?.salary ?? true,
        contacts: biz.enabled_modules?.contacts ?? true,
        b2b_bridge: resolvedPrimaryMode === "b2b" ? Boolean(biz.enabled_modules?.b2b_bridge ?? true) : false,
        baker_mode: resolvedPrimaryMode === "b2b",
        b2c_mode: resolvedPrimaryMode === "b2c",
      },
    });
  }

  async function handleSaveClientSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBiz) return;

    const wantsPasswordReset = Boolean(
      editFormData.newAdminPassword && editFormData.newAdminPassword.trim().length > 0
    );
    const cleanResetTotp = (editFormData.tenantResetTotp || "").replace(/\D/g, "");
    if (wantsPasswordReset) {
      const pwPolicy = validatePasswordPolicy(editFormData.newAdminPassword!.trim(), "admin");
      if (!pwPolicy.valid) {
        toast({
          title: "Weak Store Admin Password",
          description: pwPolicy.errors[0],
          variant: "error",
        });
        return;
      }
      if (cleanResetTotp.length !== 6) {
        toast({
          title: "2FA Code Required",
          description: "Enter your 6-digit Authenticator code to reset the Store Admin password.",
          variant: "error",
        });
        return;
      }
    }

    setIsEditSubmitting(true);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;

      // 1. Update business details via API
      const res = await fetch("/api/super-admin/businesses", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token || ""}`,
        },
        body: JSON.stringify({
          id: editingBiz.id,
          name: editFormData.name,
          slug: editFormData.slug,
          plan_type: editFormData.plan_type,
          max_users: Number(editFormData.max_users),
          currency_symbol: editFormData.currency_symbol,
          timezone: editFormData.timezone,
          geofence_lat: editFormData.geofence_lat ? Number(editFormData.geofence_lat) : null,
          geofence_lng: editFormData.geofence_lng ? Number(editFormData.geofence_lng) : null,
          geofence_radius_meters: Number(editFormData.geofence_radius_meters) || 150,
          geofence_enabled: editFormData.geofence_enabled,
          enabled_modules: editFormData.enabled_modules,
          b2cVendorPreset: editFormData.enabled_modules.b2c_mode
            ? editFormData.b2cVendorPreset
            : undefined,
          seedB2cPresetProducts: Boolean(
            editFormData.enabled_modules.b2c_mode && editFormData.seedB2cPresetProducts
          ),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to update business configuration.");
      }

      // 2. If password reset requested (2FA step-up verified)
      if (wantsPasswordReset) {
        const resetRes = await fetch("/api/super-admin/reset-password", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token || ""}`,
          },
          body: JSON.stringify({
            businessId: editingBiz.id,
            newPassword: editFormData.newAdminPassword!.trim(),
            totpCode: cleanResetTotp,
          }),
        });

        if (!resetRes.ok) {
          const rErr = await resetRes.json().catch(() => ({}));
          toast({
            title: "Settings saved, but password reset failed",
            description: rErr.error || "Could not update admin password.",
            variant: "error",
          });
        } else {
          toast({
            title: "Admin Password Reset",
            description: `Updated credentials for ${editingBiz.name} admin account.`,
            variant: "success",
          });
        }
      }

      toast({
        title: "Client Settings Saved",
        description: `Successfully updated configuration for ${editFormData.name}.`,
        variant: "success",
      });

      try { localStorage.removeItem("bftone_tenant_cache"); } catch { }
      setEditingBiz(null);
      await loadBusinessesData(true);
    } catch (e: any) {
      toast({ title: "Failed to update settings", description: e.message, variant: "error" });
    } finally {
      setIsEditSubmitting(false);
    }
  }

  // Toggle active/suspended status (executed after confirmation modal)
  async function toggleBusinessStatus(biz: ClientBusiness) {
    setIsTogglingStatus(true);
    try {
      const nextStatus = !biz.is_active;
      // Optimistic update
      setBusinesses((prev) =>
        prev.map((b) => (b.id === biz.id ? { ...b, is_active: nextStatus } : b))
      );

      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;

      const res = await fetch("/api/super-admin/businesses", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token || ""}`,
        },
        body: JSON.stringify({
          id: biz.id,
          is_active: nextStatus,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to toggle status.");
      }

      toast({
        title: `Client ${nextStatus ? "Activated" : "Suspended"}`,
        description: `${biz.name} is now ${nextStatus ? "active and online" : "temporarily suspended"}.`,
        variant: nextStatus ? "success" : "info",
      });

      setStatusConfirmBiz(null);
      await loadBusinessesData(true);
    } catch (e: any) {
      toast({ title: "Failed to update status", description: e.message, variant: "error" });
      await loadBusinessesData(true);
    } finally {
      setIsTogglingStatus(false);
    }
  }

  // Delete / Offboard Business
  async function handleDeleteBusiness() {
    if (!deletingBiz) return;

    if (confirmDeleteInput.trim().toLowerCase() !== deletingBiz.name.trim().toLowerCase()) {
      toast({
        title: "Confirmation Name Mismatch",
        description: `Please type "${deletingBiz.name}" exactly to confirm deletion.`,
        variant: "error",
      });
      return;
    }

    const cleanDeleteTotp = deleteTotpCode.replace(/\D/g, "");
    if (cleanDeleteTotp.length !== 6) {
      toast({
        title: "2FA Code Required",
        description: "Enter your 6-digit Authenticator code to confirm permanent store deletion.",
        variant: "error",
      });
      return;
    }

    setIsDeleting(true);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const token = session?.access_token;

      const res = await fetch("/api/super-admin/businesses", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token || ""}`,
        },
        body: JSON.stringify({
          businessId: deletingBiz.id,
          confirmName: confirmDeleteInput.trim(),
          totpCode: cleanDeleteTotp,
        }),
      });

      const resData = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(resData.error || "Failed to delete business.");
      }

      toast({
        title: "Store Deleted Permanently",
        description: resData.message || `${deletingBiz.name} was removed from the platform.`,
        variant: "success",
      });

      setDeletingBiz(null);
      setConfirmDeleteInput("");
      setDeleteTotpCode("");
      await loadBusinessesData(true);
    } catch (err: any) {
      toast({
        title: "Deletion Failed",
        description: err.message,
        variant: "error",
      });
    } finally {
      setIsDeleting(false);
    }
  }

  // Filter & Sort businesses
  const filteredBusinesses = useMemo(() => {
    return businesses
      .filter((b) => {
        const query = searchQuery.toLowerCase().trim();
        const matchesQuery =
          !query ||
          b.name.toLowerCase().includes(query) ||
          b.slug.toLowerCase().includes(query) ||
          b.admin_email.toLowerCase().includes(query) ||
          b.id.toLowerCase().includes(query);

        const matchesPlan = planFilter === "all" || b.plan_type === planFilter;
        const matchesStatus =
          statusFilter === "all" ||
          (statusFilter === "active" && b.is_active) ||
          (statusFilter === "suspended" && !b.is_active);

        const act = activityByBizId.get(b.id);
        const matchesUsage =
          usageFilter === "all" ||
          (usageFilter === "needs_followup" && Boolean(act?.needsFollowup)) ||
          (usageFilter === "never_used" && act?.healthStatus === "never_used") ||
          (usageFilter === "browsing_only" && act?.healthStatus === "browsing_only") ||
          (usageFilter === "healthy" && act?.healthStatus === "healthy");

        return matchesQuery && matchesPlan && matchesStatus && matchesUsage;
      })
      .sort((a, b) => {
        if (sortBy === "risk") {
          return (activityByBizId.get(b.id)?.churnRiskScore || 0) - (activityByBizId.get(a.id)?.churnRiskScore || 0);
        }
        if (sortBy === "time7d") {
          return (activityByBizId.get(b.id)?.activeSeconds7d || 0) - (activityByBizId.get(a.id)?.activeSeconds7d || 0);
        }
        if (sortBy === "plan") {
          const rank: Record<string, number> = { enterprise: 4, business: 4, pro: 3, basic: 2, starter: 2, free: 1 };
          return (rank[b.plan_type] || 0) - (rank[a.plan_type] || 0);
        }
        if (sortBy === "users") return (b.user_count || 0) - (a.user_count || 0);
        if (sortBy === "issues") return (b.open_issues_count || 0) - (a.open_issues_count || 0);
        if (sortBy === "name") return a.name.localeCompare(b.name);
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [businesses, searchQuery, planFilter, statusFilter, usageFilter, sortBy, activityByBizId]);

  const filteredDeletedBusinesses = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    return deletedBusinesses.filter((d) => {
      if (!query) return true;
      return (
        d.name.toLowerCase().includes(query) ||
        d.slug.toLowerCase().includes(query) ||
        (d.store_id || "").toLowerCase().includes(query) ||
        d.admin_email.toLowerCase().includes(query)
      );
    });
  }, [deletedBusinesses, searchQuery]);

  // Filtered support tickets for the Issues Drawer
  const displayedTickets = useMemo(() => {
    let list = allTickets;
    if (selectedBizForIssues) {
      list = list.filter((t) => t.business_id === selectedBizForIssues.id);
    }
    if (ticketStatusFilter !== "all") {
      list = list.filter((t) => t.status === ticketStatusFilter);
    }
    return list;
  }, [allTickets, selectedBizForIssues, ticketStatusFilter]);

  if (viewState === SuperAdminView.Loading) {
    return (
      <div className="w-full space-y-5 pb-12">
        <div className="rounded-xl bg-[#0B132B] border border-slate-800 px-5 py-4 flex items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-4 w-48 rounded bg-slate-800 animate-pulse" />
            <div className="h-6 w-56 rounded bg-slate-800 animate-pulse" />
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <div className="h-9 w-24 rounded-lg bg-slate-800 animate-pulse" />
            <div className="h-9 w-36 rounded-lg bg-blue-900/50 animate-pulse" />
          </div>
        </div>
        <KpiStripShimmer />
        <Card className="border border-[#E2E8F0] shadow-2xs bg-white rounded-xl overflow-hidden">
          <StoreTableShimmer rows={5} />
        </Card>
      </div>
    );
  }

  if (viewState === SuperAdminView.Restricted) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center text-center p-6 space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shadow-lg shadow-rose-500/10 border border-rose-200">
          <Shield size={32} />
        </div>
        <h1 className="text-2xl font-bold text-[#0F172A]">Platform Access Restricted</h1>
        <p className="text-[#64748B] max-w-md text-sm">
          This portal is reserved for CounterCub Platform Super Administrators. Regular business administrators and staff members cannot access platform infrastructure.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/super-admin-login"
            className="inline-flex items-center gap-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
          >
            <Lock size={14} /> Platform Owner 2FA Login
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-[#0F172A] border border-[#E2E8F0] font-semibold text-xs px-4 py-2.5 rounded-xl transition-all cursor-pointer"
          >
            <ArrowLeft size={14} /> Return to Store Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const totalUsers = analytics?.totalUsers ?? businesses.reduce((acc, b) => acc + (b.user_count || 0), 0);
  const activeClients = analytics?.activeTenants ?? businesses.filter((b) => b.is_active).length;
  const totalIssues = analytics?.totalIssues || 0;
  const openIssues = analytics?.openIssues || 0;

  // Compute CounterCub's own SaaS Subscription KPIs (zero merchant GMV/cost/profit exposure)
  const planPriceLookup = new Map<string, number>();
  for (const p of subscriptionPlans) {
    planPriceLookup.set(String(p.plan_key || "").toLowerCase(), Number(p.monthly_price) || 0);
  }
  let paidWorkspacesCount = 0;
  let estimatedMonthlyMrr = 0;
  let expiringWithin7DaysCount = 0;
  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const b of businesses) {
    if (!b.is_active) continue;
    const planKey = String(
      b.subscription?.plan_key_snapshot || b.plan_type || "free"
    ).toLowerCase();
    const subPrice =
      b.subscription && typeof b.subscription.price_snapshot === "number"
        ? b.subscription.price_snapshot
        : planPriceLookup.get(planKey) ?? 0;
    if (planKey !== "free" && subPrice > 0) {
      paidWorkspacesCount += 1;
      estimatedMonthlyMrr += subPrice;
    }
    if (b.subscription?.expiry_date) {
      const expMs = Date.parse(b.subscription.expiry_date);
      if (Number.isFinite(expMs) && expMs >= nowMs && expMs - nowMs <= sevenDaysMs) {
        expiringWithin7DaysCount += 1;
      }
    }
  }
  const freeWorkspacesCount = Math.max(0, activeClients - paidWorkspacesCount);
  const pendingRenewalCount = subscriptionRequests.filter((r) => r.request_status === "pending").length;

  const formatAdminEmail = (idKey: string, emailStr: string) => {
    if (!piiMasked || revealedEmails[idKey]) return emailStr;
    return maskEmailAddress(emailStr);
  };
  const toggleRevealEmail = (idKey: string) => {
    setRevealedEmails((prev) => ({ ...prev, [idKey]: !prev[idKey] }));
  };

  const activeSupportBiz = activeSupportSession
    ? businesses.find((b) => b.id === activeSupportSession.targetBusinessId) || null
    : null;
  const activeSupportLabel =
    activeSupportBiz?.name ||
    activeSupportSession?.targetBusinessSlug ||
    activeSupportSession?.targetBusinessId ||
    "";
  const activeSupportSlug =
    activeSupportSession?.targetBusinessSlug || activeSupportBiz?.slug || null;

  return (
    <div className="w-full space-y-5 pb-16 animate-in fade-in duration-200">
      {idleWarningSeconds !== null && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold shadow-2xs"
        >
          <div className="flex items-center gap-2">
            <Lock size={14} className="text-rose-600 shrink-0" />
            <span>
              Inactivity Security Lock: Your Super Admin session will auto-lock in{" "}
              <strong className="font-mono">{idleWarningSeconds}s</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              lastActivityRef.current = Date.now();
              setIdleWarningSeconds(null);
            }}
            className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            Stay Signed In
          </button>
        </div>
      )}
      {activeSupportSession && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 shadow-sm">
          <div className="flex items-start sm:items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs sm:text-sm">
              <span className="font-bold">Active Support Session:</span>{" "}
              <span>
                You are currently authorized for{" "}
                <strong>{activeSupportLabel}</strong>{" "}
                {activeSupportBiz?.name && activeSupportSlug ? (
                  <span className="font-mono text-xs text-amber-700">({activeSupportSlug})</span>
                ) : null}{" "}
                (expires{" "}
                {new Date(activeSupportSession.expiresAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                ).
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeSupportSlug && (
              <Button
                size="sm"
                onClick={() =>
                  void navigateToTenantWorkspace(
                    activeSupportSlug,
                    activeSupportSession.sessionId
                  )
                }
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-3 py-1.5 rounded-xl"
              >
                Return to Store
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={isEndingActiveSession}
              onClick={handleEndActiveSupportSession}
              className="border-amber-300 text-amber-800 hover:bg-amber-100 text-xs font-semibold px-3 py-1.5 rounded-xl"
            >
              {isEndingActiveSession ? "Ending..." : "End Session"}
            </Button>
          </div>
        </div>
      )}

      {/* Compact Executive Command Header */}
      <div className="relative rounded-xl overflow-hidden bg-gradient-to-r from-[#0B132B] via-[#0F172A] to-[#1E3A8A] text-white shadow-sm border border-slate-800 px-4 sm:px-6 py-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-500/20 text-blue-200 text-[11px] font-bold uppercase tracking-wider border border-blue-400/30">
                <Globe size={12} className="text-blue-300" />
                <span>CounterCub Super Admin Portal</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>{LOCKED_SUPER_ADMIN_EMAIL}</span>
                <Lock size={10} className="text-emerald-300/80" />
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Platform Command Center
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto lg:shrink-0">
            <button
              type="button"
              onClick={() => {
                setPiiMasked((prev) => !prev);
                setRevealedEmails({});
              }}
              className={cn(
                "h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                piiMasked
                  ? "bg-slate-800/90 hover:bg-slate-800 text-emerald-300 border-slate-700"
                  : "bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-400/40"
              )}
              title={
                piiMasked
                  ? "Privacy Shield On: Client admin emails are masked. Click to reveal for 2 minutes."
                  : "Client emails visible (auto-masks in 2m). Click to re-mask immediately."
              }
            >
              {piiMasked ? <EyeOff size={14} /> : <Eye size={14} />}
              <span>{piiMasked ? "PII Masked" : "PII Visible"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAllTicketsModal(true)}
              className={cn(
                "h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                openIssues > 0
                  ? "bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-400/40"
                  : "bg-slate-800/90 hover:bg-slate-800 text-slate-200 border-slate-700"
              )}
            >
              <LifeBuoy size={14} className={openIssues > 0 ? "text-amber-300" : "text-slate-400"} />
              <span>Tickets ({openIssues})</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="h-9 px-2.5 sm:px-3 rounded-lg bg-slate-800/90 hover:bg-slate-800 text-slate-200 border border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              title="Export sanitized SaaS workspace inventory CSV"
            >
              <Download size={14} className="text-sky-400" />
              <span className="hidden sm:inline">Export</span>
            </button>

            <button
              type="button"
              onClick={() => loadBusinessesData(true)}
              disabled={isRefreshing}
              className="h-9 px-2.5 sm:px-3 rounded-lg bg-slate-800/90 hover:bg-slate-800 text-slate-200 border border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
              title="Refresh platform workspaces"
            >
              <RefreshCw size={14} className={cn(isRefreshing && "animate-spin text-blue-400")} />
              <span className="hidden sm:inline">{isRefreshing ? "Syncing" : "Refresh"}</span>
            </button>

            <Button
              onClick={() => setShowAddModal(true)}
              className="h-9 w-full sm:w-auto justify-center bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs px-4 rounded-lg shadow-sm transition-all inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus size={15} />
              <span>Onboard Store</span>
            </Button>
          </div>
        </div>
      </div>

      {/* 4 Concise SaaS Control-Plane KPI Cards (with Shimmer Skeleton on initial load) */}
      {isInitialDataLoading ? (
        <KpiStripShimmer />
      ) : (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3.5">
          {/* 1. Active Workspaces */}
          <Card className="border border-[#E2E8F0] shadow-2xs bg-white rounded-xl p-3 sm:p-4 flex items-start justify-between gap-2 min-w-0">
            <div className="space-y-0.5 sm:space-y-1 min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-[#64748B] uppercase tracking-wider truncate">Active Workspaces</p>
              <h3 className="text-base sm:text-xl font-black text-[#0F172A] tracking-tight font-mono">
                {activeClients} <span className="text-[11px] sm:text-xs font-semibold text-[#64748B]">/ {businesses.length}</span>
              </h3>
              <p className="text-[10px] sm:text-[11px] text-[#16A34A] font-semibold truncate">
                {businesses.length > 0
                  ? `${((activeClients / businesses.length) * 100).toFixed(0)}% online`
                  : "No workspaces"}
              </p>
            </div>
            <div className="p-1.5 sm:p-2 bg-[#EFF6FF] text-[#2563EB] rounded-lg border border-[#DBEAFE] shrink-0">
              <Building2 size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </Card>

          {/* 2. Paid Plans & Est. SaaS MRR */}
          <Card
            onClick={() => setSuperAdminSection("plans")}
            className="border border-[#E2E8F0] shadow-2xs bg-white rounded-xl p-3 sm:p-4 flex items-start justify-between gap-2 min-w-0 hover:border-blue-200 transition-colors cursor-pointer"
          >
            <div className="space-y-0.5 sm:space-y-1 min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-[#64748B] uppercase tracking-wider truncate">SaaS Subscriptions</p>
              <h3 className="text-base sm:text-xl font-black text-[#0F172A] tracking-tight font-mono leading-tight">
                {paidWorkspacesCount} Paid{" "}
                <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] block sm:inline">· {freeWorkspacesCount} Free</span>
              </h3>
              <p className="text-[10px] sm:text-[11px] text-[#2563EB] font-semibold font-mono truncate">
                Est. ₹{estimatedMonthlyMrr.toLocaleString()}/mo MRR
              </p>
            </div>
            <div className="p-1.5 sm:p-2 bg-[#F0FDF4] text-[#15803D] rounded-lg border border-[#BBF7D0] shrink-0">
              <Sparkles size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </Card>

          {/* 3. Provisioned Seats & Upcoming Renewals */}
          <Card
            onClick={() => (expiringWithin7DaysCount > 0 ? setSuperAdminSection("alerts") : undefined)}
            className={cn(
              "border border-[#E2E8F0] shadow-2xs bg-white rounded-xl p-3 sm:p-4 flex items-start justify-between gap-2 min-w-0",
              expiringWithin7DaysCount > 0 && "cursor-pointer hover:border-amber-300"
            )}
          >
            <div className="space-y-0.5 sm:space-y-1 min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-[#64748B] uppercase tracking-wider truncate">Seats &amp; Renewals</p>
              <h3 className="text-base sm:text-xl font-black text-[#0F172A] tracking-tight font-mono">
                {totalUsers} <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] font-sans">users</span>
              </h3>
              <p
                className={cn(
                  "text-[10px] sm:text-[11px] font-semibold truncate",
                  expiringWithin7DaysCount > 0 || pendingRenewalCount > 0
                    ? "text-[#B45309]"
                    : "text-[#64748B]"
                )}
              >
                {expiringWithin7DaysCount > 0
                  ? `${expiringWithin7DaysCount} expiring in 7d`
                  : pendingRenewalCount > 0
                    ? `${pendingRenewalCount} renewal pending`
                    : "All healthy"}
              </p>
            </div>
            <div className="p-1.5 sm:p-2 bg-[#EFF6FF] text-[#1E3A8A] rounded-lg border border-[#DBEAFE] shrink-0">
              <Users size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </Card>

          {/* 4. Support Queue */}
          <Card
            onClick={() => setShowAllTicketsModal(true)}
            className={cn(
              "border shadow-2xs rounded-xl p-3 sm:p-4 flex items-start justify-between gap-2 min-w-0 transition-colors cursor-pointer",
              openIssues > 0
                ? "border-[#FDE68A] bg-[#FFFBEB]"
                : "border-[#E2E8F0] bg-white hover:border-slate-300"
            )}
          >
            <div className="space-y-0.5 sm:space-y-1 min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-[#64748B] uppercase tracking-wider truncate">Support Queue</p>
              <h3
                className={cn(
                  "text-base sm:text-xl font-black tracking-tight font-mono flex items-baseline gap-1",
                  openIssues > 0 ? "text-[#B45309]" : "text-[#0F172A]"
                )}
              >
                <span>{openIssues} Open</span>
                <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] font-sans">/ {totalIssues}</span>
              </h3>
              <p className="text-[10px] sm:text-[11px] text-[#2563EB] font-semibold inline-flex items-center gap-0.5">
                <span>Open inbox</span>
                <ChevronRight size={12} />
              </p>
            </div>
            <div
              className={cn(
                "p-1.5 sm:p-2 rounded-lg border shrink-0",
                openIssues > 0
                  ? "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]"
                  : "bg-slate-50 text-[#64748B] border-[#E2E8F0]"
              )}
            >
              <LifeBuoy size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </Card>
        </div>
      )}

      {/* Super Admin Section Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] pb-2.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          type="button"
          onClick={() => setSuperAdminSection("tenants")}
          className={cn(
            "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
            superAdminSection === "tenants"
              ? "bg-[#2563EB] text-white shadow-2xs"
              : "bg-white text-[#64748B] border border-[#E2E8F0] hover:text-[#0F172A]"
          )}
        >
          Workspaces ({businesses.length})
        </button>
        <button
          type="button"
          onClick={() => setSuperAdminSection("activity")}
          className={cn(
            "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5",
            superAdminSection === "activity"
              ? "bg-[#2563EB] text-white shadow-2xs"
              : "bg-white text-[#64748B] border border-[#E2E8F0] hover:text-[#0F172A]"
          )}
        >
          <Activity size={13} />
          <span>Activity Monitor</span>
          {(activitySummary?.needsFollowupCount ?? 0) > 0 && (
            <span
              className={cn(
                "px-1.5 py-0.2 rounded-full text-[10px] font-black",
                superAdminSection === "activity"
                  ? "bg-white text-[#2563EB]"
                  : "bg-rose-100 text-rose-700"
              )}
            >
              {activitySummary?.needsFollowupCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSuperAdminSection("plans")}
          className={cn(
            "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5",
            superAdminSection === "plans"
              ? "bg-[#2563EB] text-white shadow-2xs"
              : "bg-white text-[#64748B] border border-[#E2E8F0] hover:text-[#0F172A]"
          )}
        >
          <span>Plans &amp; Subscriptions</span>
          {pendingRenewalCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-400 text-amber-950">
              {pendingRenewalCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSuperAdminSection("alerts")}
          className={cn(
            "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5",
            superAdminSection === "alerts"
              ? "bg-[#2563EB] text-white shadow-2xs"
              : "bg-white text-[#64748B] border border-[#E2E8F0] hover:text-[#0F172A]"
          )}
        >
          <AlertTriangle size={13} />
          <span>Subscription Alerts</span>
        </button>
        <button
          type="button"
          onClick={() => setSuperAdminSection("email")}
          className={cn(
            "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5",
            superAdminSection === "email"
              ? "bg-[#2563EB] text-white shadow-2xs"
              : "bg-white text-[#64748B] border border-[#E2E8F0] hover:text-[#0F172A]"
          )}
        >
          <Send size={13} />
          <span>Email Centre</span>
        </button>
      </div>

      {superAdminSection === "activity" && (
        <ActivityMonitorPanel
          clients={activityClients}
          summary={activitySummary}
          telemetryMigrationReady={telemetryMigrationReady}
          isRefreshing={isRefreshing}
          onRefresh={() => loadBusinessesData(true)}
          onSelectClient={(c) => setSelectedActivityBizId(c.businessId)}
        />
      )}
      {superAdminSection === "alerts" && <SubscriptionAlertsPanel />}
      {superAdminSection === "email" && <EmailCentrePanel />}

      {superAdminSection === "plans" && (
        <div className="space-y-8">
          <PlanConfigurationPanel
            plans={subscriptionPlans}
            onRefresh={() => loadBusinessesData(true)}
          />
          <RenewalRequestsPanel
            requests={subscriptionRequests}
            onRefresh={() => loadBusinessesData(true)}
          />
        </div>
      )}

      {/* Main Client Table & Cards Section */}
      {superAdminSection === "tenants" && (
        <Card className="border border-[#E2E8F0] shadow-2xs bg-white rounded-xl overflow-hidden">
          <TopRefreshShimmerBar active={isRefreshing && !isInitialDataLoading} />

          {/* Compact Single-Block Toolbar */}
          <div className="p-4 sm:px-5 sm:py-4 border-b border-[#E2E8F0] space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-[#0F172A]">
                  Client Workspaces
                </h2>
                {!isInitialDataLoading && (
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#EFF6FF] text-[#1E3A8A] border border-[#DBEAFE]">
                    {statusFilter === "deleted"
                      ? `${filteredDeletedBusinesses.length} archived`
                      : `${filteredBusinesses.length} ${filteredBusinesses.length === 1 ? "store" : "stores"}`}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                {/* Quick Search (/ or Ctrl+K) */}
                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    placeholder="Search store, slug, ID… (/)"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-9 sm:h-8.5 pl-8.5 pr-7 text-xs bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-all text-[#0F172A] placeholder:text-[#94A3B8]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#0F172A] text-xs font-bold cursor-pointer"
                      aria-label="Clear search"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {/* Sort Dropdown */}
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    aria-label="Sort workspaces"
                    className="h-9 sm:h-8.5 flex-1 sm:flex-none bg-white border border-[#E2E8F0] rounded-lg px-2.5 text-xs font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] cursor-pointer"
                  >
                    <option value="newest">Newest First</option>
                    <option value="risk">Churn Risk / Follow-up</option>
                    <option value="time7d">Most Time Spent (7d)</option>
                    <option value="plan">Plan Tier</option>
                    <option value="issues">Open Tickets</option>
                    <option value="users">Seats Used</option>
                    <option value="name">Name (A–Z)</option>
                  </select>

                  {/* View Switcher Toggle (desktop only; mobile always uses Cards) */}
                  <div className="hidden md:inline-flex rounded-lg bg-slate-100 p-0.5 border border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    className={cn(
                      "px-2 py-1 rounded-md transition-all text-xs font-bold flex items-center gap-1 cursor-pointer",
                      viewMode === "table" ? "bg-white text-[#0F172A] shadow-2xs" : "text-[#64748B] hover:text-[#0F172A]"
                    )}
                    title="Table View"
                  >
                    <List size={14} />
                    <span className="hidden sm:inline">Table</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("cards")}
                    className={cn(
                      "px-2 py-1 rounded-md transition-all text-xs font-bold flex items-center gap-1 cursor-pointer",
                      viewMode === "cards" ? "bg-white text-[#0F172A] shadow-2xs" : "text-[#64748B] hover:text-[#0F172A]"
                    )}
                    title="Cards View"
                  >
                    <LayoutGrid size={14} />
                    <span className="hidden sm:inline">Cards</span>
                  </button>
                </div>
                </div>
              </div>
            </div>

            {/* Compact Segmented Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-lg bg-slate-100 p-0.5 border border-[#E2E8F0] text-[11px]">
                {["all", "free", "basic", "pro", "business"].map((plan) => (
                  <button
                    key={plan}
                    type="button"
                    onClick={() => setPlanFilter(plan)}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-semibold capitalize whitespace-nowrap shrink-0 transition-all cursor-pointer",
                      planFilter === plan
                        ? "bg-white text-[#0F172A] shadow-2xs"
                        : "text-[#64748B] hover:text-[#0F172A]"
                    )}
                  >
                    {plan === "all" ? "All Plans" : plan}
                  </button>
                ))}
              </div>

              <div className="inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-lg bg-slate-100 p-0.5 border border-[#E2E8F0] text-[11px]">
                {[
                  { key: "all", label: "All Status" },
                  { key: "active", label: "Active" },
                  { key: "suspended", label: "Suspended" },
                  {
                    key: "deleted",
                    label: deletedBusinesses.length > 0 ? `Archived (${deletedBusinesses.length})` : "Archived",
                  },
                ].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setStatusFilter(st.key)}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer",
                      statusFilter === st.key
                        ? "bg-white text-[#0F172A] shadow-2xs"
                        : "text-[#64748B] hover:text-[#0F172A]"
                    )}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-lg bg-slate-100 p-0.5 border border-[#E2E8F0] text-[11px]">
                {[
                  { key: "all", label: "All Usage" },
                  {
                    key: "needs_followup",
                    label:
                      (activitySummary?.needsFollowupCount ?? 0) > 0
                        ? `Needs Follow-up (${activitySummary?.needsFollowupCount})`
                        : "Needs Follow-up",
                  },
                  { key: "never_used", label: "Never Used" },
                  { key: "browsing_only", label: "Exploring Only" },
                  { key: "healthy", label: "Actively Using" },
                ].map((uf) => (
                  <button
                    key={uf.key}
                    type="button"
                    onClick={() => setUsageFilter(uf.key)}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer",
                      usageFilter === uf.key
                        ? "bg-white text-[#0F172A] shadow-2xs"
                        : "text-[#64748B] hover:text-[#0F172A]"
                    )}
                  >
                    {uf.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* SHIMMER LOADING SKELETON FOR STORE LIST */}
          {isInitialDataLoading ? (
            viewMode === "table" ? (
              <StoreTableShimmer rows={5} />
            ) : (
              <StoreCardsShimmer count={6} />
            )
          ) : statusFilter === "deleted" ? (
            <div className="p-5">
              {filteredDeletedBusinesses.length === 0 ? (
                <div className="py-10 text-center text-[#64748B] text-xs font-medium">
                  No archived stores match your filter.
                </div>
              ) : (
                <div className="w-full">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F8FAFC] text-[#475569] text-[10.5px] xl:text-[11px] uppercase tracking-wider font-bold border-b border-[#E2E8F0]">
                        <th className="py-3 px-2.5 xl:px-4">Workspace &amp; ID</th>
                        <th className="hidden md:table-cell py-3 px-2.5 xl:px-4">Former Subdomain</th>
                        <th className="hidden sm:table-cell py-3 px-2.5 xl:px-4">Admin Contact</th>
                        <th className="py-3 px-2.5 xl:px-4">Plan</th>
                        <th className="py-3 px-2.5 xl:px-4">Offboarded At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] text-xs">
                      {filteredDeletedBusinesses.map((d) => {
                        const archiveKey = `del_${d.id}`;
                        return (
                          <tr key={d.id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-2.5 xl:px-4 font-bold text-[#0F172A]">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span>{d.name}</span>
                                {d.store_id && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                    {d.store_id}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="hidden md:table-cell py-3 px-2.5 xl:px-4 font-mono text-slate-600 break-all whitespace-normal">
                              {d.slug ? `${d.slug}.countercub.com` : "—"}
                            </td>
                            <td className="hidden sm:table-cell py-3 px-2.5 xl:px-4 font-mono text-slate-700">
                              <div className="inline-flex items-center gap-1.5 flex-wrap">
                                <span className="break-all">{formatAdminEmail(archiveKey, d.admin_email)}</span>
                                {piiMasked && d.admin_email.includes("@") && (
                                  <button
                                    type="button"
                                    onClick={() => toggleRevealEmail(archiveKey)}
                                    className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                                    title={revealedEmails[archiveKey] ? "Hide email" : "Reveal email"}
                                  >
                                    {revealedEmails[archiveKey] ? <EyeOff size={12} /> : <Eye size={12} />}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-2.5 xl:px-4 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-slate-100 text-slate-700">
                                {d.plan_type}
                              </span>
                            </td>
                            <td className="py-3 px-2.5 xl:px-4 text-slate-500 whitespace-nowrap">
                              {d.deleted_at ? new Date(d.deleted_at).toLocaleDateString() : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : filteredBusinesses.length === 0 ? (
            <div className="py-14 px-4 text-center space-y-2">
              <p className="text-sm font-bold text-[#0F172A]">No matching workspaces</p>
              <p className="text-xs text-[#64748B]">
                Adjust your search or filter criteria, or onboard a new client store.
              </p>
            </div>
          ) : (
            <>
              {viewMode === "table" && (
                <div className="hidden lg:block w-full">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#475569] text-[10.5px] xl:text-[11px] uppercase tracking-wider font-bold border-b border-[#E2E8F0]">
                    <th className="py-3 px-3 xl:px-5">Workspace</th>
                    <th className="py-3 px-2.5 xl:px-4">Plan &amp; Seats</th>
                    <th className="py-3 px-2.5 xl:px-4">Store Admin</th>
                    <th className="py-3 px-2.5 xl:px-4">Modules &amp; Tickets</th>
                    <th className="py-3 px-2.5 xl:px-4">Usage &amp; Activity</th>
                    <th className="py-3 px-2.5 xl:px-4 text-center">Status</th>
                    <th className="py-3 px-3 xl:px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-xs bg-white">
                  {filteredBusinesses.map((biz) => {
                    const isProtectedRoot = biz.id === "a0000000-0000-0000-0000-000000000001";
                    const openCount = biz.open_issues_count || 0;
                    const totalCount = biz.total_issues_count || 0;
                    const emailKey = `biz_${biz.id}`;
                    const isEmailRevealed = !piiMasked || Boolean(revealedEmails[emailKey]);
                    const expiryLabel = biz.subscription?.expiry_date
                      ? new Date(biz.subscription.expiry_date).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "2-digit",
                        })
                      : null;

                    return (
                      <tr key={biz.id} className="hover:bg-[#F8FAFC] transition-colors">
                        {/* 1. Workspace */}
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <div
                              className={cn(
                                "w-9 h-9 rounded-lg flex items-center justify-center font-black text-xs text-white shrink-0",
                                biz.is_active ? "bg-[#2563EB]" : "bg-slate-400"
                              )}
                            >
                              {biz.name[0]?.toUpperCase() || "S"}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-[13px] text-[#0F172A] flex items-center gap-1.5 flex-wrap">
                                <span className="truncate">{biz.name}</span>
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                  {getBusinessStoreId(biz).storeId}
                                </span>
                                {isProtectedRoot && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
                                    Root
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 text-[11px] text-[#64748B] mt-0.5 font-mono">
                                <span>{biz.slug}.countercub.com</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyToClipboard(`${biz.slug}.countercub.com`, `sub_${biz.id}`, "Subdomain")
                                  }
                                  className="hover:text-[#0F172A] p-0.5 cursor-pointer"
                                  title="Copy Subdomain"
                                >
                                  {copiedKey === `sub_${biz.id}` ? (
                                    <Check size={11} className="text-[#16A34A]" />
                                  ) : (
                                    <Copy size={11} />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Plan & Seats */}
                        <td className="py-3.5 px-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  "inline-block px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider border",
                                  biz.plan_type === "free"
                                    ? "bg-slate-100 text-[#64748B] border-[#E2E8F0]"
                                    : "bg-[#EFF6FF] text-[#1E40AF] border-[#DBEAFE]"
                                )}
                              >
                                {biz.plan_type}
                              </span>
                              {expiryLabel && (
                                <span className="text-[10px] text-[#64748B] font-mono">
                                  exp {expiryLabel}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#64748B] font-medium">
                              {biz.user_count} / {biz.max_users} seats
                            </div>
                          </div>
                        </td>

                        {/* 3. Store Admin (Masked by Default) */}
                        <td className="py-3.5 px-4">
                          <div className="font-mono text-xs text-[#0F172A] max-w-[210px] flex items-center gap-1.5">
                            <span className="truncate">{formatAdminEmail(emailKey, biz.admin_email)}</span>
                            {piiMasked && (
                              <button
                                type="button"
                                onClick={() => toggleRevealEmail(emailKey)}
                                className="text-[#94A3B8] hover:text-[#0F172A] shrink-0 cursor-pointer"
                                title={isEmailRevealed ? "Mask email" : "Reveal email"}
                                aria-label={isEmailRevealed ? "Mask email" : "Reveal email"}
                              >
                                {isEmailRevealed ? <EyeOff size={12} /> : <Eye size={12} />}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => copyToClipboard(biz.admin_email, `email_${biz.id}`, "Admin Email")}
                              className="text-[#94A3B8] hover:text-[#0F172A] shrink-0 cursor-pointer"
                              title="Copy Admin Email"
                            >
                              {copiedKey === `email_${biz.id}` ? (
                                <Check size={12} className="text-[#16A34A]" />
                              ) : (
                                <Copy size={12} />
                              )}
                            </button>
                          </div>
                        </td>

                        {/* 4. Modules & Tickets */}
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {biz.enabled_modules?.billing !== false && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                POS
                              </span>
                            )}
                            {Boolean(biz.enabled_modules?.baker_mode) && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                B2B
                              </span>
                            )}
                            {Boolean(biz.enabled_modules?.b2c_mode) && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                {formatB2CModuleBadge(biz.b2c_vendor_preset)}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBizForIssues(biz);
                                setTicketStatusFilter("all");
                              }}
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer",
                                openCount > 0
                                  ? "bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7] border-[#FDE68A]"
                                  : "bg-slate-50 text-[#64748B] hover:bg-slate-100 border-[#E2E8F0]"
                              )}
                              title="View store support tickets"
                            >
                              {openCount > 0 ? (
                                <>
                                  <LifeBuoy size={11} className="text-[#B45309]" />
                                  <span>{openCount} Open</span>
                                </>
                              ) : (
                                <span>{totalCount > 0 ? `${totalCount} Resolved` : "0 Tickets"}</span>
                              )}
                            </button>
                          </div>
                        </td>

                        {/* 4b. Usage & Activity Monitor */}
                        <td className="py-3.5 px-4">
                          {(() => {
                            const act = activityByBizId.get(biz.id);
                            if (!act) {
                              return <span className="text-[11px] text-[#94A3B8]">—</span>;
                            }
                            const meta = HEALTH_STATUS_META[act.healthStatus];
                            return (
                              <button
                                type="button"
                                onClick={() => setSelectedActivityBizId(biz.id)}
                                className="text-left group space-y-1 cursor-pointer"
                                title={act.reasonSummary}
                              >
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border",
                                      meta.badgeClass
                                    )}
                                  >
                                    <span className={cn("w-1.5 h-1.5 rounded-full", meta.dotClass)} />
                                    {meta.shortLabel}
                                  </span>
                                  {act.followup.status === "contacted" && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                      Contacted
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10.5px] text-[#64748B] font-mono group-hover:text-[#2563EB] transition-colors">
                                  {formatActiveDuration(act.activeSeconds7d)} (7d) ·{" "}
                                  {formatRelativeActivityTime(act.lastSeenAt)}
                                </div>
                                <div className="text-[10px] text-[#64748B]">
                                  {act.realUsage.actions7d} {act.realUsage.primaryActionLabel} (7d)
                                </div>
                              </button>
                            );
                          })()}
                        </td>

                        {/* 5. Status */}
                        <td className="py-3.5 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => setStatusConfirmBiz(biz)}
                            className={cn(
                              "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold transition-all cursor-pointer border",
                              biz.is_active
                                ? "bg-[#F0FDF4] text-[#15803D] hover:bg-[#DCFCE7] border-[#BBF7D0]"
                                : "bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6] border-[#FECDD3]"
                            )}
                            title="Toggle workspace status"
                          >
                            <span
                              className={cn(
                                "w-1.5 h-1.5 rounded-full",
                                biz.is_active ? "bg-[#16A34A]" : "bg-[#E11D48]"
                              )}
                            />
                            <span>{biz.is_active ? "Active" : "Suspended"}</span>
                          </button>
                        </td>

                        {/* 6. Concise Actions */}
                        <td className="py-3.5 px-5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSwitchWorkspace(biz.slug, biz.name, biz.id)}
                              className="h-8 px-2.5 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1E40AF] border border-[#BFDBFE] transition-colors font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              title={`Start audited support session for ${biz.name}`}
                            >
                              <ArrowRightLeft size={13} />
                              <span>Support Access</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setManagingSubBiz(biz)}
                              className="w-8 h-8 rounded-lg text-[#475569] hover:bg-slate-100 hover:text-[#2563EB] border border-[#E2E8F0] transition-colors inline-flex items-center justify-center cursor-pointer"
                              title="Manage Subscription & Expiry"
                              aria-label="Manage Subscription"
                            >
                              <Wallet size={14} />
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditModal(biz)}
                              className="w-8 h-8 rounded-lg text-[#475569] hover:bg-slate-100 hover:text-[#0F172A] border border-[#E2E8F0] transition-colors inline-flex items-center justify-center cursor-pointer"
                              title="Configure Workspace & Modules"
                              aria-label="Configure Workspace"
                            >
                              <Edit3 size={14} />
                            </button>

                            {!isProtectedRoot && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeletingBiz(biz);
                                  setConfirmDeleteInput("");
                                  setDeleteTotpCode("");
                                }}
                                className="w-8 h-8 rounded-lg text-[#94A3B8] hover:text-[#DC2626] hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors inline-flex items-center justify-center cursor-pointer"
                                title="Delete / Offboard Store (Requires 2FA)"
                                aria-label="Delete Store"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
                </div>
              )}

              {/* CARDS GRID VIEW (Always shown on mobile < md; optional on desktop) */}
              <div
                className={cn(
                  "p-3.5 sm:p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4",
                  viewMode === "table" && "lg:hidden"
                )}
              >
              {filteredBusinesses.map((biz) => {
                const isProtectedRoot = biz.id === "a0000000-0000-0000-0000-000000000001";
                const openCount = biz.open_issues_count || 0;
                const emailKey = `card_${biz.id}`;
                const isEmailRevealed = !piiMasked || Boolean(revealedEmails[emailKey]);

                return (
                  <div
                    key={biz.id}
                    className="rounded-xl border border-[#E2E8F0] p-4 bg-white hover:border-slate-300 transition-all space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={cn(
                            "w-10 h-10 rounded-lg text-white font-black text-sm flex items-center justify-center shrink-0",
                            biz.is_active ? "bg-[#2563EB]" : "bg-slate-400"
                          )}
                        >
                          {biz.name[0]?.toUpperCase() || "S"}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm text-[#0F172A] flex items-center gap-1.5 flex-wrap">
                            <span className="truncate">{biz.name}</span>
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {getBusinessStoreId(biz).storeId}
                            </span>
                          </h3>
                          <p className="text-[11px] text-[#64748B] font-mono truncate">
                            {biz.slug}.countercub.com
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setStatusConfirmBiz(biz)}
                        className={cn(
                          "px-2 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 cursor-pointer border shrink-0",
                          biz.is_active
                            ? "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]"
                            : "bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]"
                        )}
                      >
                        <span className={cn("w-1.5 h-1.5 rounded-full", biz.is_active ? "bg-[#16A34A]" : "bg-[#E11D48]")} />
                        <span>{biz.is_active ? "Active" : "Suspended"}</span>
                      </button>
                    </div>

                    {/* SaaS Plan & Seat Summary (replaces private store sales/expenses/profit) */}
                    <div className="grid grid-cols-2 gap-2 p-2.5 bg-slate-50 rounded-lg border border-[#E2E8F0] text-xs">
                      <div>
                        <span className="text-[10px] text-[#64748B] block uppercase font-bold">Plan</span>
                        <span className="font-extrabold uppercase text-[#0F172A]">{biz.plan_type}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#64748B] block uppercase font-bold">Seats</span>
                        <span className="font-bold font-mono text-[#0F172A]">
                          {biz.user_count} / {biz.max_users}
                        </span>
                      </div>
                    </div>

                    {/* Usage & Activity Strip (Mobile & Cards View) */}
                    {(() => {
                      const act = activityByBizId.get(biz.id);
                      if (!act) return null;
                      const meta = HEALTH_STATUS_META[act.healthStatus];
                      return (
                        <button
                          type="button"
                          onClick={() => setSelectedActivityBizId(biz.id)}
                          className="w-full text-left p-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:border-blue-300 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border",
                                meta.badgeClass
                              )}
                            >
                              <span className={cn("w-1.5 h-1.5 rounded-full", meta.dotClass)} />
                              {meta.shortLabel}
                            </span>
                            <div className="text-[11px] text-[#64748B] font-mono truncate">
                              {formatActiveDuration(act.activeSeconds7d)} (7d) · {act.realUsage.actions7d}{" "}
                              {act.realUsage.primaryActionLabel} · {formatRelativeActivityTime(act.lastSeenAt)}
                            </div>
                          </div>
                          <ChevronRight size={14} className="text-[#94A3B8] shrink-0" />
                        </button>
                      );
                    })()}

                    {/* Masked Admin Email & Tickets */}
                    <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                      <div className="font-mono truncate flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{formatAdminEmail(emailKey, biz.admin_email)}</span>
                        {piiMasked && (
                          <button
                            type="button"
                            onClick={() => toggleRevealEmail(emailKey)}
                            className="text-[#94A3B8] hover:text-[#0F172A] shrink-0 cursor-pointer"
                          >
                            {isEmailRevealed ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBizForIssues(biz);
                          setTicketStatusFilter("all");
                        }}
                        className={cn(
                          "flex items-center gap-1 font-bold px-2 py-0.5 rounded-full border text-[10px] shrink-0 cursor-pointer",
                          openCount > 0
                            ? "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]"
                            : "bg-slate-100 text-[#64748B] border-[#E2E8F0]"
                        )}
                      >
                        <span>{openCount} Open</span>
                      </button>
                    </div>

                    {/* Action Bar */}
                    <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center gap-1.5">
                      <Button
                        onClick={() => handleSwitchWorkspace(biz.slug, biz.name, biz.id)}
                        className="h-8 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs rounded-lg flex-1 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ArrowRightLeft size={13} />
                        <span>Support Access</span>
                      </Button>

                      <button
                        type="button"
                        onClick={() => setManagingSubBiz(biz)}
                        className="w-8 h-8 rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#2563EB] hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
                        title="Manage Subscription"
                      >
                        <Wallet size={14} />
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(biz)}
                        className="w-8 h-8 rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
                        title="Configure Workspace"
                      >
                        <Edit3 size={14} />
                      </button>

                      {!isProtectedRoot && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeletingBiz(biz);
                            setConfirmDeleteInput("");
                            setDeleteTotpCode("");
                          }}
                          className="w-8 h-8 rounded-lg text-[#94A3B8] hover:text-[#DC2626] hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer"
                          title="Delete Store"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              </div>
            </>
          )}
        </Card>
      )}

      {managingSubBiz && (
        <SubscriptionManagementModal
          business={managingSubBiz}
          plans={subscriptionPlans}
          onClose={() => setManagingSubBiz(null)}
          onUpdated={() => loadBusinessesData(true)}
        />
      )}

      {selectedActivityClient && (
        <ClientActivityDrawer
          client={selectedActivityClient}
          piiMasked={piiMasked}
          onClose={() => setSelectedActivityBizId(null)}
          onRefresh={() => loadBusinessesData(true)}
        />
      )}

      {/* ========================================================================= */}
      {/* DRAWER / MODAL: CLIENT SUPPORT TICKETS & BUG REPORTS                      */}
      {/* ========================================================================= */}
      {/* DRAWER / MODAL: CLIENT SUPPORT TICKETS & BUG REPORTS                      */}
      {/* ========================================================================= */}
      {(selectedBizForIssues || showAllTicketsModal) && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 sm:p-8 shadow-2xl border border-[#E2E8F0] space-y-6 animate-in zoom-in-95 duration-200 my-8 max-h-[90vh] flex flex-col">

            {/* Header */}
            <div className="flex items-start justify-between border-b border-[#E2E8F0] pb-4 shrink-0">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-[#EFF6FF] text-[#2563EB]">
                    <LifeBuoy size={20} />
                  </div>
                  <h2 className="text-xl font-extrabold text-[#0F172A]">
                    {selectedBizForIssues ? `${selectedBizForIssues.name} — Reported Issues` : "All Client Support Tickets"}
                  </h2>
                </div>
                <p className="text-xs text-[#64748B]">
                  Review client bug reports, inspect uploaded screenshots, and update ticket resolution status.
                </p>
              </div>

              <button
                onClick={() => {
                  setSelectedBizForIssues(null);
                  setShowAllTicketsModal(false);
                }}
                className="text-[#64748B] hover:text-[#0F172A] text-lg font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Status Filter Tabs */}
            <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3 text-xs font-bold shrink-0">
              {["all", "open", "in_progress", "resolved", "closed"].map((st) => (
                <button
                  key={st}
                  onClick={() => setTicketStatusFilter(st)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl capitalize transition-all cursor-pointer",
                    ticketStatusFilter === st
                      ? "bg-[#2563EB] text-white shadow-xs"
                      : "bg-slate-100 text-[#64748B] hover:bg-slate-200 hover:text-[#0F172A]"
                  )}
                >
                  {st.replace("_", " ")}
                </button>
              ))}
            </div>

            {/* Tickets List Scroll Area */}
            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
              {displayedTickets.length === 0 ? (
                <div className="text-center py-12 space-y-2 text-[#64748B]">
                  <LifeBuoy size={36} className="mx-auto text-[#94A3B8]" />
                  <p className="font-bold text-sm text-[#0F172A]">No issues found</p>
                  <p className="text-xs">No client tickets match the current status filter.</p>
                </div>
              ) : (
                displayedTickets.map((ticket) => {
                  const isUpdating = updatingTicketId === ticket.id;

                  return (
                    <div
                      key={ticket.id}
                      className="p-5 rounded-2xl border border-[#E2E8F0] bg-white hover:border-[#CBD5E1] shadow-2xs space-y-3.5 transition-all"
                    >
                      {/* Top Bar: Ticket #, Store, Priority, Status */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#1E3A8A] px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#DBEAFE]">
                              #{ticket.ticket_number}
                            </span>
                            <h4 className="text-sm font-extrabold text-[#0F172A]">{ticket.title}</h4>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                            {ticket.businesses?.name && (
                              <span className="font-bold text-[#0F172A] flex items-center gap-1">
                                <Store size={12} className="text-[#94A3B8]" />
                                {ticket.businesses.name}
                              </span>
                            )}
                            <span>•</span>
                            <span>Reported by <span className="font-mono text-[#0F172A]">{ticket.creator_email}</span></span>
                            <span>•</span>
                            <span>{new Date(ticket.created_at).toLocaleString()}</span>
                          </div>
                        </div>

                        {/* Priority & Status Controls */}
                        <div className="flex items-center gap-2">
                          <span className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider",
                            ticket.priority === "urgent" ? "bg-rose-100 text-rose-800" :
                              ticket.priority === "high" ? "bg-amber-100 text-amber-800" :
                                ticket.priority === "medium" ? "bg-blue-100 text-blue-800" :
                                  "bg-slate-100 text-[#64748B]"
                          )}>
                            {ticket.priority}
                          </span>

                          <select
                            value={ticket.status}
                            disabled={isUpdating}
                            onChange={(e) => handleUpdateTicketStatus(ticket.id, e.target.value)}
                            className={cn(
                              "text-xs font-bold px-2.5 py-1 rounded-xl border focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] cursor-pointer",
                              ticket.status === "open" ? "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]" :
                                ticket.status === "in_progress" ? "bg-[#EFF6FF] text-[#1E3A8A] border-[#DBEAFE]" :
                                  ticket.status === "resolved" ? "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]" :
                                    "bg-slate-100 text-[#64748B] border-[#E2E8F0]"
                            )}
                          >
                            <option value="open">🟡 Open</option>
                            <option value="in_progress">🔵 In Progress</option>
                            <option value="resolved">🟢 Resolved</option>
                            <option value="closed">⚪ Closed</option>
                          </select>
                        </div>
                      </div>

                      {/* Description */}
                      <p className="text-xs text-[#0F172A] leading-relaxed bg-slate-50 p-3 rounded-xl border border-[#E2E8F0]">
                        {ticket.description}
                      </p>

                      {/* Attachment Screenshot Preview */}
                      {ticket.attachment_url && (
                        <div className="space-y-1">
                          <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider block">
                            Attached Screenshot
                          </span>
                          <div className="inline-block relative rounded-xl border border-[#E2E8F0] overflow-hidden cursor-pointer hover:opacity-90 transition-opacity">
                            <img
                              src={ticket.attachment_url}
                              alt="Bug Screenshot"
                              onClick={() => setViewingScreenshotUrl(ticket.attachment_url!)}
                              className="w-32 h-20 object-cover"
                            />
                            <div
                              onClick={() => setViewingScreenshotUrl(ticket.attachment_url!)}
                              className="absolute inset-0 bg-black/30 flex items-center justify-center text-white text-xs font-bold gap-1 opacity-0 hover:opacity-100 transition-opacity"
                            >
                              <Eye size={14} />
                              <span>Zoom</span>
                            </div>
                          </div>
                        </div>
                      )}

                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B] shrink-0">
              <span>Showing {displayedTickets.length} issues</span>
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedBizForIssues(null);
                  setShowAllTicketsModal(false);
                }}
                className="rounded-xl border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                Close Inbox
              </Button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SCREENSHOT FULL ZOOM MODAL                                               */}
      {/* ========================================================================= */}
      {viewingScreenshotUrl && (
        <div
          onClick={() => setViewingScreenshotUrl(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 cursor-zoom-out animate-in fade-in duration-200"
        >
          <div className="relative max-w-4xl max-h-[85vh] p-2 bg-white rounded-2xl shadow-2xl overflow-hidden border border-[#E2E8F0]">
            <img
              src={viewingScreenshotUrl}
              alt="Full screenshot"
              className="max-h-[80vh] w-auto rounded-xl object-contain"
            />
            <button
              onClick={() => setViewingScreenshotUrl(null)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-black/60 hover:bg-black text-white flex items-center justify-center text-sm font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: ONBOARD NEW CLIENT BUSINESS                                      */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-[#E2E8F0] overflow-hidden animate-in zoom-in-95 duration-200">

            <div className="flex items-start justify-between border-b border-[#E2E8F0] px-5 sm:px-8 pt-5 pb-4 shrink-0 bg-white">
              <div className="space-y-1 pr-4">
                <h2 className="text-lg sm:text-xl font-extrabold text-[#0F172A] flex items-center gap-2">
                  <Sparkles size={20} className="text-[#2563EB] shrink-0" />
                  <span>Onboard New Client Business</span>
                </h2>
                <p className="text-xs text-[#64748B]">
                  Instantly provision an isolated tenant workspace with customized modules and dedicated admin login.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-[#64748B] hover:text-[#0F172A] text-lg font-bold p-1 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateBusiness} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-[#0F172A]">Business Name *</label>
                    <Input
                      placeholder="e.g. Royal Chai House"
                      value={formData.name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      required
                      className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-[#0F172A]">Subdomain Slug *</label>
                    <div className="flex items-center">
                      <Input
                        placeholder="royal-chai"
                        value={formData.slug}
                        onChange={(e) => setFormData((prev) => ({ ...prev, slug: e.target.value }))}
                        required
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] rounded-r-none font-mono text-xs"
                      />
                      <span className="h-10 px-3 bg-slate-50 border border-l-0 border-[#E2E8F0] text-[#64748B] text-xs font-mono font-medium rounded-r-xl flex items-center">
                        .countercub.com
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-[#0F172A]">Store Prefix (Employee ID Prefix)</label>
                    <div className="flex items-center gap-2">
                      <Input
                        placeholder="e.g. SC or RB"
                        value={formData.storePrefix}
                        maxLength={5}
                        onChange={(e) => {
                          const nextPrefix = normalizeStorePrefix(e.target.value);
                          const digits = formData.storeId.replace(/^[A-Z0-9]+?(?=\d+$)/, "") || String(Math.floor(10000 + Math.random() * 90000));
                          setFormData((prev) => ({
                            ...prev,
                            storePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                            storeId: `${nextPrefix}${digits.replace(/\D/g, "") || "10001"}`,
                          }));
                        }}
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] font-mono text-xs uppercase font-bold"
                      />
                      <span className="text-[11px] text-[#64748B] whitespace-nowrap font-mono bg-slate-50 px-2.5 py-2 rounded-lg border border-[#E2E8F0]">
                        e.g. {(formData.storePrefix || "ck").toLowerCase()}10121997
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#0F172A]">Store Reference ID</label>
                      <button
                        type="button"
                        onClick={() => {
                          const { prefix, storeId } = generateStoreReferenceId(
                            formData.name || "Store",
                            formData.storePrefix || undefined
                          );
                          setFormData((prev) => ({
                            ...prev,
                            storePrefix: prefix,
                            storeId,
                          }));
                        }}
                        className="text-[11px] font-bold text-[#2563EB] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw size={11} /> Regenerate ID
                      </button>
                    </div>
                    <Input
                      placeholder="e.g. BFT32523 or CK2342"
                      value={formData.storeId}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          storeId: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                        }))
                      }
                      className="h-10 bg-slate-50 border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] font-mono text-xs font-extrabold tracking-wider"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#0F172A]">Store Admin Mail ID *</label>
                  <Input
                    type="email"
                    placeholder="owner@royalchai.com"
                    value={formData.adminEmail}
                    onChange={(e) => setFormData((prev) => ({ ...prev, adminEmail: e.target.value }))}
                    required
                    className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] text-xs"
                  />
                  <p className="text-[11px] text-[#64748B]">
                    Welcome &amp; password setup email will be sent to this address. Admin can sign in using Store Reference ID ({formData.storeId || "e.g. KBS74713"}) or this Mail ID.
                  </p>
                </div>

                <div className="space-y-3 pt-1 p-3.5 rounded-2xl border border-[#E2E8F0] bg-slate-50/60">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-[#0F172A] uppercase tracking-wider">
                      Subscription &amp; Plan Configuration
                    </span>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#2563EB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.useCustomConfig}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, useCustomConfig: e.target.checked }))
                        }
                        className="rounded text-[#2563EB]"
                      />
                      Custom Plan Configuration
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Subscription Tier</label>
                      <select
                        value={formData.planType}
                        onChange={(e) => {
                          const nextKey = e.target.value;
                          const matched = subscriptionPlans.find((p) => p.plan_key === nextKey);
                          const startDt = formData.startDate ? new Date(formData.startDate) : new Date();
                          const dur = nextKey === "free" ? 0 : (formData.billingDurationMonths || 1);
                          const nextExp =
                            nextKey === "free"
                              ? ""
                              : addCalendarMonths(startDt, dur).toISOString().slice(0, 10);
                          setFormData((prev) => ({
                            ...prev,
                            planType: nextKey,
                            monthlyPrice: matched ? Number(matched.monthly_price) : prev.monthlyPrice,
                            maxActiveProducts:
                              matched && matched.max_active_products !== null
                                ? String(matched.max_active_products)
                                : "",
                            isUnlimitedProducts: matched ? matched.max_active_products === null : false,
                            maxUsers: matched ? Number(matched.max_employee_seats) : (nextKey === "free" ? 0 : prev.maxUsers),
                            supportLevel: matched?.support_level || "standard",
                            expiryDate: nextExp,
                            modules: {
                              ...prev.modules,
                              payment_analytics: nextKey !== "free",
                            },
                          }));
                        }}
                        className="w-full h-10 px-3 bg-white border border-[#E2E8F0] rounded-xl text-xs font-bold text-[#0F172A] focus:border-[#2563EB] cursor-pointer"
                      >
                        {subscriptionPlans
                          .filter((p) => p.is_active)
                          .map((p) => (
                            <option key={p.id} value={p.plan_key}>
                              {p.plan_name} (₹{p.monthly_price}/mo — {p.max_employee_seats} Seats)
                            </option>
                          ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Max Staff Seats</label>
                      <Input
                        type="number"
                        min={0}
                        max={500}
                        disabled={!formData.useCustomConfig && formData.planType === "free"}
                        value={formData.maxUsers}
                        onChange={(e) => setFormData((prev) => ({ ...prev, maxUsers: Number(e.target.value) }))}
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Currency *</label>
                      <select
                        value={formData.currencySymbol}
                        onChange={(e) => setFormData((prev) => ({ ...prev, currencySymbol: e.target.value }))}
                        className="w-full h-10 px-3 bg-white border border-[#E2E8F0] rounded-xl text-xs font-bold text-[#0F172A] focus:border-[#2563EB] cursor-pointer"
                      >
                        {CURRENCY_OPTIONS.map((c) => (
                          <option key={`${c.code}-${c.country}`} value={c.symbol}>
                            {c.country} — {c.code} ({c.symbol})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Monthly Price (₹)</label>
                      <Input
                        type="number"
                        min={0}
                        disabled={!formData.useCustomConfig}
                        value={formData.monthlyPrice}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, monthlyPrice: Number(e.target.value) }))
                        }
                        className="h-9 bg-white border-[#E2E8F0] text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-[#0F172A]">Max Active Products</label>
                        {formData.useCustomConfig && (
                          <label className="flex items-center gap-1 text-[10px] font-semibold text-[#2563EB] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={formData.isUnlimitedProducts}
                              onChange={(e) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  isUnlimitedProducts: e.target.checked,
                                }))
                              }
                            />
                            Unlim.
                          </label>
                        )}
                      </div>
                      <Input
                        type={formData.isUnlimitedProducts ? "text" : "number"}
                        min={0}
                        disabled={!formData.useCustomConfig || formData.isUnlimitedProducts}
                        value={formData.isUnlimitedProducts ? "Unlimited" : formData.maxActiveProducts}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, maxActiveProducts: e.target.value }))
                        }
                        className="h-9 bg-white border-[#E2E8F0] text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Support Level</label>
                      <select
                        disabled={!formData.useCustomConfig}
                        value={formData.supportLevel}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            supportLevel: e.target.value === "priority" ? "priority" : "standard",
                          }))
                        }
                        className="w-full h-9 px-3 bg-white border border-[#E2E8F0] rounded-xl text-xs font-semibold text-[#0F172A]"
                      >
                        <option value="standard">Standard</option>
                        <option value="priority">Priority</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Billing Duration</label>
                      <select
                        disabled={formData.planType === "free"}
                        value={formData.planType === "free" ? "none" : formData.billingDurationMonths}
                        onChange={(e) => {
                          const months = Number(e.target.value) || 1;
                          const startDt = formData.startDate ? new Date(formData.startDate) : new Date();
                          setFormData((prev) => ({
                            ...prev,
                            billingDurationMonths: months,
                            expiryDate: addCalendarMonths(startDt, months).toISOString().slice(0, 10),
                          }));
                        }}
                        className="w-full h-9 px-2.5 bg-white border border-[#E2E8F0] rounded-xl text-xs font-semibold text-[#0F172A]"
                      >
                        {formData.planType === "free" ? (
                          <option value="none">No Expiry (Free)</option>
                        ) : (
                          <>
                            <option value={1}>1 Month</option>
                            <option value={3}>3 Months</option>
                            <option value={6}>6 Months</option>
                            <option value={12}>12 Months</option>
                          </>
                        )}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Start Date</label>
                      <Input
                        type="date"
                        value={formData.startDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          const startDt = val ? new Date(val) : new Date();
                          setFormData((prev) => ({
                            ...prev,
                            startDate: val,
                            expiryDate:
                              prev.planType === "free"
                                ? ""
                                : addCalendarMonths(startDt, prev.billingDurationMonths || 1)
                                  .toISOString()
                                  .slice(0, 10),
                          }));
                        }}
                        className="h-9 bg-white border-[#E2E8F0] text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Expiry Date</label>
                      <Input
                        type="date"
                        disabled={formData.planType === "free" && !formData.useCustomConfig}
                        value={formData.expiryDate}
                        onChange={(e) => setFormData((prev) => ({ ...prev, expiryDate: e.target.value }))}
                        className="h-9 bg-white border-[#E2E8F0] text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Status</label>
                      <select
                        value={formData.subscriptionStatus}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            subscriptionStatus: e.target.value === "pending" ? "pending" : "active",
                          }))
                        }
                        className="w-full h-9 px-2.5 bg-white border border-[#E2E8F0] rounded-xl text-xs font-semibold text-[#0F172A]"
                      >
                        <option value="active">Active</option>
                        <option value="pending">Pending</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Module Toggles */}
                <div className="space-y-4 pt-2">
                  {/* Exclusive Primary Business Module Selector (Select One) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#0F172A] uppercase tracking-wider block">
                        Business Module
                      </label>
                      <span className="text-[10px] font-semibold text-[#64748B]">
                        Select any one module
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {PRIMARY_BUSINESS_MODULES.map((mod) => {
                        const Icon = mod.icon;
                        const activePrimary = getActivePrimaryModule(formData.modules);
                        const isSelected = activePrimary === mod.id;
                        const isB2B = mod.id === "b2b";
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                modules: buildDefaultModulesForPrimary(mod.id, prev.planType),
                              }))
                            }
                            className={cn(
                              "p-2.5 rounded-xl border text-left transition cursor-pointer",
                              isSelected
                                ? isB2B
                                  ? "border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/15"
                                  : "border-[#2563EB] bg-[#EFF6FF] ring-2 ring-[#2563EB]/20"
                                : "border-[#E2E8F0] bg-white hover:border-[#2563EB]"
                            )}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="text-xs font-extrabold text-[#0F172A] flex items-center gap-1.5">
                                <Icon
                                  size={13}
                                  className={isB2B ? "text-amber-600" : "text-[#2563EB]"}
                                />
                                {mod.label}
                              </div>
                              <span
                                className={cn(
                                  "w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0",
                                  isSelected
                                    ? isB2B
                                      ? "border-amber-600 bg-amber-600"
                                      : "border-[#2563EB] bg-[#2563EB]"
                                    : "border-slate-300 bg-white"
                                )}
                              >
                                {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                              </span>
                            </div>
                            <p className="text-[10px] text-[#64748B] mt-0.5">{mod.desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {Boolean(formData.modules.b2c_mode) && (
                    <B2CPresetSelectorPanel
                      selectedPreset={formData.b2cVendorPreset}
                      onSelectPreset={(preset) =>
                        setFormData((prev) => ({ ...prev, b2cVendorPreset: preset }))
                      }
                    />
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#0F172A] uppercase tracking-wider block">
                        Enabled Feature Modules
                      </label>
                      <span className="text-[10px] font-semibold text-[#64748B]">
                        {formData.planType === "free"
                          ? "Payment Analytics disabled on Free plan"
                          : "All selected by default"}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 border border-[#E2E8F0] rounded-2xl bg-slate-50/50">
                      {CORE_MODULE_DEFINITIONS.filter(
                        (m) => m.key !== "b2b_bridge" || Boolean(formData.modules.baker_mode)
                      ).map((m) => {
                        const Icon = m.icon;
                        const isChecked = formData.modules[m.key] !== false;
                        return (
                          <label
                            key={m.key}
                            className={cn(
                              "flex items-center gap-2.5 p-2.5 rounded-xl border transition-all text-xs cursor-pointer",
                              isChecked
                                ? "bg-white border-[#2563EB]/40 shadow-xs text-[#0F172A]"
                                : "bg-slate-100/50 border-transparent text-[#64748B]"
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                setFormData((prev) => ({
                                  ...prev,
                                  modules: { ...prev.modules, [m.key]: e.target.checked },
                                }));
                              }}
                              className="rounded text-[#2563EB] focus:ring-[#2563EB] w-4 h-4 cursor-pointer"
                            />
                            <Icon size={16} className={isChecked ? "text-[#2563EB]" : "text-[#94A3B8]"} />
                            <span className="font-semibold">{m.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3 px-5 sm:px-8 py-4 border-t border-[#E2E8F0] bg-slate-50/70 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl border-[#E2E8F0] text-[#0F172A] hover:bg-slate-100 cursor-pointer w-full sm:w-auto"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl px-6 shadow-md shadow-blue-500/20 cursor-pointer w-full sm:w-auto"
                >
                  {isSubmitting ? <Loader2 className="animate-spin" /> : "Provision Client Workspace"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: FULL EDIT & CONFIGURE BUSINESS (4 TABS)                          */}
      {/* ========================================================================= */}
      {editingBiz && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl border border-[#E2E8F0] space-y-6 animate-in zoom-in-95 duration-200 my-8">

            {/* Header */}
            <div className="flex items-start justify-between border-b border-[#E2E8F0] pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-extrabold text-[#0F172A]">
                    Configure {editingBiz.name}
                  </h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#EFF6FF] text-[#1E3A8A] border border-[#DBEAFE]">
                    {editingBiz.slug}
                  </span>
                </div>
                <p className="text-xs text-[#64748B]">
                  Update plan tier, toggle individual module features, adjust GPS geofencing, or reset store admin credentials.
                </p>
              </div>
              <button
                onClick={() => setEditingBiz(null)}
                className="text-[#64748B] hover:text-[#0F172A] text-lg font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-1 border-b border-[#E2E8F0] pb-2 overflow-x-auto text-xs font-bold">
              {[
                { id: "profile", label: "General & Plan", icon: Store },
                { id: "modules", label: "Module Gates", icon: Sliders },
                { id: "geofence", label: "GPS Geofencing", icon: MapPin },
                { id: "password", label: "Admin Password", icon: KeyRound },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = editTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setEditTab(tab.id as any)}
                    className={cn(
                      "px-3.5 py-2 rounded-xl transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer",
                      isActive
                        ? "bg-[#2563EB] text-white shadow-xs"
                        : "text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A]"
                    )}
                  >
                    <Icon size={14} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSaveClientSettings} className="space-y-5">

              {/* TAB 1: PROFILE & PLAN */}
              {editTab === "profile" && (
                <div className="space-y-4 animate-in fade-in duration-200">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Business Display Name</label>
                      <Input
                        value={editFormData.name}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, name: e.target.value }))}
                        required
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Subdomain Slug</label>
                      <Input
                        value={editFormData.slug}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, slug: e.target.value }))}
                        required
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Subscription Plan</label>
                      <select
                        value={editFormData.plan_type}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, plan_type: e.target.value }))}
                        className="w-full h-10 px-3 bg-white border border-[#E2E8F0] rounded-xl text-xs font-bold text-[#0F172A] focus:border-[#2563EB] cursor-pointer"
                      >
                        <option value="starter">Starter</option>
                        <option value="pro">Pro</option>
                        <option value="enterprise">Enterprise</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Max Staff Seats</label>
                      <Input
                        type="number"
                        min={1}
                        max={500}
                        value={editFormData.max_users}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, max_users: Number(e.target.value) }))}
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Currency *</label>
                      <select
                        value={editFormData.currency_symbol}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, currency_symbol: e.target.value }))}
                        className="w-full h-10 px-3 bg-white border border-[#E2E8F0] rounded-xl text-xs font-bold text-[#0F172A] focus:border-[#2563EB] cursor-pointer"
                      >
                        {CURRENCY_OPTIONS.map((c) => (
                          <option key={`edit-${c.code}-${c.country}`} value={c.symbol}>
                            {c.country} — {c.code} ({c.symbol})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: MODULE FEATURE GATES */}
              {editTab === "modules" && (
                <div className="space-y-3 animate-in fade-in duration-200">
                  <p className="text-xs text-[#64748B] font-medium">
                    Enabling or disabling a module immediately adds or hides it from the client shop's navigation bar and mobile layout.
                  </p>
                  <div className="space-y-4 max-h-[420px] overflow-y-auto p-1">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <div className="text-[11px] font-bold text-[#0F172A] uppercase tracking-wider">
                          Business Module
                        </div>
                        <span className="text-[10px] font-semibold text-[#64748B]">
                          Select any one module
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {PRIMARY_BUSINESS_MODULES.map((mod) => {
                          const Icon = mod.icon;
                          const activePrimary = getActivePrimaryModule(editFormData.enabled_modules);
                          const isSelected = activePrimary === mod.id;
                          const isB2B = mod.id === "b2b";
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              onClick={() =>
                                setEditFormData((prev) => {
                                  const shouldAutoSeed =
                                    mod.id === "b2c" &&
                                    !Boolean(editingBiz?.enabled_modules?.b2c_mode) &&
                                    prev.b2cVendorPreset !== "custom";
                                  return {
                                    ...prev,
                                    enabled_modules: {
                                      ...prev.enabled_modules,
                                      billing: mod.id === "pos",
                                      baker_mode: mod.id === "b2b",
                                      b2c_mode: mod.id === "b2c",
                                      b2b_bridge: mod.id === "b2b",
                                    },
                                    ...(shouldAutoSeed ? { seedB2cPresetProducts: true } : {}),
                                  };
                                })
                              }
                              className={cn(
                                "p-2.5 rounded-xl border text-left transition cursor-pointer",
                                isSelected
                                  ? isB2B
                                    ? "border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/15"
                                    : "border-[#2563EB] bg-[#EFF6FF] ring-2 ring-[#2563EB]/20"
                                  : "border-[#E2E8F0] bg-white hover:border-[#2563EB]"
                              )}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <div className="text-xs font-extrabold text-[#0F172A] flex items-center gap-1.5">
                                  <Icon
                                    size={13}
                                    className={isB2B ? "text-amber-600" : "text-[#2563EB]"}
                                  />
                                  {mod.label}
                                </div>
                                <span
                                  className={cn(
                                    "w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0",
                                    isSelected
                                      ? isB2B
                                        ? "border-amber-600 bg-amber-600"
                                        : "border-[#2563EB] bg-[#2563EB]"
                                      : "border-slate-300 bg-white"
                                  )}
                                >
                                  {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                                </span>
                              </div>
                              <p className="text-[10px] text-[#64748B] mt-0.5">{mod.desc}</p>
                            </button>
                          );
                        })}
                      </div>

                      {Boolean(editFormData.enabled_modules.b2c_mode) && (
                        <div className="mt-3">
                          <B2CPresetSelectorPanel
                            selectedPreset={editFormData.b2cVendorPreset}
                            onSelectPreset={(preset) => {
                              const currentSavedPreset =
                                editingBiz?.b2c_vendor_preset ||
                                editingBiz?.enabled_modules?._b2c_data?.vendorPreset ||
                                null;
                              setEditFormData((prev) => ({
                                ...prev,
                                b2cVendorPreset: preset,
                                seedB2cPresetProducts:
                                  preset !== "custom" && preset !== currentSavedPreset,
                              }));
                            }}
                            showSeedCheckbox
                            seedProducts={editFormData.seedB2cPresetProducts}
                            onToggleSeedProducts={(checked) =>
                              setEditFormData((prev) => ({
                                ...prev,
                                seedB2cPresetProducts: checked,
                              }))
                            }
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-2">
                        Enabled Feature Modules
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {CORE_MODULE_DEFINITIONS.filter(
                          (m) => m.key !== "b2b_bridge" || Boolean(editFormData.enabled_modules.baker_mode)
                        ).map((m) => {
                          const Icon = m.icon;
                          const isEnabled = editFormData.enabled_modules[m.key] !== false;
                          return (
                            <div
                              key={m.key}
                              onClick={() => {
                                setEditFormData((prev) => ({
                                  ...prev,
                                  enabled_modules: { ...prev.enabled_modules, [m.key]: !isEnabled },
                                }));
                              }}
                              className={cn(
                                "flex items-start gap-3 p-3 rounded-2xl border transition-all cursor-pointer",
                                isEnabled
                                  ? "bg-[#EFF6FF] border-[#2563EB]/40 shadow-xs"
                                  : "bg-slate-50 border-[#E2E8F0] text-[#64748B] opacity-60"
                              )}
                            >
                              <div className={cn(
                                "p-2 rounded-xl shrink-0 mt-0.5",
                                isEnabled ? "bg-[#2563EB] text-white" : "bg-slate-200 text-slate-500"
                              )}>
                                <Icon size={16} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between">
                                  <h4 className="font-extrabold text-xs text-[#0F172A]">{m.label}</h4>
                                  <span className={cn(
                                    "text-[10px] font-bold px-1.5 py-0.5 rounded",
                                    isEnabled ? "bg-[#2563EB]/15 text-[#2563EB]" : "bg-slate-200 text-slate-600"
                                  )}>
                                    {isEnabled ? "ON" : "OFF"}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#64748B] mt-0.5 truncate">{m.desc}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: GPS GEOFENCING */}
              {editTab === "geofence" && (
                <div className="space-y-4 animate-in fade-in duration-200">
                  <div className="p-3.5 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] text-xs flex items-start gap-2.5">
                    <MapPin size={18} className="shrink-0 text-[#B45309] mt-0.5" />
                    <div>
                      <p className="font-bold">GPS Attendance Enforcement</p>
                      <p className="text-[11px] text-[#B45309] mt-0.5">
                        When enabled, employees can only clock in to Timesheets when physically within the specified radius of the store.
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E2E8F0] bg-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editFormData.geofence_enabled}
                      onChange={(e) => setEditFormData((prev) => ({ ...prev, geofence_enabled: e.target.checked }))}
                      className="w-4 h-4 text-[#2563EB] rounded cursor-pointer"
                    />
                    <span className="text-xs font-bold text-[#0F172A]">Enforce GPS Geofence for Staff Timesheets</span>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Latitude</label>
                      <Input
                        value={editFormData.geofence_lat}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, geofence_lat: e.target.value }))}
                        placeholder="e.g. 12.9716"
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Longitude</label>
                      <Input
                        value={editFormData.geofence_lng}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, geofence_lng: e.target.value }))}
                        placeholder="e.g. 77.5946"
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">Radius (Meters)</label>
                      <Input
                        type="number"
                        min={20}
                        max={5000}
                        value={editFormData.geofence_radius_meters}
                        onChange={(e) => setEditFormData((prev) => ({ ...prev, geofence_radius_meters: Number(e.target.value) }))}
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: RESET STORE ADMIN PASSWORD */}
              {editTab === "password" && (
                <div className="space-y-4 animate-in fade-in duration-200">
                  <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1E3A8A] text-xs space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <ShieldCheck size={15} className="text-[#2563EB]" />
                      <span>2FA-Protected Store Admin Password Reset</span>
                    </p>
                    <p className="text-[11px] text-[#1E3A8A] leading-relaxed">
                      Assigning a new Store Admin password requires a live 6-digit code from your Super Admin Authenticator app and is recorded in the immutable audit log.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#0F172A]">New Store Admin Password</label>
                      <button
                        type="button"
                        onClick={() => generateSecurePassword(true)}
                        className="text-[11px] font-bold text-[#2563EB] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkle size={12} /> Auto-Generate
                      </button>
                    </div>
                    <Input
                      type="text"
                      placeholder="Leave blank to keep unchanged"
                      value={editFormData.newAdminPassword || ""}
                      onChange={(e) => setEditFormData((prev) => ({ ...prev, newAdminPassword: e.target.value }))}
                      className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] font-mono text-xs"
                    />
                  </div>

                  {Boolean(editFormData.newAdminPassword && editFormData.newAdminPassword.trim().length > 0) && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#0F172A]">
                        Your 6-Digit Super Admin 2FA Code *
                      </label>
                      <Input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="123456"
                        value={editFormData.tenantResetTotp || ""}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            tenantResetTotp: e.target.value.replace(/\D/g, "").slice(0, 6),
                          }))
                        }
                        className="h-10 bg-white border-[#E2E8F0] text-[#0F172A] focus:border-[#2563EB] font-mono text-center tracking-widest text-sm"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E2E8F0]">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingBiz(null)}
                  className="rounded-xl border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isEditSubmitting}
                  className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl px-6 shadow-md shadow-blue-500/20 cursor-pointer"
                >
                  {isEditSubmitting ? <Loader2 className="animate-spin" /> : "Save Configuration"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: PERMANENT DELETE / OFFBOARD STORE (DANGER ZONE)                   */}
      {/* ========================================================================= */}
      {deletingBiz && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-rose-200 space-y-6 animate-in zoom-in-95 duration-200">

            <div className="text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto shadow-inner border border-rose-100">
                <AlertOctagon size={30} />
              </div>
              <h3 className="text-xl font-extrabold text-[#0F172A]">
                Permanently Delete Store?
              </h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                This action is <span className="font-bold text-rose-600">irreversible</span>. It will permanently purge all sales records, expenses, timesheets, inventory, and staff login accounts for:
              </p>
              <div className="p-3 rounded-xl bg-slate-50 font-extrabold text-sm text-[#0F172A] border border-[#E2E8F0]">
                {deletingBiz.name} ({deletingBiz.slug}.countercub.com)
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#0F172A] block text-center">
                  1. Type <span className="text-rose-600 font-mono font-bold">&ldquo;{deletingBiz.name}&rdquo;</span> to confirm:
                </label>
                <Input
                  type="text"
                  placeholder={deletingBiz.name}
                  value={confirmDeleteInput}
                  onChange={(e) => setConfirmDeleteInput(e.target.value)}
                  className="h-10 text-center font-bold text-xs bg-rose-50/50 border-rose-200 focus:bg-white text-[#0F172A]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#0F172A] block text-center">
                  2. Enter 6-Digit 2FA Authenticator Code:
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  value={deleteTotpCode}
                  onChange={(e) => setDeleteTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="h-10 text-center font-mono font-bold tracking-widest text-sm bg-white border-[#E2E8F0] text-[#0F172A]"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => {
                  setDeletingBiz(null);
                  setConfirmDeleteInput("");
                  setDeleteTotpCode("");
                }}
                className="flex-1 rounded-lg border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                onClick={handleDeleteBusiness}
                disabled={
                  isDeleting ||
                  confirmDeleteInput.trim().toLowerCase() !== deletingBiz.name.trim().toLowerCase() ||
                  deleteTotpCode.replace(/\D/g, "").length !== 6
                }
                className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg shadow-md cursor-pointer"
              >
                {isDeleting ? <Loader2 className="animate-spin" /> : "Verify 2FA & Delete"}
              </Button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: SUSPEND / REACTIVATE STORE CONFIRMATION                          */}
      {/* ========================================================================= */}
      {statusConfirmBiz && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-[#E2E8F0] space-y-5 animate-in zoom-in-95 duration-200">
            <div className="text-center space-y-3">
              <div
                className={cn(
                  "w-14 h-14 rounded-2xl flex items-center justify-center mx-auto border",
                  statusConfirmBiz.is_active
                    ? "bg-amber-50 text-amber-600 border-amber-200"
                    : "bg-emerald-50 text-emerald-600 border-emerald-200"
                )}
              >
                {statusConfirmBiz.is_active ? <AlertTriangle size={28} /> : <CheckCircle size={28} />}
              </div>
              <h3 className="text-xl font-extrabold text-[#0F172A]">
                {statusConfirmBiz.is_active ? "Suspend Store Workspace?" : "Reactivate Store Workspace?"}
              </h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                {statusConfirmBiz.is_active
                  ? "Suspending this store will immediately block all staff and store admin logins until you reactivate it. No store data will be deleted."
                  : "Reactivating this store will restore full portal and POS access for the store admin and all staff members."}
              </p>
              <div className="p-3 rounded-xl bg-slate-50 font-extrabold text-sm text-[#0F172A] border border-[#E2E8F0]">
                {statusConfirmBiz.name} ({statusConfirmBiz.slug}.countercub.com)
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isTogglingStatus}
                onClick={() => setStatusConfirmBiz(null)}
                className="flex-1 rounded-xl border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isTogglingStatus}
                onClick={() => toggleBusinessStatus(statusConfirmBiz)}
                className={cn(
                  "flex-1 text-white font-bold rounded-xl shadow-md cursor-pointer",
                  statusConfirmBiz.is_active
                    ? "bg-amber-600 hover:bg-amber-700 shadow-amber-500/20"
                    : "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/20"
                )}
              >
                {isTogglingStatus ? (
                  <Loader2 className="animate-spin" />
                ) : statusConfirmBiz.is_active ? (
                  "Suspend Store"
                ) : (
                  "Reactivate Store"
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: AUDITED SUPPORT IMPERSONATION GRANT (ZERO-TRUST SECTION 4)      */}
      {/* ========================================================================= */}
      {impersonatingBiz && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden animate-in fade-in duration-200">
          {impersonationReauthMode ? (
            <form
              onSubmit={handleStepUpReauthAndLaunch}
              className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-amber-200 space-y-5 animate-in zoom-in-95 duration-200"
            >
              <div className="text-center space-y-2">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
                  <KeyRound size={26} />
                </div>
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                  30-Minute Security Re-Verification
                </span>
                <h3 className="text-lg font-extrabold text-[#0F172A]">
                  Verify Identity to Launch
                </h3>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  {impersonationReauthMode === "totp"
                    ? "Enter the 6-digit code from your Authenticator app to confirm support access."
                    : "Re-enter your Super Admin password to confirm support access."}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#0F172A] block">
                  {impersonationReauthMode === "totp" ? "6-Digit Authenticator Code *" : "Super Admin Password *"}
                </label>
                <Input
                  type={impersonationReauthMode === "totp" ? "text" : "password"}
                  inputMode={impersonationReauthMode === "totp" ? "numeric" : "text"}
                  maxLength={impersonationReauthMode === "totp" ? 6 : 128}
                  required
                  autoFocus
                  placeholder={impersonationReauthMode === "totp" ? "123456" : "Enter your password"}
                  value={reauthSecretInput}
                  onChange={(e) => setReauthSecretInput(e.target.value)}
                  className="h-10 text-sm bg-white border-[#E2E8F0] text-[#0F172A] font-mono text-center tracking-widest"
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setImpersonationReauthMode(null);
                    setReauthSecretInput("");
                  }}
                  className="flex-1 rounded-xl border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 cursor-pointer"
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={isReauthenticating || !reauthSecretInput.trim()}
                  className="flex-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl shadow-md cursor-pointer"
                >
                  {isReauthenticating ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    "Verify & Launch"
                  )}
                </Button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={handleConfirmSupportImpersonation}
              className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-amber-200 space-y-5 animate-in zoom-in-95 duration-200"
            >
              <div className="text-center space-y-2">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
                  <Shield size={28} />
                </div>
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                  Zero-Trust Audited Support Access
                </span>
                <h3 className="text-lg font-extrabold text-[#0F172A]">
                  Enter {impersonatingBiz.name}
                </h3>
                <p className="text-xs text-[#64748B] font-mono">
                  {impersonatingBiz.slug}.countercub.com
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-[#E2E8F0] text-xs text-[#475569] leading-relaxed">
                Cross-tenant support access requires an explicit reason, is recorded in the immutable security audit log, displays a visible banner inside the workspace, and automatically expires.
              </div>
              {activeSupportSession && activeSupportSession.targetBusinessId !== impersonatingBiz.id && (
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 leading-relaxed flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Note: Launching access for this store will automatically end your active session for{" "}
                    <strong>{activeSupportLabel}</strong>.
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#0F172A] block">
                  Support Access Reason (min 10 chars) *
                </label>
                <Input
                  type="text"
                  required
                  minLength={10}
                  maxLength={500}
                  placeholder="e.g., Investigating support ticket #1042 for billing printer setup"
                  value={impersonationReason}
                  onChange={(e) => setImpersonationReason(e.target.value)}
                  className="h-10 text-xs bg-white border-[#E2E8F0] text-[#0F172A]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#0F172A] block">
                  Session Duration *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[10, 15, 30].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setImpersonationDuration(mins)}
                      className={cn(
                        "py-2 rounded-xl text-xs font-bold border transition cursor-pointer",
                        impersonationDuration === mins
                          ? "bg-[#2563EB] text-white border-[#2563EB]"
                          : "bg-slate-50 text-[#0F172A] border-[#E2E8F0] hover:bg-slate-100"
                      )}
                    >
                      {mins} mins
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setImpersonatingBiz(null)}
                  className="flex-1 rounded-xl border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isStartingImpersonation || impersonationReason.trim().length < 10}
                  className="flex-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl shadow-md cursor-pointer"
                >
                  {isStartingImpersonation ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    "Authorize & Launch"
                  )}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      {showManageMfaModal && <ManageMfaModal onClose={() => setShowManageMfaModal(false)} />}

      {showChangePassModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdateSuperAdminPassword}
            className="w-full max-w-md bg-white rounded-3xl border border-[#E2E8F0] shadow-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center border border-blue-100">
                  <KeyRound size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">Change Super Admin Password</h3>
                  <p className="text-xs text-[#64748B]">At least 10 chars with upper, lower, digit, and symbol.</p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#334155]">Super Admin Email</label>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                    <Lock size={10} />
                    <span>Immutable · Locked</span>
                  </span>
                </div>
                <Input
                  type="email"
                  value={LOCKED_SUPER_ADMIN_EMAIL}
                  disabled
                  readOnly
                  className="font-mono text-xs bg-slate-100 text-slate-600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#334155]">New Password</label>
                <Input
                  type="password"
                  required
                  value={saNewPassword}
                  onChange={(e) => setSaNewPassword(e.target.value)}
                  onCopy={(e) => e.preventDefault()}
                  onCut={(e) => e.preventDefault()}
                  placeholder="Enter new Super Admin password"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#334155]">Confirm New Password</label>
                <Input
                  type="password"
                  required
                  value={saConfirmPassword}
                  onChange={(e) => setSaConfirmPassword(e.target.value)}
                  onCopy={(e) => e.preventDefault()}
                  onCut={(e) => e.preventDefault()}
                  onPaste={(e) => e.preventDefault()}
                  onDrop={(e) => e.preventDefault()}
                  placeholder="Re-enter new password"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#334155]">
                  6-Digit 2FA Authenticator Code *
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={saChangePassTotp}
                  onChange={(e) => setSaChangePassTotp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  className="font-mono text-center tracking-widest"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShowChangePassModal(false);
                  setSaNewPassword("");
                  setSaConfirmPassword("");
                  setSaChangePassTotp("");
                }}
                className="flex-1 rounded-lg border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isUpdatingSaPass || saChangePassTotp.replace(/\D/g, "").length !== 6}
                className="flex-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-lg shadow-md cursor-pointer"
              >
                {isUpdatingSaPass ? <Loader2 className="animate-spin" size={16} /> : "Verify 2FA & Save"}
              </Button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
