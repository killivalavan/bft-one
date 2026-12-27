"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useUser } from "@/lib/hooks/useUser";
import { useProfile } from "@/lib/hooks/useProfile";
import { useTenant } from "@/lib/context/TenantContext";
import { supabaseClient } from "@/lib/supabaseClient";
import { cn } from "@/lib/utils/cn";
import {
  getBusinessStoreId,
  formatDisplayUserIdentifier,
} from "@/lib/utils/storeIdGenerator";
import { formatCafeName } from "@/lib/utils/bakerUtils";
import { CounterCubMark } from "@/components/ui/SeyalLogo";
import {
  INSTALL_PROMPT_OPEN_EVENT,
  isPwaInstalled,
} from "@/components/offline/MobileAppInstallPrompt";
import {
  PanelLeftClose,
  LayoutDashboard,
  BarChart3,
  Coffee,
  TrendingUp,
  FileText,
  Boxes,
  Banknote,
  Receipt,
  CalendarCheck2,
  CalendarPlus,
  TrendingDown,
  Shield,
  Bell,
  ChevronRight,
  ChevronUp,
  Store,
  Building2,
  Sparkles,
  CalendarDays,
  Contact,
  Users,
  UserCog,
  LifeBuoy,
  User,
  LogOut,
  Wallet,
  Megaphone,
  Truck,
  Package,
  CreditCard,
  Send,
  Radio,
  X,
  Smartphone,
  ClipboardCheck,
  PlusCircle
} from "lucide-react";
import { BoldFilledLock } from "@/components/ui/BoldFilledLock";
import { useUnreadNotificationsCount } from "@/lib/hooks/useUnreadNotificationsCount";
import { useChannelInventory } from "@/lib/hooks/useChannelInventory";
import { useOnboardingTour } from "@/components/onboarding/OnboardingTourContext";

export interface NavItemConfig {
  id: string;
  label: string;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  category: "CORE" | "OPERATIONS" | "FINANCE" | "STAFF" | "ADMIN" | "MANAGEMENT";
  badge?: string;
  alertBadge?: {
    count: number;
    href: string;
    title: string;
  };
  adminOnly?: boolean;
  colorScheme?: "blue" | "emerald" | "amber" | "purple" | "cyan" | "rose" | "slate";
  isLocked?: boolean;
  lockedType?: "b2b" | "cafe";
}

