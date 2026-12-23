"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabaseClient } from "@/lib/supabaseClient";
import { useUser } from "@/lib/hooks/useUser";
import { useProfile } from "@/lib/hooks/useProfile";
import { useTenant } from "@/lib/context/TenantContext";
import { useUnreadNotificationsCount } from "@/lib/hooks/useUnreadNotificationsCount";
import { resolveCanonicalHostname } from "@/lib/tenant/hostnameResolver";
import { cn } from "@/lib/utils/cn";
import {
  Home, CalendarCheck2, CalendarDays, Coffee, Shield, ShieldCheck, Lock, KeyRound,
  User, LogOut, ChevronDown, Bell, Wallet, TrendingUp, Globe, Sparkles, Store, LifeBuoy, Bug, FileText, Boxes, Banknote, PanelLeftOpen, Menu, Megaphone
} from "lucide-react";
import RaiseIssueModal from "@/components/support/RaiseIssueModal";
import { CounterCubMark } from "@/components/ui/SeyalLogo";

interface NavbarProps {
  isSidebarCollapsed?: boolean;
  onToggleMobileMenu?: () => void;
}

export default function Navbar({
  isSidebarCollapsed,
  onToggleMobileMenu,
}: NavbarProps = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading } = useUser();
  const { flags } = useProfile();
  const { business, isModuleEnabled } = useTenant();
  const { unreadCount } = useUnreadNotificationsCount();

  const [userEmail, setUserEmail] = useState<string | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Persistence & Auth Logic
  useEffect(() => {
    try {
      const cached = typeof window !== 'undefined' ? localStorage.getItem('bftone_display_email') : null;
      if (cached) setUserEmail(cached);
    } catch { }
  }, []);

  function getTargetLoginUrl(): string {
    if (typeof window === "undefined") return "/login";
    const resolved = resolveCanonicalHostname(window.location.host);
    if (resolved?.kind === "platform_admin" || pathname.startsWith("/super-admin")) {
      return "/super-admin-login";
    }
    return "/login";
  }

  useEffect(() => {
    if (user) {
      setUserEmail(user.email);
      try { localStorage.setItem('bftone_display_email', user.email!); } catch { }
    } else if (!loading) {
      setUserEmail(undefined);
      try { localStorage.removeItem('bftone_display_email'); } catch { }
      const isPublicAuthPage = pathname === "/login" || pathname.startsWith("/super-admin/login");
      if (!isPublicAuthPage) {
        try { router.replace(getTargetLoginUrl()); } catch { }
      }
    }
  }, [user, loading, pathname, router]);

  // Click Outside Dropdown
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Hide on login and password setup pages
  if (
    pathname === "/login" ||
    pathname === "/set-password" ||
    pathname === "/reset-password" ||
    pathname === "/super-admin/login"
  ) return null;

  const hostKind =
    typeof window !== "undefined"
      ? resolveCanonicalHostname(window.location.host)?.kind
      : null;
  const isSuperAdminView =
    hostKind === "platform_admin" || pathname.startsWith("/super-admin");

  const isAdmin = Boolean(
    flags?.isAdmin ||
    flags?.isSuperAdmin ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/super-admin")
  );

  const displayName = isSuperAdminView
    ? userEmail || "support@countercub.com"
    : isAdmin
      ? "Admin"
      : userEmail
        ? userEmail.split("@")[0]
        : null;
  const initial = isSuperAdminView
    ? "S"
    : isAdmin
      ? "A"
      : displayName
        ? displayName[0].toUpperCase()
        : "?";

  // Standard Desktop / Mobile Navigation Links
  const allLinks = isSuperAdminView
    ? [
      { href: "/super-admin", label: "Super Admin Hub", icon: Globe },
    ]
    : [
      { href: "/", label: isAdmin ? "Dashboard" : "Employee Hub", icon: Home },
      ...(isAdmin || flags?.isStockManager || isModuleEnabled("stock")
        ? [{ href: "/inventory", label: "Inventory", icon: Boxes }]
        : []),
      ...(isAdmin
        ? [
          ...(isModuleEnabled("invoices") ? [{ href: "/invoices", label: "Invoices", icon: FileText }] : []),
          ...(isModuleEnabled("timesheet") ? [{ href: "/admin/fill-timesheet", label: "Manual Timesheet Entry", icon: CalendarCheck2 }] : [])
        ]
        : (isModuleEnabled("timesheet") ? [{ href: "/timesheet", label: "Timesheets", icon: CalendarCheck2 }] : [])),
      ...(isAdmin || isModuleEnabled("sales")
        ? [{ href: "/daily-sales", label: "Daily Sales", icon: TrendingUp }]
        : []),
      { href: "/notice-board", label: "Notice Board", icon: Megaphone },
      { href: "/calendar", label: "Calendar", icon: CalendarDays },
      ...(isAdmin
        ? [{ href: "/admin", label: "Admin Panel", icon: Shield }]
        : isModuleEnabled("salary") ? [{ href: "/mysalary", label: "My Salary", icon: Wallet }] : []),
    ];

  // Focus Mode Links for fast-paced Cashier/Billing screen
  const focusLinks = [
    { href: "/", label: "Home", icon: Home },
    { href: "/billing", label: "Billing / POS", icon: Coffee },
  ];

  const isFocusMode = pathname.startsWith("/billing") && isModuleEnabled("billing");
  const visibleLinks = isFocusMode ? focusLinks : allLinks;

  async function handleLogout() {
    setMenuOpen(false);
    const targetUrl = getTargetLoginUrl();
    const { performClientLogout } = await import("@/lib/auth/clientLogout");
    await performClientLogout(targetUrl, { currentTenantId: business?.id });
  }

  return (
    <>
      {/* Top Desktop Navigation Bar */}
      <nav className={cn(
        "sticky top-0 z-50 transition-all duration-300 backdrop-blur-xl",
        isSuperAdminView
          ? "bg-[#0B132B]/95 border-b border-slate-800 text-white shadow-sm"
          : "bg-white/95 border-b border-slate-200/80 text-slate-900 shadow-xs"
      )}>
        <div className={cn("px-3 sm:px-6 lg:px-8", flags?.isAdmin && !isSuperAdminView ? "w-full" : "max-w-[1600px] mx-auto")}>
          <div className={cn(
            "flex items-center",
            isSuperAdminView ? "h-14" : "h-[68px] sm:h-20",
            isFocusMode ? "justify-center" : "justify-between"
          )}>

            {/* Left: Brand Identity & Connected Store Pill */}
            {!isFocusMode && (
              <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
                {flags?.isAdmin && !isSuperAdminView ? (
                  <>
                    {/* Mobile Admin Brand & Menu Trigger (< md) */}
                    <div className="flex md:hidden items-center gap-2.5 min-w-0">
                      <button
                        onClick={onToggleMobileMenu}
                        className="w-10 h-10 -ml-1 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-[#0F172A] flex items-center justify-center transition-all border border-slate-200/80 shadow-2xs shrink-0"
                        title="Open Admin Menu"
                        aria-label="Open Admin Menu"
                      >
                        <PanelLeftOpen size={18} className="text-[#2563EB]" />
                      </button>

                      <Link href="/" className="flex items-center gap-1.5 group shrink-0">
                        <span className="font-extrabold text-lg tracking-tight leading-none text-[#0F172A] group-hover:text-[#2563EB] transition-colors">
                          Counter<span className="text-[#2563EB]">Cub</span>
                        </span>
                      </Link>
                    </div>

                    {/* Desktop Admin Brand (>= md): When collapsed, display CounterCub.
                       Store name is prominently kept inside the sidenavbar. */}
                    {isSidebarCollapsed ? (
                      <div className="hidden md:flex items-center gap-2.5 sm:gap-3.5 min-w-0 animate-in fade-in duration-200">
                        <Link
                          href="/"
                          className="flex items-center gap-2 group shrink-0 transition-opacity duration-200"
                          title="CounterCub Admin Dashboard"
                        >
                          <CounterCubMark size={18} className="text-[#2563EB]" />
                          <span className="font-extrabold text-lg sm:text-xl tracking-tight leading-none">
                            <span className="text-[#0F172A] group-hover:text-[#2563EB] transition-colors">Counter</span>
                            <span className="text-[#2563EB]">Cub</span>
                          </span>
                        </Link>
                      </div>
                    ) : null}
                  </>
                ) : (
                  /* Staff & Super Admin: Standard Full Brand */
                  <Link
                    href={isSuperAdminView ? "/super-admin" : "/"}
                    className="flex items-center gap-2 group shrink-0"
                  >
                    <CounterCubMark size={18} className={isSuperAdminView ? "text-[#3B82F6] shrink-0" : "hidden md:block text-[#2563EB]"} />
                    <div className="flex flex-col justify-center min-w-0">
                      <span className="font-extrabold text-lg sm:text-xl tracking-tight leading-none">
                        {isSuperAdminView ? (
                          <span className="text-white group-hover:text-blue-400">Counter<span className="text-[#3B82F6]">Cub</span></span>
                        ) : (
                          <span>
                            <span className="text-[#0F172A]">Counter</span>
                            <span className="text-[#2563EB]">Cub</span>
                          </span>
                        )}
                      </span>

                      {/* Mobile: Connected Store Pill Badge underneath CounterCub (hidden on Super Admin to keep single-row h-14 header crisp) */}
                      {!isSuperAdminView && business?.name ? (
                        <div className="sm:hidden mt-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-[#EFF6FF] text-[#1E40AF] border border-[#BFDBFE] shadow-2xs max-w-[190px] xs:max-w-[240px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse shrink-0" />
                          <Store size={11} className="text-[#2563EB] shrink-0" />
                          <span className="truncate">{business.name}</span>
                        </div>
                      ) : null}
                    </div>
                  </Link>
                )}

                {/* Desktop: Connected Store Pill Badge (Next to Brand for super admin or staff) */}
                {(!flags?.isAdmin || isSuperAdminView) && (
                  isSuperAdminView ? (
                    <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-blue-950 text-blue-200 border border-blue-800 shadow-xs">
                      <Globe size={13} className="text-blue-400 animate-spin-slow" />
                      <span>Super Admin Platform</span>
                    </span>
                  ) : business?.name ? (
                    <span
                      className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-[#EFF6FF] text-[#1E40AF] border border-[#BFDBFE] shadow-xs max-w-[260px] truncate"
                      title={business.name}
                    >
                      <span className="w-2 h-2 rounded-full bg-[#2563EB] animate-pulse shrink-0" />
                      <Store size={13} className="text-[#2563EB] shrink-0" />
                      <span className="truncate font-semibold">{business.name}</span>
                    </span>
                  ) : null
                )}
              </div>
            )}

            {/* Middle: Desktop Nav Tabs - Hidden for Admin & Super Admin */}
            {!flags?.isAdmin && !isSuperAdminView && (
              <div className={cn("flex items-center space-x-1 sm:space-x-1.5", !isFocusMode && "hidden md:flex")}>
                {visibleLinks.map((link) => {
                  const isActive = pathname === link.href;
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={cn(
                        "px-3.5 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 transition-all duration-150",
                        isSuperAdminView
                          ? isActive
                            ? "bg-[#2563EB] text-white shadow-xs"
                            : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
                          : isActive
                            ? "bg-[#2563EB] text-white shadow-xs"
                            : "text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A]"
                      )}
                    >
                      <link.icon size={16} className={isActive ? "text-white" : "text-[#64748B]"} />
                      <span>{link.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}

            {/* Right: Actions, Notifications & User Profile */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              {!isFocusMode && (
                <>
                  {/* Super Admin AAL2 Posture Badge & Quick Session Lock */}
                  {isSuperAdminView ? (
                    <div className="flex items-center gap-2">
                      <span
                        className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold"
                        title="Authenticated with 2FA Authenticator Assurance Level 2"
                      >
                        <ShieldCheck size={13} className="text-emerald-400 shrink-0" />
                        <span>2FA · AAL2</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="h-9 w-9 sm:w-auto sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                        title="Immediately lock Super Admin session"
                        aria-label="Lock session"
                      >
                        <Lock size={14} className="text-amber-400 shrink-0" />
                        <span className="hidden sm:inline">Lock</span>
                      </button>
                    </div>
                  ) : (
                    /* Notification Bell (Only for store / cafe mode, hidden for B2B Supply) */
                    !pathname?.startsWith("/b2b") && !pathname?.startsWith("/baker") && (
                      <Link
                        href="/notifications"
                        className="relative p-2 rounded-lg border transition-all text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 border-[#E2E8F0]"
                        title={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : "Notifications"}
                        aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : "Notifications"}
                      >
                        <Bell size={18} />
                        {unreadCount > 0 ? (
                          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white text-[10px] font-black rounded-full flex items-center justify-center ring-2 ring-white shadow-xs animate-in zoom-in-75">
                            {unreadCount > 9 ? "9+" : unreadCount}
                          </span>
                        ) : (
                          <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-slate-300 rounded-full" />
                        )}
                      </Link>
                    )
                  )}

                  {/* Support & Issues Hub strictly for Client Store Admins */}
                  {flags?.isAdmin && !flags?.isSuperAdmin && (
                    <button
                      onClick={() => setIssueModalOpen(true)}
                      className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1E40AF] border border-[#BFDBFE] text-xs font-semibold transition-all shadow-xs active:scale-95"
                      title="View raised issues or report a new bug to CounterCub"
                      aria-label="Support and Issues"
                    >
                      <LifeBuoy size={14} className="text-[#2563EB]" />
                      <span className="hidden md:inline">Support & Issues</span>
                    </button>
                  )}

                  {/* User Menu Trigger */}
                  <div className="relative" ref={menuRef}>
                    <button
                      onClick={() => setMenuOpen(!menuOpen)}
                      aria-label="User account menu"
                      aria-expanded={menuOpen}
                      className={cn(
                        "flex items-center gap-1.5 sm:gap-2 rounded-lg border transition-all focus:outline-none focus:ring-2",
                        isSuperAdminView
                          ? "h-9 px-1.5 sm:pl-3 sm:pr-2 border-slate-700 bg-slate-800/80 hover:bg-slate-800 focus:ring-blue-500/20"
                          : "p-1.5 sm:pl-3 border-[#E2E8F0] bg-white hover:bg-slate-50 focus:ring-[#2563EB]/20"
                      )}
                    >
                      <span className={cn(
                        "text-xs font-bold leading-tight truncate hidden sm:block",
                        isSuperAdminView
                          ? "text-white max-w-[190px] font-mono font-semibold"
                          : "text-[#0F172A] max-w-[120px] capitalize"
                      )}>
                        {displayName || "Guest"}
                      </span>

                      <div className={cn(
                        "rounded-md bg-[#2563EB] text-white flex items-center justify-center text-xs font-extrabold shadow-xs shrink-0",
                        isSuperAdminView ? "w-6 h-6 sm:w-7 sm:h-7" : "w-8 h-8 rounded-lg"
                      )}>
                        {initial}
                      </div>
                      <ChevronDown size={14} className={isSuperAdminView ? "text-slate-400 shrink-0" : "text-[#64748B] mr-1"} />
                    </button>

                    {/* Dropdown Menu */}
                    {menuOpen && (
                      <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-[#E2E8F0] p-1.5 animate-in fade-in zoom-in-95 duration-150 origin-top-right z-50">
                        <div className="px-3.5 py-3 border-b border-slate-100">
                          <p className={cn(
                            "text-sm font-bold text-[#0F172A] truncate",
                            !isSuperAdminView && "capitalize"
                          )}>
                            {isSuperAdminView ? "Platform Owner" : displayName}
                          </p>
                          <p className="text-xs text-[#64748B] truncate font-mono">{userEmail}</p>
                          {flags?.isSuperAdmin && (
                            <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold">
                              <Lock size={10} className="shrink-0" />
                              <span>Locked Email Identity</span>
                            </div>
                          )}

                          {business?.name && !flags?.isSuperAdmin && (
                            <div className="mt-2 flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EFF6FF] text-[#1E40AF] border border-[#BFDBFE] text-xs font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse shrink-0" />
                              <Store size={12} className="text-[#2563EB] shrink-0" />
                              <span className="truncate">{business.name}</span>
                            </div>
                          )}

                          <div className="mt-2">
                            <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700">
                              {flags?.isSuperAdmin ? "👑 Platform Super Admin" : flags?.isAdmin ? "🛡️ Store Admin" : "👤 Staff Member"}
                            </span>
                          </div>
                        </div>

                        <div className="py-1 space-y-0.5">
                          {!flags?.isSuperAdmin && (
                            <Link
                              href="/profile"
                              className="flex items-center gap-2.5 px-3 py-2 text-sm text-[#0F172A] font-medium rounded-lg hover:bg-slate-100 transition-colors"
                              onClick={() => setMenuOpen(false)}
                            >
                              <User size={16} className="text-[#64748B]" />
                              <span>My Profile</span>
                            </Link>
                          )}

                          {flags?.isAdmin && !flags?.isSuperAdmin && (
                            <button
                              onClick={() => {
                                setMenuOpen(false);
                                setIssueModalOpen(true);
                              }}
                              className="w-full text-left flex items-center gap-2.5 px-3 py-2 text-sm text-[#2563EB] font-semibold rounded-lg hover:bg-[#EFF6FF] transition-colors"
                            >
                              <LifeBuoy size={16} className="text-[#2563EB]" />
                              <span>Support & Issues</span>
                            </button>
                          )}

                          {flags?.isSuperAdmin && (
                            <>
                              <Link
                                href="/super-admin"
                                className="flex items-center gap-2.5 px-3 py-2 text-sm text-[#2563EB] font-semibold rounded-lg hover:bg-[#EFF6FF] transition-colors"
                                onClick={() => setMenuOpen(false)}
                              >
                                <Globe size={16} className="text-[#2563EB]" />
                                <span>Super Admin Hub</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpen(false);
                                  window.dispatchEvent(new CustomEvent("superadmin:open-change-password"));
                                }}
                                className="w-full text-left flex items-center gap-2.5 px-3 py-2 text-sm text-[#0F172A] font-medium rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <KeyRound size={16} className="text-emerald-600" />
                                <span>Change Password</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpen(false);
                                  window.dispatchEvent(new CustomEvent("superadmin:open-manage-2fa"));
                                }}
                                className="w-full text-left flex items-center gap-2.5 px-3 py-2 text-sm text-[#0F172A] font-medium rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <Shield size={16} className="text-emerald-600" />
                                <span>Manage 2FA</span>
                              </button>
                            </>
                          )}
                        </div>

                        <div className="pt-1 border-t border-slate-100">
                          <button
                            onClick={handleLogout}
                            className="w-full text-left flex items-center gap-2.5 px-3 py-2 text-sm text-[#DC2626] font-medium rounded-lg hover:bg-[#FEF2F2] transition-colors"
                          >
                            <LogOut size={16} />
                            <span>Sign out</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </nav>

      {/* Raise Issue / Support Ticket Modal */}
      <RaiseIssueModal isOpen={issueModalOpen} onClose={() => setIssueModalOpen(false)} />

      {/* Modern Mobile Bottom Navigation Bar - Only for regular staff (hidden on Super Admin single-page hub) */}
      {!isFocusMode && !flags?.isAdmin && !isSuperAdminView && (
        <div className={cn(
          "md:hidden fixed bottom-0 left-0 right-0 z-50 backdrop-blur-xl border-t shadow-md pb-[env(safe-area-inset-bottom)]",
          isSuperAdminView
            ? "bg-slate-950/95 border-slate-800"
            : "bg-white/95 border-[#E2E8F0]"
        )}>
          <div className="flex items-center justify-around h-16 px-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {allLinks.map((link) => {
              const isActive = pathname === link.href;
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "relative flex flex-col items-center justify-center flex-1 min-w-[60px] h-full px-1 py-1 transition-all",
                    isActive
                      ? "text-[#2563EB]"
                      : isSuperAdminView
                        ? "text-slate-400 hover:text-white"
                        : "text-[#64748B] hover:text-[#0F172A]"
                  )}
                >
                  <div className={cn(
                    "p-1.5 rounded-lg transition-all duration-200",
                    isActive
                      ? isSuperAdminView ? "bg-[#2563EB]/20 scale-105" : "bg-[#EFF6FF] scale-105"
                      : "bg-transparent"
                  )}>
                    <Icon size={20} className={isActive ? "stroke-[2.5]" : "stroke-[1.75]"} />
                  </div>
                  <span className={cn(
                    "text-[10px] tracking-tight mt-0.5 whitespace-nowrap truncate max-w-full",
                    isActive
                      ? isSuperAdminView ? "font-bold text-blue-400" : "font-bold text-[#2563EB]"
                      : isSuperAdminView ? "font-medium text-slate-400" : "font-medium text-[#64748B]"
                  )}>
                    {link.label}
                  </span>
                  {isActive && (
                    <span className="w-1 h-1 rounded-full bg-[#2563EB] absolute bottom-1.5" />
                  )}
                </Link>
              );
            })}

            {!isSuperAdminView && (
              <Link
                href="/profile"
                className={cn(
                  "relative flex flex-col items-center justify-center flex-1 min-w-[60px] h-full px-1 py-1 transition-all",
                  pathname === "/profile" ? "text-[#2563EB]" : "text-[#64748B] hover:text-[#0F172A]"
                )}
              >
                <div className={cn(
                  "p-1.5 rounded-lg transition-all duration-200",
                  pathname === "/profile" ? "bg-[#EFF6FF] scale-105" : "bg-transparent"
                )}>
                  <User size={20} className={pathname === "/profile" ? "stroke-[2.5]" : "stroke-[1.75]"} />
                </div>
                <span className={cn(
                  "text-[10px] tracking-tight mt-0.5 whitespace-nowrap truncate max-w-full",
                  pathname === "/profile" ? "font-bold text-[#2563EB]" : "font-medium text-[#64748B]"
                )}>
                  Profile
                </span>
                {pathname === "/profile" && (
                  <span className="w-1 h-1 rounded-full bg-[#2563EB] absolute bottom-1.5" />
                )}
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  );
}