interface AdminSidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onItemClick?: () => void;
  storeName?: string;
  activeItem?: string;
  onSelectInternalView?: (viewId: string) => void;
  isGridViewActive?: boolean;
  onToggleGridView?: () => void;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function AdminSidebar({
  isCollapsed,
  onToggleCollapse,
  onItemClick,
  storeName = "CounterCub Store",
  onSelectInternalView,
  isGridViewActive = false,
  onToggleGridView,
  isMobileOpen = false,
  onCloseMobile,
}: AdminSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading } = useUser();
  const { flags } = useProfile();
  const { business, isModuleEnabled } = useTenant();
  const displayStoreName =
    storeName && storeName !== "CounterCub Store"
      ? formatCafeName(storeName)
      : "CounterCub Store";
  const onboardingTour = useOnboardingTour();
  const [appInstalled, setAppInstalled] = useState(true);

  useEffect(() => {
    setAppInstalled(isPwaInstalled());
    const handleInstalled = () => setAppInstalled(true);
    window.addEventListener("appinstalled", handleInstalled);
    return () => window.removeEventListener("appinstalled", handleInstalled);
  }, []);
  const isBakerModuleEnabled = isModuleEnabled ? isModuleEnabled("baker_mode") : false;
  const isB2CModuleEnabled = isModuleEnabled ? isModuleEnabled("b2c_mode") : false;
  const isB2BInventoryOn = isModuleEnabled ? isModuleEnabled("b2b_inventory_enabled") : false;
  const isB2CInventoryOn = isModuleEnabled ? isModuleEnabled("b2c_inventory_enabled") : false;
  const isPosInventoryOn = isModuleEnabled ? isModuleEnabled("pos_inventory_enabled") : false;
  const isBillingEnabled = isModuleEnabled ? isModuleEnabled("billing") : true;
  const isTimesheetEnabled = isModuleEnabled ? isModuleEnabled("timesheet") : false;
  const isFreePlan = (business?.plan_type || "").toLowerCase() === "free";
  const isPaymentAnalyticsEnabled =
    business?.enabled_modules?.payment_analytics !== undefined
      ? Boolean(business.enabled_modules.payment_analytics)
      : !isFreePlan;
  const { unreadCount } = useUnreadNotificationsCount();
  const { data: b2bInvData } = useChannelInventory(
    isB2BInventoryOn ? business?.id : undefined,
    "b2b"
  );
  const { data: b2cInvData } = useChannelInventory(
    isB2CInventoryOn ? business?.id : undefined,
    "b2c"
  );
  const { data: posInvData } = useChannelInventory(
    isPosInventoryOn ? business?.id : undefined,
    "pos"
  );
  const b2bStockAlertCount = isB2BInventoryOn
    ? (b2bInvData?.materials || []).filter(
      (m) => m.is_active !== false && (m.current_stock <= 0 || m.current_stock <= m.low_stock_level)
    ).length
    : 0;
  const b2cStockAlertCount = isB2CInventoryOn
    ? (b2cInvData?.materials || []).filter(
      (m) => m.is_active !== false && (m.current_stock <= 0 || m.current_stock <= m.low_stock_level)
    ).length
    : 0;
  const posStockAlertCount = isPosInventoryOn
    ? (posInvData?.materials || []).filter(
      (m) => m.is_active !== false && (m.current_stock <= 0 || m.current_stock <= m.low_stock_level)
    ).length
    : 0;

  const [isHoverExpanded, setIsHoverExpanded] = useState(false);
  const [userEmail, setUserEmail] = useState<string | undefined>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("bftone_display_email") || undefined;
      } catch { }
    }
    return undefined;
  });
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = React.useRef<HTMLDivElement>(null);

  const [cachedIsAdmin] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && (key.startsWith("bftone_flags") || key === "bftone_flags")) {
            const val = JSON.parse(localStorage.getItem(key) || "{}");
            if (val.is_admin || val.is_super_admin || val.isAdmin || val.isSuperAdmin) return true;
          }
        }
      } catch { }
    }
    return false;
  });

  const [lockedModalInfo, setLockedModalInfo] = useState<{
    isOpen: boolean;
    type: "b2b" | "cafe";
  }>({ isOpen: false, type: "b2b" });

  const [appMode, setAppMode] = useState<"cafe" | "baker" | "b2c">(() => {
    if (typeof window !== "undefined") {
      if (pathname.startsWith("/b2c")) return "b2c";
      const cached = localStorage.getItem("seyalpro_app_mode");
      if (cached === "baker" || cached === "cafe" || cached === "b2c") return cached;
    }
    if (isB2CModuleEnabled && !isBillingEnabled && !isBakerModuleEnabled) return "b2c";
    if (isBakerModuleEnabled && !isBillingEnabled) return "baker";
    return "cafe";
  });

  // Keep appMode synchronized with tenant module configuration
  React.useEffect(() => {
    if (isB2CModuleEnabled && !isBillingEnabled && !isBakerModuleEnabled && appMode !== "b2c") {
      setAppMode("b2c");
      try {
        localStorage.setItem("seyalpro_app_mode", "b2c");
        window.dispatchEvent(new CustomEvent("seyalpro_mode_change", { detail: { mode: "b2c" } }));
      } catch { }
    } else if (isBakerModuleEnabled && !isBillingEnabled && !isB2CModuleEnabled && appMode !== "baker") {
      setAppMode("baker");
      try {
        localStorage.setItem("seyalpro_app_mode", "baker");
        window.dispatchEvent(new CustomEvent("seyalpro_mode_change", { detail: { mode: "baker" } }));
      } catch { }
    } else if (!isBakerModuleEnabled && !isB2CModuleEnabled && isBillingEnabled && appMode !== "cafe") {
      setAppMode("cafe");
      try {
        localStorage.setItem("seyalpro_app_mode", "cafe");
        window.dispatchEvent(new CustomEvent("seyalpro_mode_change", { detail: { mode: "cafe" } }));
      } catch { }
    }
  }, [isBakerModuleEnabled, isB2CModuleEnabled, isBillingEnabled, appMode]);

  // Listen for external mode changes and dispatch mode changes
  React.useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "seyalpro_app_mode" && (e.newValue === "baker" || e.newValue === "cafe" || e.newValue === "b2c")) {
        setAppMode(e.newValue);
      }
    };
    const handleCustomEvent = (e: Event) => {
      const customEv = e as CustomEvent<{ mode?: "baker" | "cafe" | "b2c" }>;
      if (customEv.detail?.mode === "baker" || customEv.detail?.mode === "cafe" || customEv.detail?.mode === "b2c") {
        setAppMode(customEv.detail.mode);
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener("seyalpro_mode_change", handleCustomEvent);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("seyalpro_mode_change", handleCustomEvent);
    };
  }, []);

  const handleToggleAppMode = (mode: "cafe" | "baker" | "b2c") => {
    if (!isBillingEnabled && mode === "cafe") {
      setLockedModalInfo({ isOpen: true, type: "cafe" });
      return;
    }
    if (!isBakerModuleEnabled && mode === "baker") {
      setLockedModalInfo({ isOpen: true, type: "b2b" });
      return;
    }
    if (!isB2CModuleEnabled && mode === "b2c") {
      return;
    }

    setAppMode(mode);
    try {
      localStorage.setItem("seyalpro_app_mode", mode);
      localStorage.setItem("countercub_app_mode", mode);
      window.dispatchEvent(new CustomEvent("seyalpro_mode_change", { detail: { mode } }));
    } catch { }
    if (mode === "b2c" && !pathname.startsWith("/b2c")) {
      router.push("/b2c");
    } else if (mode === "baker" && !pathname.startsWith("/b2b")) {
      router.push("/b2b");
    } else if (mode === "cafe" && (pathname.startsWith("/b2b") || pathname.startsWith("/baker") || pathname.startsWith("/b2c"))) {
      router.push("/");
    }
  };

  // Sync display email
  React.useEffect(() => {
    try {
      const cached = typeof window !== "undefined" ? localStorage.getItem("bftone_display_email") : null;
      if (cached) setUserEmail(cached);
    } catch { }
  }, []);

  React.useEffect(() => {
    if (user) {
      setUserEmail(user.email);
      try { localStorage.setItem("bftone_display_email", user.email!); } catch { }
    } else if (!loading) {
      setUserEmail(undefined);
      try { localStorage.removeItem("bftone_display_email"); } catch { }
    }
  }, [user, loading]);

  // Click outside to close profile popover
  React.useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  // Reset hover-expand state and close popover when collapsing/expanding
  React.useEffect(() => {
    setIsHoverExpanded(false);
    setProfileMenuOpen(false);
  }, [isCollapsed]);

  const isServerAdmin = Boolean(flags?.isAdmin || flags?.isSuperAdmin);
  const isAdmin = Boolean(
    isServerAdmin ||
    cachedIsAdmin
  );

  // Check whether any non-admin staff accounts exist for this store so admins
  // don't see an empty "Log Timesheet" item before adding staff (or on Free plan with 0 seats).
  const [hasStaffMembers, setHasStaffMembers] = useState(false);
  React.useEffect(() => {
    if (!isAdmin || !isTimesheetEnabled || !business?.id) {
      setHasStaffMembers(false);
      return;
    }
    let cancelled = false;
    supabaseClient
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("business_id", business.id)
      .eq("is_admin", false)
      .then(({ count, error }) => {
        if (cancelled || error) return;
        setHasStaffMembers((count ?? 0) > 0);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, isTimesheetEnabled, business?.id, pathname]);

  const userRoleTitle = isAdmin
    ? "Store Admin"
    : flags?.isStockManager
      ? "Stock Manager"
      : "Staff Member";

  const displayName = isAdmin ? "Admin" : (userEmail ? userEmail.split("@")[0] : null);
  const initial = isAdmin ? "A" : (displayName ? displayName[0].toUpperCase() : "S");
  const { storeId: storeReferenceId } = getBusinessStoreId(business);
  const displayUserIdentifier = formatDisplayUserIdentifier(userEmail);

  async function handleLogout() {
    setProfileMenuOpen(false);
    const { performClientLogout } = await import("@/lib/auth/clientLogout");
    await performClientLogout("/login", { currentTenantId: business?.id });
  }

  // Prevent background scroll when mobile drawer is open
  React.useEffect(() => {
    if (typeof document !== "undefined") {
      if (isMobileOpen) {
        document.body.style.overflow = "hidden";
      } else {
        document.body.style.overflow = "";
      }
    }
    return () => {
      if (typeof document !== "undefined") {
        document.body.style.overflow = "";
      }
    };
  }, [isMobileOpen]);

  // Escape key closes mobile drawer
  React.useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseMobile?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileOpen, onCloseMobile]);

  const navItems: NavItemConfig[] = [
    {
      id: "dashboard",
      label: isAdmin ? "Dashboard" : "My Workspace",
      href: "/",
      icon: isAdmin ? LayoutDashboard : Sparkles,
      category: "CORE",
      colorScheme: "blue",
    },
    {
      id: "billing",
      label: "POS Billing",
      href: "/billing",
      icon: Coffee,
      category: "OPERATIONS",
      colorScheme: "blue",
    },
    {
      id: "daily-sales",
      label: "Orders & Sales",
      href: "/daily-sales",
      icon: TrendingUp,
      category: "OPERATIONS",
      adminOnly: true,
      badge: "Live",
      colorScheme: "emerald",
    },
    {
      id: "inventory",
      label: isPosInventoryOn ? "Menu & Inventory" : "Menu & Pricing",
      href: "/products",
      icon: Package,
      category: "OPERATIONS",
      adminOnly: true,
      ...(posStockAlertCount > 0
        ? {
          alertBadge: {
            count: posStockAlertCount,
            href: "/products?tab=materials&filter=low",
            title: `${posStockAlertCount} low or out-of-stock item${posStockAlertCount === 1 ? "" : "s"} — view alerts`,
          },
        }
        : {}),
      colorScheme: "blue",
    },
    {
      id: "pos-customers",
      label: "Customers & Loyalty",
      href: "/customers",
      icon: Users,
      category: "OPERATIONS",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "notifications",
      label: "Alerts",
      href: "/notifications",
      icon: Bell,
      category: "OPERATIONS",
      badge: unreadCount > 0 ? (unreadCount > 9 ? "9+" : String(unreadCount)) : undefined,
      colorScheme: unreadCount > 0 ? "rose" : "slate",
    },
    {
      id: "notice-board",
      label: "Notice Board",
      href: "/notice-board",
      icon: Megaphone,
      category: "STAFF",
      colorScheme: "blue",
    },
    ...(isTimesheetEnabled && !isAdmin
      ? [
        {
          id: "timesheet",
          label: "Timesheets",
          href: "/timesheet",
          icon: CalendarCheck2,
          category: "STAFF" as const,
          colorScheme: "cyan" as const,
        },
      ]
      : []),
    ...(!isAdmin
      ? [
        {
          id: "salary",
          label: "My Salary",
          href: "/mysalary",
          icon: Wallet,
          category: "STAFF" as const,
          colorScheme: "emerald" as const,
        },
      ]
      : []),
    {
      id: "deductions",
      label: "Deductions",
      href: "/deductions",
      icon: TrendingDown,
      category: "STAFF",
      colorScheme: "rose",
    },
    {
      id: "calendar",
      label: "Calendar",
      href: "/calendar",
      icon: CalendarDays,
      category: "STAFF",
      colorScheme: "blue",
    },
    {
      id: "contacts",
      label: "Staff Contacts",
      href: "/contacts",
      icon: Contact,
      category: "STAFF",
      colorScheme: "slate",
    },
    {
      id: "invoices",
      label: "Tax Invoices",
      href: "/invoices",
      icon: FileText,
      category: "FINANCE",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "sales",
      label: "Cash Settlement",
      href: "/sales",
      icon: Banknote,
      category: "FINANCE",
      colorScheme: "cyan",
    },
    ...(isPaymentAnalyticsEnabled
      ? [
        {
          id: "admin-sales",
          label: "Payment Analytics",
          href: "/admin/sales",
          icon: BarChart3,
          category: "FINANCE" as const,
          adminOnly: true,
          colorScheme: "emerald" as const,
        },
      ]
      : []),
    {
      id: "expenses",
      label: "Expenses",
      href: "/expenses",
      icon: Receipt,
      category: "FINANCE",
      colorScheme: "amber",
    },
    {
      id: "admin-users",
      label: "Team & Roles",
      href: "/admin/users",
      icon: Users,
      category: "ADMIN",
      adminOnly: true,
      colorScheme: "blue",
    },
    ...(isTimesheetEnabled && hasStaffMembers
      ? [
        {
          id: "fill-timesheet",
          label: "Log Timesheet",
          href: "/admin/fill-timesheet",
          icon: CalendarPlus,
          category: "ADMIN" as const,
          adminOnly: true,
          colorScheme: "purple" as const,
        },
      ]
      : []),
    {
      id: "smart-import",
      label: "Smart Import",
      href: "/smart-import",
      icon: Sparkles,
      category: "ADMIN",
      adminOnly: true,
      badge: "AI",
      colorScheme: "blue",
    },
    {
      id: "admin-store",
      label: "Business Profile",
      href: "/admin/store",
      icon: Store,
      category: "ADMIN",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "admin-subscription",
      label: "Subscription",
      href: "/admin/subscription",
      icon: CreditCard,
      category: "ADMIN",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "admin-support",
      label: "Help & Support",
      href: "/admin/support",
      icon: LifeBuoy,
      category: "ADMIN",
      adminOnly: true,
      colorScheme: "amber",
    },
  ];

  const bakerNavItems: NavItemConfig[] = [
    {
      id: "baker-dashboard",
      label: "B2B Supply Hub",
      href: "/b2b",
      icon: LayoutDashboard,
      category: "OPERATIONS",
      colorScheme: "blue",
    },
    {
      id: "baker-dispatch",
      label: "Quick Dispatch",
      href: "/b2b/dispatch",
      icon: Send,
      category: "OPERATIONS",
      badge: "Fast",
      colorScheme: "blue",
    },
    ...(isBillingEnabled
      ? [
        {
          id: "baker-billing",
          label: "POS Billing",
          href: "/billing",
          icon: Coffee,
          category: "OPERATIONS" as const,
          colorScheme: "blue" as const,
        },
      ]
      : []),
    {
      id: "baker-products",
      label: isB2BInventoryOn ? "Products & Inventory" : "Product Catalog",
      href: "/b2b/products",
      icon: Package,
      category: "OPERATIONS",
      adminOnly: true,
      ...(isServerAdmin && b2bStockAlertCount > 0
        ? {
          alertBadge: {
            count: b2bStockAlertCount,
            href: "/b2b/products?tab=materials&filter=low",
            title: `${b2bStockAlertCount} low or out-of-stock item${b2bStockAlertCount === 1 ? "" : "s"} — view alerts`,
          },
        }
        : {}),
      colorScheme: "emerald",
    },
    {
      id: "baker-customers",
      label: "Client Ledgers",
      href: "/b2b/customers",
      icon: Building2,
      category: "OPERATIONS",
      adminOnly: true,
      colorScheme: "purple",
    },
    {
      id: "baker-payments",
      label: "Payment Tracking",
      href: "/b2b/payments",
      icon: CreditCard,
      category: "FINANCE",
      colorScheme: "emerald",
    },
    ...(isPaymentAnalyticsEnabled
      ? [
        {
          id: "baker-sales-analytics",
          label: "Payment Analytics",
          href: "/admin/sales",
          icon: BarChart3,
          category: "FINANCE" as const,
          adminOnly: true,
          colorScheme: "emerald" as const,
        },
      ]
      : []),
    {
      id: "baker-reports",
      label: "Profit & Analytics",
      href: "/b2b/reports",
      icon: TrendingUp,
      category: "FINANCE",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "baker-expenses",
      label: "Operating Expenses",
      href: "/b2b/expenses",
      icon: Receipt,
      category: "FINANCE",
      adminOnly: true,
      colorScheme: "rose",
    },
    {
      id: "baker-users",
      label: "Team & Roles",
      href: "/b2b/users",
      icon: Users,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "blue",
    },
    ...(isTimesheetEnabled
      ? [
        ...(isServerAdmin && hasStaffMembers
          ? [
            {
              id: "baker-fill-timesheet",
              label: "Log Timesheet",
              href: "/admin/fill-timesheet",
              icon: CalendarPlus,
              category: "MANAGEMENT" as const,
              adminOnly: true,
              colorScheme: "purple" as const,
            },
          ]
          : []),
        ...(!isAdmin
          ? [
            {
              id: "baker-timesheet",
              label: "Timesheets",
              href: "/timesheet",
              icon: CalendarCheck2,
              category: "MANAGEMENT" as const,
              colorScheme: "cyan" as const,
            },
          ]
          : []),
      ]
      : []),
    {
      id: "baker-broadcasts",
      label: "Client Broadcasts",
      href: "/b2b/broadcasts",
      icon: Radio,
      category: "MANAGEMENT",
      adminOnly: true,
      badge: "CounterCub",
      colorScheme: "blue",
    },
    {
      id: "baker-smart-import",
      label: "Smart Import",
      href: "/b2b/smart-import",
      icon: Sparkles,
      category: "MANAGEMENT",
      adminOnly: true,
      badge: "AI",
      colorScheme: "blue",
    },
    {
      id: "baker-profile",
      label: "Business Profile",
      href: "/b2b/store",
      icon: Store,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "slate",
    },
    {
      id: "baker-subscription",
      label: "Subscription",
      href: "/admin/subscription",
      icon: CreditCard,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "baker-support",
      label: "Help & Support",
      href: "/b2b/support",
      icon: LifeBuoy,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "amber",
    },
  ];

  const b2cNavItems: NavItemConfig[] = [
    {
      id: "b2c-today",
      label: "Daily Route",
      href: "/b2c",
      icon: ClipboardCheck,
      category: "OPERATIONS",
      colorScheme: "blue",
    },
    {
      id: "b2c-sell",
      label: "Quick Sale",
      href: "/b2c/sell",
      icon: PlusCircle,
      category: "OPERATIONS",
      badge: "Fast",
      colorScheme: "blue",
    },
    {
      id: "b2c-customers",
      label: "Customers & Dues",
      href: "/b2c/customers",
      icon: Users,
      category: "OPERATIONS",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "b2c-products",
      label: isB2CInventoryOn ? "Products & Inventory" : "Products & Rates",
      href: "/b2c/products",
      icon: Package,
      category: "OPERATIONS",
      adminOnly: true,
      ...(isServerAdmin && b2cStockAlertCount > 0
        ? {
          alertBadge: {
            count: b2cStockAlertCount,
            href: "/b2c/products?tab=materials&filter=low",
            title: `${b2cStockAlertCount} low or out-of-stock item${b2cStockAlertCount === 1 ? "" : "s"} — view alerts`,
          },
        }
        : {}),
      colorScheme: "blue",
    },
    {
      id: "b2c-money",
      label: "Sales & Profit",
      href: "/b2c/money",
      icon: Wallet,
      category: "FINANCE",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "b2c-smart-import",
      label: "Smart Import",
      href: "/smart-import?channel=b2c",
      icon: Sparkles,
      category: "MANAGEMENT",
      adminOnly: true,
      badge: "AI",
      colorScheme: "blue",
    },
    {
      id: "b2c-profile",
      label: "Business Profile",
      href: "/admin/store",
      icon: Store,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "slate",
    },
    {
      id: "b2c-users",
      label: "Team & Roles",
      href: "/admin/users",
      icon: UserCog,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "b2c-subscription",
      label: "Subscription",
      href: "/admin/subscription",
      icon: CreditCard,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "blue",
    },
    {
      id: "b2c-support",
      label: "Help & Support",
      href: "/admin/support",
      icon: LifeBuoy,
      category: "MANAGEMENT",
      adminOnly: true,
      colorScheme: "amber",
    },
  ];

  // Resolve active mode cleanly across Cafe POS, B2B Supply, and B2C Delivery
  const isB2CActive =
    isB2CModuleEnabled &&
    (pathname.startsWith("/b2c") ||
      (!isBillingEnabled && !isBakerModuleEnabled) ||
      appMode === "b2c");
  const isBakerActive =
    !isB2CActive && isBakerModuleEnabled && (!isBillingEnabled || appMode === "baker");
  const enabledModesCount =
    (isBillingEnabled ? 1 : 0) + (isBakerModuleEnabled ? 1 : 0) + (isB2CModuleEnabled ? 1 : 0);
  const isDualMode = enabledModesCount >= 2;
  const activeNavItems = isB2CActive ? b2cNavItems : isBakerActive ? bakerNavItems : navItems;

  const renderBrandWithModel = () => {
    const hasModel = isBillingEnabled || isBakerModuleEnabled || isB2CModuleEnabled;
    return (
      <Link
        href={isB2CActive ? "/b2c" : isBakerActive ? "/b2b" : "/"}
        className="min-w-0 pr-1 flex items-center gap-2"
      >
        <CounterCubMark
          size={hasModel ? 30 : 20}
          className="text-[#3B82F6] shrink-0"
          title="CounterCub"
        />
        <div className="min-w-0 flex flex-col justify-center">
          <h2 className="font-extrabold tracking-tight truncate leading-none text-base text-white">
            Counter<span className="text-[#3B82F6] font-black">Cub</span>
          </h2>
          {hasModel && (
            <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 leading-none truncate">
              {isB2CActive ? "B2C Delivery" : isBakerActive ? "B2B Supply" : "Cafe POS"}
            </span>
          )}
        </div>
      </Link>
    );
  };

  const renderModeSwitcher = (variant: "mobile" | "desktop") => {
    if (!isDualMode) return null;

    const isMobile = variant === "mobile";
    const btnPadding = isMobile ? "py-1.5 px-2 text-xs gap-1" : "py-1 px-1.5 text-[10.5px] gap-1";
    const iconSize = isMobile ? 13 : 11;
    const containerPadding = isMobile ? "p-1" : "p-0.5";

    return (
      <div
        data-tour-mode-switcher={variant}
        className={cn(
          "bg-slate-950/70 rounded-xl border border-slate-800/80 flex items-center gap-1",
          containerPadding
        )}
      >
        {isBillingEnabled && (
          <button
            type="button"
            onClick={() => handleToggleAppMode("cafe")}
            className={cn(
              "flex-1 rounded-lg font-bold transition-all flex items-center justify-center cursor-pointer whitespace-nowrap",
              btnPadding,
              !isBakerActive && !isB2CActive
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-400 hover:text-white"
            )}
            title="Cafe POS & Operations Mode"
          >
            <Coffee size={iconSize} />
            <span>{enabledModesCount === 3 ? "POS" : "Cafe POS"}</span>
          </button>
        )}
        {isBakerModuleEnabled && (
          <button
            type="button"
            onClick={() => handleToggleAppMode("baker")}
            className={cn(
              "flex-1 rounded-lg font-bold transition-all flex items-center justify-center cursor-pointer whitespace-nowrap",
              btnPadding,
              isBakerActive
                ? "bg-blue-600 text-white shadow-xs font-extrabold"
                : "text-slate-400 hover:text-white"
            )}
            title="B2B Supply & Wholesale Mode"
          >
            <Truck size={iconSize} />
            <span>{enabledModesCount === 3 ? "B2B" : "B2B Supply"}</span>
          </button>
        )}
        {isB2CModuleEnabled && (
          <button
            type="button"
            onClick={() => handleToggleAppMode("b2c")}
            className={cn(
              "flex-1 rounded-lg font-bold transition-all flex items-center justify-center cursor-pointer whitespace-nowrap",
              btnPadding,
              isB2CActive
                ? "bg-blue-600 text-white shadow-xs font-extrabold"
                : "text-slate-400 hover:text-white"
            )}
            title="B2C Mobile Home Delivery Mode"
          >
            <Smartphone size={iconSize} />
            <span>{enabledModesCount === 3 ? "B2C" : "B2C"}</span>
          </button>
        )}
      </div>
    );
  };

  const isRoleLocked = (item: NavItemConfig) => Boolean(item.adminOnly && !isServerAdmin);

  // Sync the exact visible sidebar nav IDs into the onboarding tour so hidden entries
  // (e.g. Log Timesheet when no staff exist, staff-only items, plan-gated items) are never toured.
  const setVisibleSidebarNavIds = onboardingTour?.setVisibleSidebarNavIds;
  const visibleNavIdsKey = activeNavItems
    .filter((item) => !isRoleLocked(item))
    .map((item) => item.id)
    .join("|");

  React.useEffect(() => {
    if (!setVisibleSidebarNavIds) return;
    setVisibleSidebarNavIds(visibleNavIdsKey ? visibleNavIdsKey.split("|") : []);
  }, [setVisibleSidebarNavIds, visibleNavIdsKey]);

  const isItemActive = (item: NavItemConfig) => {
    if (item.isLocked || isRoleLocked(item)) return false;
    if (item.id === "dashboard" && pathname === "/") return true;
    if ((item.id === "admin-sales" || item.id === "baker-sales-analytics") && pathname === "/admin/sales") return true;
    if (item.id === "baker-dashboard" && (pathname === "/b2b" || pathname === "/baker")) return true;
    if ((item.id === "admin-users" || item.id === "baker-users") && (pathname === "/admin/users" || pathname === "/b2b/users" || pathname === "/admin")) return true;
    if ((item.id === "admin-store" || item.id === "baker-profile") && (pathname === "/admin/store" || pathname === "/b2b/store")) return true;
    if ((item.id === "fill-timesheet" || item.id === "baker-fill-timesheet") && pathname === "/admin/fill-timesheet") return true;
    if ((item.id === "timesheet" || item.id === "baker-timesheet") && pathname === "/timesheet") return true;
    if ((item.id === "smart-import" || item.id === "baker-smart-import" || item.id === "b2c-smart-import") && (pathname.startsWith("/smart-import") || pathname.startsWith("/b2b/smart-import") || pathname.startsWith("/baker/smart-import"))) return true;
    if (item.id === "baker-support" && (pathname === "/b2b/support" || pathname === "/baker/support" || pathname === "/admin/support")) return true;
    return pathname === item.href;
  };

  const handleNavClick = (item: NavItemConfig, e?: React.MouseEvent) => {
    if (item.isLocked) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      setLockedModalInfo({
        isOpen: true,
        type: item.lockedType || (isBakerActive ? "cafe" : "b2b"),
      });
      return;
    }
    setIsHoverExpanded(false);
    if (onSelectInternalView) onSelectInternalView(item.id);
    if (onItemClick) onItemClick();
    if (onCloseMobile) onCloseMobile();
  };

  const categories = isBakerActive || isB2CActive
    ? (["OPERATIONS", "FINANCE", "MANAGEMENT"] as const)
    : (["CORE", "OPERATIONS", "STAFF", "FINANCE", "ADMIN"] as const);

  const renderDesktopNavCategories = (compact: boolean) =>
    categories.map((cat, catIdx) => {
      const itemsInCat = activeNavItems.filter(
        (item) => item.category === cat && !isRoleLocked(item)
      );
      if (itemsInCat.length === 0) return null;

      return (
        <div key={cat} className={cn("space-y-0.5", !compact && catIdx > 0 && "pt-1.5 border-t border-slate-800/60")}>
          {/* Category Header */}
          {!compact ? (
            <div className="px-2 pt-1.5 pb-0.5 flex items-center justify-between">
              <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
                {cat}
              </span>
              {cat === "ADMIN" && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold tracking-wider uppercase bg-amber-400/10 text-amber-300 border border-amber-400/25">
                  <Shield size={8} className="text-amber-400 shrink-0" />
                  <span>Admin Access</span>
                </span>
              )}
              {cat === "MANAGEMENT" && isServerAdmin && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold tracking-wider uppercase bg-blue-500/10 text-blue-300 border border-blue-500/25">
                  <Shield size={8} className="text-blue-400 shrink-0" />
                  <span>Admin</span>
                </span>
              )}
            </div>
          ) : (
            <div className="h-px bg-slate-800/60 mx-1.5 my-1" />
          )}

          {/* Items */}
          {itemsInCat.map((item) => {
            const Icon = item.icon;
            const isActive = isItemActive(item);
            const roleLocked = isRoleLocked(item);
            const effectivelyLocked = Boolean(item.isLocked || roleLocked);

            return (
              <div key={item.id} className="relative group">
                <Link
                  href={item.href}
                  data-tour-nav-id={!compact ? item.id : undefined}
                  onClick={(e) => handleNavClick(item, e)}
                  className={cn(
                    "relative flex items-center rounded-lg font-semibold transition-all duration-150 group/link",
                    compact
                      ? "w-9 h-8 mx-auto justify-center"
                      : "px-2 py-1.5 gap-2.5 justify-between text-xs",
                    effectivelyLocked
                      ? "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-dashed border-slate-800/80"
                      : isActive
                        ? "bg-blue-600 text-white font-bold shadow-xs"
                        : "text-slate-300 hover:text-white hover:bg-slate-800/80"
                  )}
                >
                  {/* Active Indicator Bar on Left */}
                  {isActive && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-4 bg-white rounded-r-full" />
                  )}

                  {/* Subtle locked indicator dot in collapsed mode */}
                  {compact && effectivelyLocked && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-amber-400 ring-1 ring-[#0B132B] absolute top-1 right-1"
                      title={roleLocked ? "Admin access only" : "Feature locked"}
                    />
                  )}

                  {/* Prominent red alert count badge in collapsed mode */}
                  {compact && (item.id === "notifications" || item.id === "baker-notifications") && unreadCount > 0 && (
                    <span
                      className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-rose-600 text-white text-[9.5px] font-black rounded-full flex items-center justify-center ring-2 ring-[#0B132B] shadow-xs animate-pulse"
                      title={`${unreadCount} unread alerts`}
                    >
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}

                  {/* Low/out stock alert count badge in collapsed mode */}
                  {compact && item.alertBadge && item.alertBadge.count > 0 && (
                    <span
                      className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-amber-400 text-slate-950 text-[9.5px] font-black rounded-full flex items-center justify-center ring-2 ring-[#0B132B] shadow-xs"
                      title={item.alertBadge.title}
                    >
                      {item.alertBadge.count > 9 ? "9+" : item.alertBadge.count}
                    </span>
                  )}

                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      size={16}
                      className={cn(
                        "shrink-0 transition-transform duration-150 group-hover/link:scale-110",
                        effectivelyLocked ? "text-slate-500" : isActive ? "text-white" : "text-slate-400 group-hover/link:text-blue-400"
                      )}
                    />
                    {!compact && (
                      <span className="truncate text-xs">{item.label}</span>
                    )}
                  </div>

                  {/* Badge if present */}
                  {!compact && (
                    effectivelyLocked ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8.5px] font-bold tracking-wider uppercase bg-amber-400/10 text-amber-300 border border-amber-400/30 shrink-0">
                        <BoldFilledLock size={9} className="text-amber-400 shrink-0" />
                        <span>{roleLocked ? "Admin" : "Locked"}</span>
                      </span>
                    ) : item.alertBadge && item.alertBadge.count > 0 ? (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          router.push(item.alertBadge!.href);
                          onItemClick?.();
                          onCloseMobile?.();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            router.push(item.alertBadge!.href);
                            onItemClick?.();
                            onCloseMobile?.();
                          }
                        }}
                        title={item.alertBadge.title}
                        aria-label={item.alertBadge.title}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-black shrink-0 bg-amber-400 text-slate-950 border border-amber-300 hover:bg-amber-300 transition-colors shadow-xs cursor-pointer"
                      >
                        <Bell size={10} className="shrink-0" />
                        <span>{item.alertBadge.count > 99 ? "99+" : item.alertBadge.count}</span>
                      </span>
                    ) : item.badge ? (
                      <span
                        className={cn(
                          "px-1.5 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider shrink-0 border",
                          (item.id === "notifications" || item.id === "baker-notifications") && unreadCount > 0
                            ? "bg-rose-600 text-white border-rose-500 shadow-xs ring-2 ring-rose-400/40 animate-pulse"
                            : isActive
                              ? "bg-blue-700/60 text-white border-blue-400/40"
                              : "bg-slate-800 text-slate-300 border-slate-700"
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null
                  )}
                </Link>
              </div>
            );
          })}
        </div>
      );
    });

  return (
    <>
      {/* Mobile Backdrop Overlay with Instant Synchronized Blur & Glow */}
      <div
        className={cn(
          "fixed inset-0 z-50 md:hidden bg-slate-950/65 backdrop-blur-sm transition-opacity duration-200 ease-out will-change-[opacity]",
          isMobileOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        )}
        onClick={onCloseMobile}
        aria-hidden="true"
      >
        {/* Ambient Gradient Glow from Sidebar origin */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_0%_30%,_var(--tw-gradient-stops))] from-blue-600/25 via-indigo-950/15 to-transparent pointer-events-none" />
      </div>

      {/* Mobile Slide-Over Drawer (< md screens) */}
      <aside
        data-tour-sidebar="mobile"
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-[280px] max-w-[85vw] flex flex-col bg-[#0B132B] border-r border-slate-800/90 text-slate-300 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] md:hidden select-none",
          isMobileOpen
            ? "translate-x-0 shadow-[4px_0_35px_rgba(0,0,0,0.6),_0_0_25px_rgba(37,99,235,0.18)]"
            : "-translate-x-full pointer-events-none shadow-none"
        )}
        aria-label="Mobile Admin Navigation Drawer"
      >
        {/* Mobile Header: Brand + Store + Close Button */}
        <div className="flex items-center justify-between h-[68px] px-3.5 border-b border-slate-800/80 shrink-0">
          {renderBrandWithModel()}

          <button
            onClick={onCloseMobile}
            title="Close Menu"
            className="w-9 h-9 rounded-xl bg-slate-800/80 hover:bg-slate-800 active:scale-95 text-slate-300 hover:text-white flex items-center justify-center border border-slate-700/80 transition-all shrink-0"
            aria-label="Close Menu"
          >
            <PanelLeftClose size={18} />
          </button>
        </div>

        {/* Prominent Store Identity Badge in Mobile Drawer */}
        <div className="px-3 pt-2.5 pb-1 shrink-0 space-y-2">
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-white shadow-2xs">
            <div className="w-7 h-7 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
              <Store size={15} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-white truncate leading-tight" title={displayStoreName}>
                {displayStoreName}
              </p>
              <span className="text-[9.5px] font-semibold text-slate-400 uppercase tracking-wider block mt-0.5">
                {storeReferenceId ? `${storeReferenceId}` : (isBakerActive ? "B2B Supply & Wholesale" : "Connected Store")}
              </span>
            </div>
          </div>

          {/* Mode Switch / Active Workspace Pill */}
          {renderModeSwitcher("mobile")}
        </div>

        {/* Mobile Nav Items */}
        <div
          className={cn(
            "flex-1 overflow-y-auto py-2.5 px-2.5 space-y-3 scrollbar-none",
            onboardingTour?.phase === "tour" ? "pb-64" : "pb-10"
          )}
        >
          {categories.map((cat, catIdx) => {
            const itemsInCat = activeNavItems.filter(
              (item) => item.category === cat && !isRoleLocked(item)
            );
            if (itemsInCat.length === 0) return null;

            return (
              <div key={`mob-${cat}`} className={cn("space-y-1", catIdx > 0 && "pt-2 border-t border-slate-800/60")}>
                <div className="px-2 pt-1 pb-1 flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    {cat}
                  </span>
                  {cat === "ADMIN" && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8.5px] font-bold tracking-wider uppercase bg-amber-400/10 text-amber-300 border border-amber-400/25">
                      <Shield size={9} className="text-amber-400 shrink-0" />
                      <span>Admin Access</span>
                    </span>
                  )}
                  {cat === "MANAGEMENT" && isServerAdmin && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8.5px] font-bold tracking-wider uppercase bg-blue-500/10 text-blue-300 border border-blue-500/25">
                      <Shield size={9} className="text-blue-400 shrink-0" />
                      <span>Admin</span>
                    </span>
                  )}
                </div>
                {itemsInCat.map((item) => {
                  const Icon = item.icon;
                  const isActive = isItemActive(item);
                  const roleLocked = isRoleLocked(item);
                  const effectivelyLocked = Boolean(item.isLocked || roleLocked);

                  return (
                    <Link
                      key={`mob-${item.id}`}
                      data-tour-nav-id={item.id}
                      href={item.href}
                      onClick={(e) => handleNavClick(item, e)}
                      className={cn(
                        "relative flex items-center min-h-[42px] px-3 py-2 rounded-xl font-semibold transition-all duration-150 justify-between text-xs sm:text-sm active:scale-[0.98]",
                        effectivelyLocked
                          ? "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-dashed border-slate-800/80"
                          : isActive
                            ? "bg-blue-600 text-white font-bold shadow-md shadow-blue-900/30"
                            : "text-slate-300 hover:text-white hover:bg-slate-800/80"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          size={17}
                          className={cn(
                            "shrink-0",
                            effectivelyLocked ? "text-slate-500" : isActive ? "text-white" : "text-slate-400"
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </div>

                      {effectivelyLocked ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-amber-400/10 text-amber-300 border border-amber-400/30 shrink-0">
                          <BoldFilledLock size={10} className="text-amber-400 shrink-0" />
                          <span>{roleLocked ? "Admin" : "Locked"}</span>
                        </span>
                      ) : item.alertBadge && item.alertBadge.count > 0 ? (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            router.push(item.alertBadge!.href);
                            onItemClick?.();
                            onCloseMobile?.();
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              e.stopPropagation();
                              router.push(item.alertBadge!.href);
                              onItemClick?.();
                              onCloseMobile?.();
                            }
                          }}
                          title={item.alertBadge.title}
                          aria-label={item.alertBadge.title}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 bg-amber-400 text-slate-950 border border-amber-300 hover:bg-amber-300 transition-colors shadow-xs cursor-pointer"
                        >
                          <Bell size={11} className="shrink-0" />
                          <span>{item.alertBadge.count > 99 ? "99+" : item.alertBadge.count}</span>
                        </span>
                      ) : item.badge ? (
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider shrink-0 border",
                            (item.id === "notifications" || item.id === "baker-notifications") && unreadCount > 0
                              ? "bg-rose-600 text-white border-rose-500 shadow-xs ring-2 ring-rose-400/40 animate-pulse"
                              : isActive
                                ? "bg-blue-700/60 text-white border-blue-400/40"
                                : "bg-slate-800 text-slate-300 border-slate-700"
                          )}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Mobile Drawer Admin Profile & Session Footer (Directly below Alerts) */}
        <div className="p-3 border-t border-slate-800/80 bg-slate-950/95 shrink-0 space-y-2.5">
          <div className="flex items-center gap-2.5 px-1 py-1">
            <div className="relative shrink-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-violet-600 text-white font-extrabold text-sm flex items-center justify-center shadow-md shadow-blue-900/30">
                {initial}
              </div>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B132B] absolute -bottom-0.5 -right-0.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-bold text-white capitalize truncate leading-tight">
                  {displayName || userRoleTitle}
                </p>
                {!flags?.isAdmin && (
                  <span className={cn(
                    "px-1.5 py-0.2 rounded text-[8.5px] font-extrabold uppercase shrink-0 border",
                    flags?.isStockManager
                      ? "bg-purple-500/20 text-purple-300 border-purple-400/30"
                      : "bg-blue-500/20 text-blue-300 border-blue-400/30"
                  )}>
                    {flags?.isStockManager ? "Manager" : "Staff"}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-400 truncate leading-tight mt-0.5">
                {displayUserIdentifier || (flags?.isAdmin ? "admin@countercub.com" : "staff@countercub.com")}
              </p>
            </div>
          </div>

          <div className="pt-0.5 w-full space-y-2">
            {!appInstalled && (
              <button
                type="button"
                onClick={() => {
                  onCloseMobile?.();
                  window.dispatchEvent(new CustomEvent(INSTALL_PROMPT_OPEN_EVENT));
                }}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/30 active:scale-95 transition-all min-h-[40px]"
              >
                <Smartphone size={14} className="shrink-0" />
                <span>Install App on Home Screen</span>
              </button>
            )}
            {onboardingTour?.isEligibleAdmin && (
              <button
                type="button"
                onClick={() => {
                  onboardingTour.replayTour({ mode: "tour" });
                }}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-400/30 active:scale-95 transition-all min-h-[40px]"
              >
                <Sparkles size={14} className="shrink-0" />
                <span>Replay Workspace Tour</span>
              </button>
            )}
            <button
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 active:scale-95 transition-all min-h-[40px]"
            >
              <LogOut size={14} className="shrink-0" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Desktop Sticky Sidebar (>= md screens) */}
      <aside
        data-tour-sidebar="desktop"
        onMouseEnter={() => {
          if (isCollapsed) setIsHoverExpanded(true);
        }}
        onMouseLeave={() => {
          setIsHoverExpanded(false);
        }}
        className={cn(
          "hidden md:flex sticky top-0 h-screen flex-col bg-[#0B132B] border-r border-slate-800 text-slate-300 transition-all duration-200 ease-in-out z-40 select-none shadow-xl shrink-0 rounded-none",
          isCollapsed ? "w-[60px] sm:w-[64px] overflow-visible" : "w-[240px] md:w-[250px] overflow-hidden"
        )}
      >
        {/* Top Header (Height 68px matching top Navbar) */}
        <div className={cn(
          "flex items-center h-[68px] px-2.5 border-b border-slate-800/80 transition-all shrink-0",
          isCollapsed ? "justify-center" : "justify-between"
        )}>
          {isCollapsed ? (
            /* Collapsed Mode: CounterCub Paw Logo acts as Expand Trigger */
            <button
              type="button"
              onClick={() => {
                setIsHoverExpanded(false);
                onToggleCollapse();
              }}
              title="Expand CounterCub Sidebar (Ctrl+B)"
              aria-label="Expand Sidebar"
              className="w-10 h-10 rounded-xl bg-slate-800/80 hover:bg-slate-800 flex items-center justify-center active:scale-95 transition-all border border-slate-700/80 cursor-pointer text-base font-black tracking-tight leading-none"
            >
              <CounterCubMark size={22} className="text-[#3B82F6]" />
            </button>
          ) : (
            /* Expanded Mode: Full Brand + Store + Collapse Button */
            <>
              {renderBrandWithModel()}

              <button
                onClick={() => {
                  setIsHoverExpanded(false);
                  onToggleCollapse();
                }}
                title="Collapse Sidebar (Ctrl+B)"
                aria-label="Collapse Sidebar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/90 active:scale-95 transition-all flex items-center justify-center border border-slate-800"
              >
                <PanelLeftClose size={16} className="text-slate-300" />
              </button>
            </>
          )}
        </div>

        {/* Prominent Store Identity Badge inside Desktop Sidebar */}
        {!isCollapsed ? (
          <div className="px-2 pt-2 pb-1 shrink-0 space-y-1.5">
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800 text-white shadow-2xs">
              <div className="w-6 h-6 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                <Store size={13} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white truncate leading-tight" title={displayStoreName}>
                  {displayStoreName}
                </p>
                {storeReferenceId && (
                  <span className="text-[10px] font-mono font-bold text-blue-300/90 tracking-wider block mt-0.5 truncate">
                    {storeReferenceId}
                  </span>
                )}
              </div>
            </div>

            {/* Mode Switch / Active Workspace Pill for Desktop */}
            {renderModeSwitcher("desktop")}
          </div>
        ) : (
          <div className="py-1.5 flex flex-col items-center gap-1.5 shrink-0">
            <div
              className="w-8 h-8 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-center text-blue-400 relative group cursor-default"
              title={`Store: ${displayStoreName}`}
            >
              <Store size={14} />
            </div>

            {/* Collapsed Mode Quick Switcher (shown only when both Cafe POS & B2B Supply are enabled) */}
            {isDualMode && (
              <button
                type="button"
                onClick={() => handleToggleAppMode(isBakerActive ? "cafe" : "baker")}
                className="w-8 h-8 rounded-lg border flex items-center justify-center transition-all cursor-pointer relative group bg-slate-900 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700"
                title={isBakerActive ? "Switch to Cafe POS" : "Switch to B2B Supply"}
              >
                {isBakerActive ? <Coffee size={14} /> : <Truck size={14} />}
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1.5 bg-slate-900 text-white text-xs rounded-lg shadow-xl border border-slate-700 whitespace-nowrap z-[60] pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                  <span className="font-bold">
                    {isBakerActive ? "Switch to Cafe POS" : "Switch to B2B Supply"}
                  </span>
                </div>
              </button>
            )}
          </div>
        )}

        {/* Navigation Links Area - Completely Scroll-Free / Hidden Scrollbar */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden py-2 px-1.5 space-y-2 scrollbar-none pb-2 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          {renderDesktopNavCategories(isCollapsed)}
        </div>
        {/* Bottom Switcher: Compact view switch */}
        {onToggleGridView && (
          <div className="p-1 border-t border-slate-800/80 bg-slate-950/40 shrink-0">
            <button
              onClick={onToggleGridView}
              className={cn(
                "w-full flex items-center rounded-lg p-1.5 text-xs font-semibold transition-all border border-slate-800/80 hover:border-slate-700 hover:bg-slate-800/70 text-slate-300 hover:text-white",
                isCollapsed ? "justify-center" : "justify-between"
              )}
              title={isGridViewActive ? "Switch to PetPooja Command View" : "Move tiles to Main Grid"}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-md bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                  <LayoutDashboard size={12} />
                </div>
                {!isCollapsed && (
                  <span className="text-[11px] font-bold truncate">
                    {isGridViewActive ? "Command Feed" : "Tiles Grid"}
                  </span>
                )}
              </div>
              {!isCollapsed && <ChevronRight size={12} className="text-slate-400" />}
            </button>
          </div>
        )}

        {/* Desktop Admin Profile & Session Footer (Directly below Alerts) */}
        <div
          ref={profileMenuRef}
          className={cn(
            "border-t border-slate-800/80 bg-slate-950/80 shrink-0 relative transition-all duration-200",
            isCollapsed ? "py-2.5 px-2 flex justify-center" : "p-2"
          )}
        >
          {/* Floating Dropup / Flyout Menu */}
          {profileMenuOpen && (
            <div
              className={cn(
                "bg-[#0F172A] border border-slate-700/80 rounded-2xl shadow-2xl p-2 z-50 animate-in fade-in duration-150 backdrop-blur-xl",
                isCollapsed
                  ? "absolute left-full bottom-2 ml-3 w-64 zoom-in-95"
                  : "absolute bottom-full left-2 right-2 mb-2 slide-in-from-bottom-2"
              )}
            >
              {/* Popover Header */}
              <div className="px-2.5 py-2 border-b border-slate-800/80 mb-1">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-600 to-violet-600 text-white font-extrabold text-xs flex items-center justify-center shrink-0 shadow-xs">
                    {initial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white capitalize truncate">{displayName || userRoleTitle}</p>
                    <p className="text-[10px] text-slate-400 truncate">{displayUserIdentifier}</p>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span className={cn(
                    "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase border",
                    flags?.isAdmin
                      ? "bg-amber-500/15 text-amber-300 border-amber-400/30"
                      : flags?.isStockManager
                        ? "bg-purple-500/15 text-purple-300 border-purple-400/30"
                        : "bg-blue-500/15 text-blue-300 border-blue-400/30"
                  )}>
                    {flags?.isAdmin ? (
                      <>
                        <Shield size={10} className="text-amber-400" />
                        Store Admin
                      </>
                    ) : flags?.isStockManager ? (
                      <>
                        <Boxes size={10} className="text-purple-400" />
                        Stock Manager
                      </>
                    ) : (
                      <>
                        <User size={10} className="text-blue-400" />
                        Staff Member
                      </>
                    )}
                  </span>
                  <span className="text-[9.5px] text-slate-400 flex items-center gap-1 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Online
                  </span>
                </div>
              </div>

              {/* Popover Links */}
              <div className="space-y-0.5 py-0.5">
                {isAdmin ? (
                  <>
                    <Link
                      href="/profile"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:text-white rounded-xl hover:bg-slate-800/90 transition-colors"
                    >
                      <Shield size={15} className="text-emerald-400 shrink-0" />
                      <span>My Profile & Password</span>
                    </Link>

                    <Link
                      href={isBakerActive ? "/b2b/store" : "/admin/store"}
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:text-white rounded-xl hover:bg-slate-800/90 transition-colors"
                    >
                      <Store size={15} className="text-blue-400 shrink-0" />
                      <span>Business Profile</span>
                    </Link>

                    <Link
                      href={isBakerActive ? "/b2b/support" : "/admin/support"}
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:text-white rounded-xl hover:bg-slate-800/90 transition-colors"
                    >
                      <LifeBuoy size={15} className="text-amber-400 shrink-0" />
                      <span>Support & Issues Hub</span>
                    </Link>

                    {onboardingTour?.isEligibleAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onboardingTour.replayTour({ mode: "tour" });
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-blue-300 hover:text-white rounded-xl hover:bg-blue-500/15 transition-colors text-left cursor-pointer"
                      >
                        <Sparkles size={15} className="text-blue-400 shrink-0" />
                        <span>Replay Workspace Tour</span>
                      </button>
                    )}
                  </>
                ) : (
                  <Link
                    href="/mysalary"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:text-white rounded-xl hover:bg-slate-800/90 transition-colors"
                  >
                    <Wallet size={15} className="text-emerald-400 shrink-0" />
                    <span>My Salary & Stats</span>
                  </Link>
                )}
              </div>

              {/* Popover Sign Out */}
              <div className="pt-1 mt-1 border-t border-slate-800/80">
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-rose-400 hover:text-rose-300 rounded-xl hover:bg-rose-500/15 transition-colors text-left"
                >
                  <LogOut size={15} className="shrink-0" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}

          {/* Collapsed Mode Avatar Trigger */}
          {isCollapsed ? (
            <button
              onClick={() => setProfileMenuOpen(!profileMenuOpen)}
              className="relative w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-violet-600 text-white font-extrabold text-xs flex items-center justify-center shadow-xs hover:scale-105 hover:ring-2 hover:ring-blue-400 transition-all group"
              title={`${userRoleTitle}: ${displayName || "User"} (${userEmail}) - Click for options`}
              aria-label="User Account"
            >
              {initial}
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B132B] absolute -bottom-0.5 -right-0.5" />
            </button>
          ) : (
            /* Expanded Mode Profile Card Trigger */
            <div
              onClick={() => setProfileMenuOpen(!profileMenuOpen)}
              className="flex items-center justify-between p-2 rounded-xl bg-slate-900/80 hover:bg-slate-900 border border-slate-800/80 hover:border-slate-700/80 transition-all cursor-pointer group select-none shadow-xs"
              title={`${userRoleTitle} Account`}
            >
              <div className="flex items-center gap-2.5 min-w-0 pr-1">
                <div className="relative shrink-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-violet-600 text-white font-extrabold text-xs flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                    {initial}
                  </div>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#0B132B] absolute -bottom-0.5 -right-0.5" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold text-white capitalize truncate leading-tight group-hover:text-blue-300 transition-colors">
                      {displayName || userRoleTitle}
                    </p>
                    {!flags?.isAdmin && (
                      <span className={cn(
                        "px-1 py-0.2 rounded text-[8px] font-extrabold uppercase shrink-0 border",
                        flags?.isStockManager
                          ? "bg-purple-500/20 text-purple-300 border-purple-400/30"
                          : "bg-blue-500/20 text-blue-300 border-blue-400/30"
                      )}>
                        {flags?.isStockManager ? "Manager" : "Staff"}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 truncate leading-tight mt-0.5" title={userEmail}>
                    {displayUserIdentifier || (flags?.isAdmin ? "admin@countercub.com" : "staff@countercub.com")}
                  </p>
                </div>
              </div>

              <div className="flex items-center shrink-0">
                <div className={cn(
                  "w-6 h-6 rounded-lg text-slate-400 group-hover:text-white flex items-center justify-center transition-transform duration-200",
                  profileMenuOpen ? "rotate-180" : ""
                )}>
                  <ChevronUp size={14} />
                </div>
              </div>
            </div>
          )}
        </div>
        {/* Floating Full Navigation List Card on Hover (Collapsed Mode Only) */}
        {isCollapsed && isHoverExpanded && !profileMenuOpen && (
          <div className="fixed left-[68px] sm:left-[72px] top-16 bottom-4 z-50 flex flex-col justify-center pointer-events-none">
            <div className="relative pointer-events-auto">
              {/* Invisible hover bridge across the gap between icon rail and floating card */}
              <div className="absolute -left-3 inset-y-0 w-3" aria-hidden="true" />
              <div
                aria-label="Quick Navigation Menu"
                className="w-[230px] max-h-[calc(100vh-5rem)] overflow-y-auto scrollbar-none [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] rounded-2xl bg-[#0F172A]/95 backdrop-blur-xl border border-slate-700/80 shadow-[0_20px_50px_rgba(0,0,0,0.65),0_0_25px_rgba(37,99,235,0.18)] p-2.5 space-y-2 animate-in fade-in slide-in-from-left-2 duration-150"
              >
                {renderDesktopNavCategories(false)}
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Locked Feature Explanation Modal */}
      {lockedModalInfo.isOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setLockedModalInfo({ isOpen: false, type: "b2b" })}
          aria-modal="true"
          role="dialog"
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full border border-slate-200/90 shadow-2xl p-6 space-y-4 animate-in zoom-in-95 text-[#0F172A]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-200/60 flex items-center justify-center shrink-0">
                  <BoldFilledLock size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base text-[#0F172A] leading-tight truncate">
                    {lockedModalInfo.type === "cafe"
                      ? "Cafe POS & Retail Locked"
                      : "B2B Wholesale Locked"}
                  </h3>
                  <p className="text-[11px] font-medium text-[#64748B] mt-0.5 truncate">
                    {lockedModalInfo.type === "cafe"
                      ? "Store configured for B2B Supply"
                      : "Store configured for Cafe Retail POS"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setLockedModalInfo({ isOpen: false, type: "b2b" })}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 flex items-center justify-center font-bold cursor-pointer transition-colors shrink-0"
                aria-label="Close dialog"
              >
                <X size={16} />
              </button>
            </div>

            {/* Description */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 leading-relaxed space-y-2">
              {lockedModalInfo.type === "cafe" ? (
                <>
                  <p className="font-medium text-slate-700">
                    This business workspace is currently configured for <strong>B2B Supply &amp; Wholesale Dispatch</strong>.
                  </p>
                  <p className="text-slate-500">
                    To ensure maximum dispatch performance and zero memory bloat, retail POS counter billing, table management, and consumer receipts are locked.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-slate-700">
                    This business workspace is currently configured for <strong>Cafe Retail POS</strong>.
                  </p>
                  <p className="text-slate-500">
                    Wholesale dispatches, client account ledgers, returns adjustment, and bulk supply catalogs are locked for retail stores.
                  </p>
                </>
              )}
            </div>

            {/* Contact / Upgrade Notice */}
            <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-blue-50/80 border border-blue-100 text-xs text-blue-900 font-medium">
              <Shield size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <p className="leading-snug">
                Need access to both modules? Contact your Super Administrator from the CounterCub Command Center to enable dual-mode access.
              </p>
            </div>

            {/* Action Button */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setLockedModalInfo({ isOpen: false, type: "b2b" })}
                className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-xs font-bold text-white transition-all shadow-md shadow-blue-600/20 cursor-pointer text-center"
              >
                Understood, Return to Workspace
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
