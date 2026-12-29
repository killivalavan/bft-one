"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { motion, AnimatePresence } from "motion/react";
import "./CounterCubLandingPage.css";
import {
  LandingFeatureScenes,
  HeroModeWorkspace,
  ModePosMiniPreview,
  ModeCityMiniPreview,
  ModeB2cMiniPreview,
} from "./LandingFeatureScenes";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  CloudOff,
  Coffee,
  Gauge,
  Globe,
  Loader2,
  MapPin,
  Mail,
  Menu,
  Package,
  Pill,
  Receipt,
  ShieldCheck,
  Smartphone,
  Store,
  Truck,
  Users,
  X,
  Zap,
} from "lucide-react";
import { validateTenantSlug } from "@/lib/utils/slugValidator";
import { getPlatformAdminUrl, getTenantUrl } from "@/lib/tenant/hostUrls";
import { CounterCubMark } from "@/components/ui/SeyalLogo";

export type LandingFaqItem = {
  question: string;
  answer: string;
};

type Partner = {
  name: string;
  category?: string;
  /** Use a transparent SVG/PNG logo in /public/partners, e.g. /partners/acme.svg */
  logoUrl?: string;
  websiteUrl?: string;
};

type CounterCubLandingPageProps = {
  /** Platform login URL. Defaults to the CounterCub app subdomain. */
  platformUrl?: string;
  /** Optional signup/onboarding URL. Defaults to the platform URL. */
  signupUrl?: string;
  /** Actual approved partner names/logos. Keep empty until verified partner details are ready. */
  partners?: Partner[];
  /** FAQ items passed from app/site/page.tsx to stay synced with FAQPage JSON-LD. */
  faqs?: LandingFaqItem[];
};

type HeroPreviewModeId = "cafe" | "pharmacy" | "b2b" | "b2c";
type FeatureTabId = "pos" | "stock" | "payroll" | "b2b" | "b2c";
type PricingCurrencyCode = "INR" | "USD" | "AED" | "GBP" | "EUR";

const ROTATING_PROBLEMS = [
  "handwritten paper bills?",
  "slow counter queues?",
  "rush-hour order chaos?",
  "WhatsApp order confusion?",
  "scattered Excel sheets?",
];

const HERO_PREVIEW_MODES: Record<
  HeroPreviewModeId,
  {
    id: HeroPreviewModeId;
    tabLabel: string;
    storeLabel: string;
  }
> = {
  cafe: {
    id: "cafe",
    tabLabel: "Cafe POS",
    storeLabel: "Brew & Bean Cafe",
  },
  pharmacy: {
    id: "pharmacy",
    tabLabel: "Pharmacy",
    storeLabel: "CarePlus Pharmacy",
  },
  b2b: {
    id: "b2b",
    tabLabel: "B2B Wholesale",
    storeLabel: "Royal Wholesale Hub",
  },
  b2c: {
    id: "b2c",
    tabLabel: "B2C Delivery",
    storeLabel: "AquaPure 20L & Tiffins",
  },
};

const INDUSTRIES = [
  { id: "cafes", name: "Cafes, Tea Shops & QSR" },
  { id: "pharmacy", name: "Pharmacies & Medical Stores" },
  { id: "supermarket", name: "Supermarkets & Kirana" },
  { id: "retail", name: "Apparel, Electronics & Retail" },
  { id: "bakery", name: "Bakeries, Sweet Shops & Kitchens" },
  { id: "b2b", name: "B2B Wholesale & Distributors" },
  { id: "b2c", name: "Water Cans, Home Food & Daily B2C" },
];

const FEATURE_TABS: {
  id: FeatureTabId;
  label: string;
  eyebrow: string;
  title: string;
  summary: string;
  bullets: string[];
}[] = [
  {
    id: "pos",
    label: "POS & GST",
    eyebrow: "01 / ALL-IN-ONE POS & TAX BILLING",
    title: "Speed through any counter queue.",
    summary:
      "Bill walk-ins, hold orders, generate GSTIN invoices with UPI QR, and share receipts on WhatsApp in 1 click.",
    bullets: [
      "3-tap counter POS for cafes, pharmacies, supermarkets & retail",
      "Official GST/tax PDF invoices with your digital signature",
      "Instant WhatsApp digital bill & UPI payment link sharing",
    ],
  },
  {
    id: "stock",
    label: "Stock & AI",
    eyebrow: "02 / INVENTORY, RECIPES & AI ADVISOR",
    title: "Control stock and catch price spikes early.",
    summary:
      "Track SKUs, kitchen recipes, and supplier POs in real time. Import Excel/CSV catalogs via AI Smart Import with 1-click rollback.",
    bullets: [
      "Automatic recipe & raw material deduction on every bill",
      "AI Expense Advisor flags supplier price inflation automatically",
      "AI Smart Import maps Excel/CSV sheets with 1-click rollback",
    ],
  },
  {
    id: "payroll",
    label: "GPS Payroll",
    eyebrow: "03 / GPS GEOFENCED ATTENDANCE & PAYROLL",
    title: "Verified shifts and 1-click salary days.",
    summary:
      "Staff punch in only inside your store's GPS radius. Attendance flows directly into timesheets, deductions, and WhatsApp PDF payslips.",
    bullets: [
      "GPS geofence check-in verification at your shop location",
      "Automated salary, advance & deduction settlement",
      "Employee Hub timeline + 1-click WhatsApp PDF payslips",
    ],
  },
  {
    id: "b2b",
    label: "B2B & 3D City",
    eyebrow: "04 / B2B WHOLESALE DISPATCH & LEDGERS",
    title: "Scale wholesale accounts without spreadsheets.",
    summary:
      "Manage daily route dispatches, helper logs, client credit balances, and combined PDF statements — plus live 3D Business City monitoring.",
    bullets: [
      "Route dispatches, helper tracking & WhatsApp dispatch notes",
      "Automated monthly PDF ledgers & pending balance alerts",
      "Interactive Three.js 3D Business City command view",
    ],
  },
  {
    id: "b2c",
    label: "B2C Mobile",
    eyebrow: "05 / SMARTPHONE-FIRST B2C DELIVERY",
    title: "Run daily delivery rounds from your phone.",
    summary:
      "Built for water can suppliers, tiffin services & milk delivery — mark apartment drops in 1 tap, track empty cans, and collect UPI dues.",
    bullets: [
      "1-tap morning route checklist grouped by apartment or area",
      "Automatic empty water can / steel tiffin return ledger",
      "Prepaid advance wallets, monthly dues & 1-tap WhatsApp UPI",
    ],
  },
];

const PLANS = [
  {
    name: "Free",
    inrPrice: 0,
    description: "Free Forever — start POS & B2B billing at zero monthly cost.",
    features: [
      "Up to 5 active products",
      "1 store admin account",
      "POS, GST & PDF billing",
      "Offline-ready PWA",
    ],
    cta: "Claim Free Dashboard",
    featured: false,
  },
  {
    name: "Basic",
    inrPrice: 199,
    description: "For single-counter cafes, pharmacies & shops.",
    features: [
      "Up to 20 active products",
      "Up to 5 employee seats",
      "GPS attendance & payroll",
      "Standard support",
    ],
    cta: "Choose Basic",
    featured: false,
  },
  {
    name: "Pro",
    inrPrice: 299,
    description: "Full power for busy retail, F&B & wholesale teams.",
    features: [
      "Up to 250 active products",
      "Up to 25 employee seats",
      "AI Advisor & Smart Import",
      "Standard support",
    ],
    cta: "Choose Pro",
    featured: true,
  },
  {
    name: "Business",
    inrPrice: 499,
    description: "Unlimited catalog scale for multi-team operations.",
    features: [
      "Unlimited active products",
      "Up to 50 employee seats",
      "Cafe + B2B + 3D City",
      "Priority support",
    ],
    cta: "Choose Business",
    featured: false,
  },
];

const PRICING_CURRENCIES: {
  code: PricingCurrencyCode;
  region: string;
  label: string;
  symbol: string;
  rateFromInr: number;
}[] = [
  { code: "INR", region: "India", label: "India (INR ₹)", symbol: "₹", rateFromInr: 1 },
  { code: "USD", region: "Global", label: "Global (USD $)", symbol: "$", rateFromInr: 1 / 84 },
  { code: "AED", region: "UAE / GCC", label: "UAE (AED د.إ)", symbol: "AED ", rateFromInr: 1 / 23 },
  { code: "GBP", region: "United Kingdom", label: "UK (GBP £)", symbol: "£", rateFromInr: 1 / 106 },
  { code: "EUR", region: "Europe", label: "Europe (EUR €)", symbol: "€", rateFromInr: 1 / 91 },
];

function detectVisitorCurrency(): { code: PricingCurrencyCode; regionLabel: string } {
  if (typeof window === "undefined") {
    return { code: "INR", regionLabel: "India" };
  }
  const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || "").toLowerCase();
  const langs = (navigator.languages || [navigator.language || ""]).map((l) => l.toLowerCase());

  if (tz.includes("kolkata") || tz.includes("calcutta") || langs.some((l) => l === "en-in" || l.endsWith("-in"))) {
    return { code: "INR", regionLabel: "India" };
  }
  if (
    tz.includes("dubai") ||
    tz.includes("abu_dhabi") ||
    tz.includes("muscat") ||
    tz.includes("riyadh") ||
    tz.includes("qatar") ||
    tz.includes("kuwait") ||
    tz.includes("bahrain") ||
    langs.some((l) => l.endsWith("-ae"))
  ) {
    return { code: "AED", regionLabel: "UAE / GCC" };
  }
  if (tz.includes("london") || tz.includes("belfast") || langs.some((l) => l === "en-gb")) {
    return { code: "GBP", regionLabel: "United Kingdom" };
  }
  if (tz.startsWith("europe/")) {
    return { code: "EUR", regionLabel: "Europe" };
  }
  if (tz.startsWith("america/")) {
    return { code: "USD", regionLabel: "United States" };
  }
  return { code: "USD", regionLabel: "Global" };
}

const DEFAULT_FAQS: LandingFaqItem[] = [
  {
    question: "Is CounterCub POS & B2B Billing Dashboard really free forever?",
    answer:
      "Yes. Our Free Forever plan is ₹0/month with up to 5 active products, 1 store admin, POS & PDF billing, and offline PWA support — no credit card and no expiry.",
  },
  {
    question: "Which businesses can use CounterCub?",
    answer:
      "Cafes, tea shops, bakeries, pharmacies, supermarkets, retail stores, B2B wholesale distributors, and mobile-first B2C vendors like water can or tiffin delivery.",
  },
  {
    question: "Can I generate GST invoices and send bills on WhatsApp?",
    answer:
      "Yes. Create counter POS bills and official GST/tax invoices with your store GSTIN, UPI QR, and digital signature, then share PDFs on WhatsApp in 1 click.",
  },
  {
    question: "Does CounterCub work offline when the internet drops?",
    answer:
      "Yes. CounterCub is an offline-first PWA backed by IndexedDB, so billing continues during outages and syncs automatically once connectivity returns.",
  },
];

const INFRA_CURRENCY_CHIPS = ["₹ INR", "$ USD", "AED", "£ GBP", "€ EUR", "+31 more"];

const PLATFORM_STATS = [
  { value: "₹0/mo", label: "Free Forever Plan", sub: "Up to 5 products · No card" },
  { value: "36+", label: "Global Currencies", sub: "India GST & UPI + Worldwide" },
  { value: "7+", label: "Business Verticals", sub: "POS, Wholesale & B2C Routes" },
  { value: "100%", label: "Offline-First PWA", sub: "Auto-syncs when online" },
];

function formatPlanPrice(inrPrice: number, currencyCode: PricingCurrencyCode): string {
  const cfg = PRICING_CURRENCIES.find((c) => c.code === currencyCode) || PRICING_CURRENCIES[0];
  if (inrPrice === 0) return `${cfg.symbol}0`;
  if (cfg.code === "INR") return `₹${inrPrice}`;
  const converted = Math.max(1, Math.round(inrPrice * cfg.rateFromInr));
  return `~${cfg.symbol}${converted}`;
}

function CubPawIcon({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <CounterCubMark size={size} className={className} />;
}

const PAW_STEPS = [
  { left: "4%", top: "68%", rot: "42deg", size: 22, delay: "0s" },
  { left: "23%", top: "40%", rot: "54deg", size: 23, delay: "0.25s" },
  { left: "44%", top: "52%", rot: "38deg", size: 24, delay: "0.5s" },
  { left: "64%", top: "22%", rot: "50deg", size: 25, delay: "0.75s" },
  { left: "83%", top: "8%", rot: "34deg", size: 26, delay: "1s" },
];

function CubPawTrail({
  className = "",
  variant = "blue",
}: {
  className?: string;
  variant?: "blue" | "light";
}) {
  return (
    <div
      className={`cc-paw-trail${variant === "light" ? " cc-paw-light" : ""} ${className}`}
      aria-hidden="true"
    >
      {PAW_STEPS.map((step, index) => (
        <span
          key={index}
          className="cc-paw-step"
          style={{
            left: step.left,
            top: step.top,
            transform: `rotate(${step.rot})`,
            animationDelay: step.delay,
          }}
        >
          <CubPawIcon size={step.size} />
        </span>
      ))}
    </div>
  );
}

function Logo() {
  return (
    <a href="#top" className="cc-brand" aria-label="CounterCub home">
      <span className="cc-brand-mark">
        <CounterCubMark size={20} />
      </span>
      <span>
        Counter<span className="cc-brand-cub">Cub</span>
      </span>
    </a>
  );
}

function DashboardPreview() {
  const [activeMode, setActiveMode] = useState<HeroPreviewModeId>("cafe");
  const mode = HERO_PREVIEW_MODES[activeMode];

  return (
    <div className="cc-dashboard-shell" aria-label="Interactive CounterCub dashboard preview">
      <div className="cc-preview-tabs" role="tablist" aria-label="Switch dashboard preview mode">
        {(Object.keys(HERO_PREVIEW_MODES) as HeroPreviewModeId[]).map((key) => {
          const item = HERO_PREVIEW_MODES[key];
          const isSelected = activeMode === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveMode(key)}
              className={`cc-preview-tab${isSelected ? " cc-preview-tab-active" : ""}`}
            >
              {key === "cafe" && <Coffee size={12} />}
              {key === "pharmacy" && <Pill size={12} />}
              {key === "b2b" && <Truck size={12} />}
              {key === "b2c" && <Smartphone size={12} />}
              <span>{item.tabLabel}</span>
            </button>
          );
        })}
      </div>

      <div className="cc-window-bar">
        <div className="cc-window-dots">
          <i />
          <i />
          <i />
        </div>
        <div className="cc-window-address">
          <ShieldCheck size={12} /> yourstore.countercub.com
        </div>
        <div className="cc-window-right">
          <span className="cc-window-free-pill">FREE FOREVER · ₹0/mo</span>
          <div className="cc-window-avatar" title="CounterCub">
            <CounterCubMark size={12} />
          </div>
        </div>
      </div>

      <div className="cc-dashboard">
        <aside className="cc-dash-sidebar">
          <div className="cc-dash-brand">
            <span className="cc-mini-mark">C</span>
            <span>CounterCub</span>
          </div>
          <div className="cc-dash-store">
            <Store size={12} /> <span className="cc-truncate">{mode.storeLabel}</span>{" "}
            <ChevronDown size={11} />
          </div>
          <div className="cc-dash-nav-item cc-active">
            <Gauge size={13} /> Overview
          </div>
          <div className="cc-dash-nav-item">
            <Receipt size={13} />{" "}
            {activeMode === "b2b" ? "Dispatch" : activeMode === "b2c" ? "Today's Drops" : "POS Billing"}
          </div>
          <div className="cc-dash-nav-item">
            <Package size={13} /> Inventory
          </div>
          <div className="cc-dash-nav-item">
            <Users size={13} /> Staff &amp; GPS
          </div>
          <div className="cc-dash-nav-item">
            <BarChart3 size={13} /> Reports
          </div>
          <div className="cc-dash-sidebar-bottom">
            <span className="cc-status-dot" /> Offline PWA ready
          </div>
        </aside>
        <main className="cc-dash-main">
          <HeroModeWorkspace activeMode={activeMode} />
        </main>
      </div>
      <div className="cc-floating-notes">
        <div className="cc-floating-note cc-floating-note-top">
          <span>
            <CheckCircle2 size={15} />
          </span>
          <div>
            <b>POS + GST + WhatsApp</b>
            <small>Bills &amp; payslips in 1 click</small>
          </div>
        </div>
        <div className="cc-floating-note cc-floating-note-bottom">
          <span>
            <Zap size={15} />
          </span>
          <div>
            <b>36+ Global Currencies</b>
            <small>India ₹ · USD $ · AED · GBP · EUR</small>
          </div>
        </div>
      </div>
    </div>
  );
}

function TrustStripSection({ partners }: { partners: Partner[] }) {
  return (
    <section className="cc-trust-strip-section" aria-labelledby="partners-title">
      <div className="cc-container">
        <div className="cc-section-label" id="partners-title">
          {partners.length > 0
            ? "TRUSTED BY REAL COUNTERS & WHOLESALERS"
            : "ENGINEERED FOR HIGH-VOLUME COUNTERS & ROUTES"}
        </div>

        {partners.length > 0 ? (
          <div className="cc-partner-cards">
            {partners.map((partner) => {
              const initials = partner.name
                .split(" ")
                .filter(Boolean)
                .map((word) => word[0])
                .slice(0, 2)
                .join("")
                .toUpperCase();

              const inner = (
                <div className="cc-client-inner">
                  {partner.logoUrl ? (
                    <img src={partner.logoUrl} alt={`${partner.name} logo`} />
                  ) : (
                    <span className="cc-client-badge" aria-hidden="true">
                      {initials}
                    </span>
                  )}
                  <div className="cc-client-meta">
                    <strong>{partner.name}</strong>
                    {partner.category && <small>{partner.category}</small>}
                  </div>
                </div>
              );

              return partner.websiteUrl ? (
                <a
                  className="cc-partner-logo"
                  href={partner.websiteUrl}
                  target="_blank"
                  rel="noreferrer"
                  key={partner.name}
                >
                  {inner}
                </a>
              ) : (
                <div className="cc-partner-logo" key={partner.name}>
                  {inner}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="cc-stat-bar">
            {PLATFORM_STATS.map((stat) => (
              <div className="cc-stat-item" key={stat.label}>
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
                <small>{stat.sub}</small>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function WorksOfflineTile() {
  const [phase, setPhase] = useState<"offline" | "synced">("offline");
  const [manualToggleCount, setManualToggleCount] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const duration = phase === "offline" ? 3600 : 2600;
    const timer = window.setTimeout(() => {
      setPhase((prev) => (prev === "offline" ? "synced" : "offline"));
    }, duration);

    return () => window.clearTimeout(timer);
  }, [phase, manualToggleCount]);

  const handleToggle = () => {
    setPhase((prev) => (prev === "offline" ? "synced" : "offline"));
    setManualToggleCount((c) => c + 1);
  };

  const isSynced = phase === "synced";

  return (
    <article
      className={`cc-infra-card cc-infra-offline ${
        isSynced ? "cc-offline-state-synced" : "cc-offline-state-offline"
      }`}
      onClick={handleToggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleToggle();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={
        isSynced
          ? "Works Offline — currently showing Synced state. Click to preview Offline state."
          : "Works Offline — currently showing Offline state. Click to preview Synced state."
      }
    >
      <div className="cc-infra-top">
        <span className="cc-infra-icon" aria-hidden="true">
          <span className="cc-offline-icon-slot">
            <CloudOff size={20} className="cc-offline-icon-off" />
            <CheckCircle2 size={20} className="cc-offline-icon-on" />
          </span>
        </span>
        <span className="cc-infra-tag">Never miss a sale</span>
      </div>
      <h3>Works Offline</h3>
      <p>Internet down? Keep billing. Everything auto-syncs the moment you&apos;re back online.</p>
      <div className="cc-infra-visual cc-infra-sync" aria-hidden="true">
        <span className="cc-sync-chip cc-sync-off">
          <i /> Offline · 12 bills saved
        </span>
        <motion.span
          className="cc-sync-arrow"
          animate={isSynced ? { x: 0 } : { x: [0, 4, 0] }}
          transition={
            isSynced
              ? { duration: 0.25, ease: "easeOut" }
              : { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
          }
        >
          <ArrowRight size={14} />
        </motion.span>
        <span className="cc-sync-chip cc-sync-on">
          <CheckCircle2 size={12} /> Synced
        </span>
      </div>
    </article>
  );
}

export function CounterCubLandingPage({
  platformUrl,
  signupUrl,
  partners = [],
  faqs,
}: CounterCubLandingPageProps) {
  const [problemIndex, setProblemIndex] = useState(0);
  const [freeBannerDismissed, setFreeBannerDismissed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [storeSlug, setStoreSlug] = useState("");
  const [slugError, setSlugError] = useState("");
  const [checkingSlug, setCheckingSlug] = useState(false);
  const [activeFeatureTab, setActiveFeatureTab] = useState<FeatureTabId>("pos");
  const [featuresInView, setFeaturesInView] = useState(false);
  const featuresSectionRef = useRef<HTMLElement | null>(null);
  const [pricingCurrency, setPricingCurrency] = useState<PricingCurrencyCode>("INR");
  const [detectedRegion, setDetectedRegion] = useState<string>("India");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [demoName, setDemoName] = useState("");
  const [demoPhone, setDemoPhone] = useState("");
  const [demoEmail, setDemoEmail] = useState("");
  const [demoStoreName, setDemoStoreName] = useState("");
  const [demoCity, setDemoCity] = useState("");
  const [demoIndustry, setDemoIndustry] = useState(INDUSTRIES[0].id);
  const [demoPlan, setDemoPlan] = useState("Free");
  const [demoHoneypot, setDemoHoneypot] = useState("");
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [demoError, setDemoError] = useState("");
  const [demoSubmitted, setDemoSubmitted] = useState(false);

  const [clientPlatformUrl, setClientPlatformUrl] = useState("https://app.countercub.com/super-admin");
  useEffect(() => {
    if (!platformUrl) {
      setClientPlatformUrl(getPlatformAdminUrl("/super-admin"));
    }
  }, [platformUrl]);

  useEffect(() => {
    const detected = detectVisitorCurrency();
    setPricingCurrency(detected.code);
    setDetectedRegion(detected.regionLabel);
  }, []);

  const activeCurrencyCfg =
    PRICING_CURRENCIES.find((c) => c.code === pricingCurrency) || PRICING_CURRENCIES[0];

  const resolvedPlatformUrl = platformUrl || clientPlatformUrl;
  const resolvedSignupUrl = signupUrl || "#book-demo";
  const faqItems = faqs && faqs.length > 0 ? faqs : DEFAULT_FAQS;
  const activeFeatureIndex = Math.max(
    0,
    FEATURE_TABS.findIndex((t) => t.id === activeFeatureTab)
  );
  const activeFeature = FEATURE_TABS[activeFeatureIndex] || FEATURE_TABS[0];
  const nextFeature = FEATURE_TABS[(activeFeatureIndex + 1) % FEATURE_TABS.length];

  useEffect(() => {
    const el = featuresSectionRef.current;
    if (!el || !("IntersectionObserver" in window)) {
      setFeaturesInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setFeaturesInView(Boolean(entry?.isIntersecting)),
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!featuresInView) return;
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) return;
    let timer: number | null = null;

    const start = () => {
      if (timer === null && !document.hidden) {
        timer = window.setTimeout(() => {
          setActiveFeatureTab(nextFeature.id);
        }, 6000);
      }
    };
    const stop = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVisibility);
    start();

    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeFeatureTab, nextFeature.id, featuresInView]);
  const selectedDemoIndustryName =
    INDUSTRIES.find((i) => i.id === demoIndustry)?.name || INDUSTRIES[0].name;
  const previewSlug = demoStoreName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) return;
    const interval = window.setInterval(() => {
      setProblemIndex((current) => (current + 1) % ROTATING_PROBLEMS.length);
    }, 2600);
    return () => window.clearInterval(interval);
  }, []);

  const openStoreWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (checkingSlug) return;

    const check = validateTenantSlug(storeSlug);
    if (!check.valid || !check.normalizedSlug) {
      setSlugError(check.error || "Enter a valid store URL using letters, numbers or hyphens.");
      return;
    }

    setSlugError("");
    setCheckingSlug(true);
    try {
      const res = await fetch("/api/public/workspace-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: check.normalizedSlug }),
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.slug) {
        setSlugError(
          data?.error ||
            `We couldn't find a store workspace for '${check.normalizedSlug}.countercub.com'. Please check your store name and try again.`
        );
        return;
      }
      window.location.assign(getTenantUrl(data.slug, "/login"));
    } catch {
      setSlugError("Unable to verify store workspace right now. Please try again.");
    } finally {
      setCheckingSlug(false);
    }
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  const closeMobileMenu = () => setMobileMenuOpen(false);

  const scrollToWorkspaceLogin = () => {
    closeMobileMenu();
    const el = document.getElementById("workspace");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => {
      document.getElementById("cc-store-slug")?.focus({ preventScroll: true });
    }, 280);
  };

  const scrollToDemoForm = (opts?: { industryId?: string; planName?: string }) => {
    closeMobileMenu();
    if (opts?.industryId) setDemoIndustry(opts.industryId);
    if (opts?.planName) setDemoPlan(opts.planName);
    setDemoSubmitted(false);
    setDemoError("");
    const el = document.getElementById("book-demo");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => {
      document.getElementById("cc-demo-name")?.focus({ preventScroll: true });
    }, 280);
  };

  const handleDemoSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (demoSubmitting) return;
    if (demoName.trim().length < 2) {
      setDemoError("Please enter your full name.");
      return;
    }

    if (!/^[0-9+\-() ]{7,25}$/.test(demoPhone.trim())) {
      setDemoError("Please enter a valid phone or WhatsApp number.");
      return;
    }

    if (demoCity.trim().length < 2) {
      setDemoError("Please enter your city and country.");
      return;
    }

    if (
      demoEmail.trim() &&
      !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,20}$/.test(demoEmail.trim())
    ) {
      setDemoError("Please enter a valid contact email address.");
      return;
    }

    setDemoError("");
    setDemoSubmitting(true);

    try {
      const response = await fetch("/api/public/demo-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: demoName.trim(),
          phone: demoPhone.trim(),
          email: demoEmail.trim(),
          storeName: demoStoreName.trim(),
          city: demoCity.trim(),
          industryId: demoIndustry,
          plan: demoPlan,
          currency: pricingCurrency,
          website: demoHoneypot,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        delivered?: boolean;
        error?: string;
      } | null;

      if (response.ok && data?.ok) {
        setDemoSubmitted(true);
        return;
      }

      setDemoError(
        data?.error || "Unable to send demo request right now. Please try again in a moment."
      );
    } catch {
      setDemoError("Network error while sending your request. Please try again.");
    } finally {
      setDemoSubmitting(false);
    }
  };

  return (
    <div className="cc-site" id="top">
      {!freeBannerDismissed && (
        <div className="cc-free-ribbon" role="region" aria-label="Free Dashboard Forever offer">
          <div className="cc-container cc-free-ribbon-inner">
            <div className="cc-free-ribbon-copy">
              <span className="cc-free-ribbon-badge">FREE FOREVER</span>
              <span>
                <strong>POS &amp; B2B at ₹0/mo</strong>
                <span className="cc-ribbon-desktop-extra"> · Up to 5 products · No credit card</span>
              </span>
            </div>
            <div className="cc-free-ribbon-actions">
              <button
                type="button"
                className="cc-free-ribbon-cta"
                onClick={() => scrollToDemoForm({ planName: "Free" })}
              >
                Claim Free <ArrowRight size={13} />
              </button>
              <button
                type="button"
                className="cc-free-ribbon-close"
                aria-label="Dismiss announcement"
                onClick={() => setFreeBannerDismissed(true)}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      <header className={`cc-nav${mobileMenuOpen ? " cc-nav-open" : ""}`}>
        <div
          className="cc-container"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: "100%" }}
        >
          <Logo />
          <nav className="cc-nav-links" aria-label="Main navigation">
            <a href="#modes">Modes</a>
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="cc-nav-actions">
            <button type="button" className="cc-login" onClick={scrollToWorkspaceLogin}>
              Store login
            </button>
            <button
              type="button"
              className="cc-primary-btn"
              onClick={() => scrollToDemoForm({ planName: "Free" })}
            >
              Start Free <ArrowRight size={15} />
            </button>
          </div>
          <button
            className="cc-menu-btn"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.nav
                className="cc-mobile-menu"
                aria-label="Mobile navigation"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: "easeOut" }}
              >
                <a href="#modes" onClick={closeMobileMenu}>
                  <Boxes size={15} />
                  <span>Modes</span>
                </a>
                <a href="#features" onClick={closeMobileMenu}>
                  <Zap size={15} />
                  <span>Features</span>
                </a>
                <a href="#pricing" onClick={closeMobileMenu}>
                  <Receipt size={15} />
                  <span>Pricing</span>
                </a>
                <a href="#faq" onClick={closeMobileMenu}>
                  <CheckCircle2 size={15} />
                  <span>FAQ</span>
                </a>
                <div className="cc-mobile-divider" aria-hidden="true" />
                <button type="button" className="cc-mobile-link" onClick={scrollToWorkspaceLogin}>
                  <ShieldCheck size={15} />
                  <span>Store login</span>
                </button>
                <button
                  type="button"
                  className="cc-primary-btn cc-mobile-cta"
                  onClick={() => scrollToDemoForm({ planName: "Free" })}
                >
                  Start Free <ArrowRight size={14} />
                </button>
              </motion.nav>
            )}
          </AnimatePresence>
        </div>
      </header>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            className="cc-mobile-backdrop"
            onClick={closeMobileMenu}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          />
        )}
      </AnimatePresence>

      <main>
        <section className="cc-hero">
          <CubPawTrail className="cc-paw-trail-hero-top" />
          <CubPawTrail className="cc-paw-trail-hero" />
          <div className="cc-container">
            <div className="cc-hero-grid">
              <div>
                <div className="cc-eyebrow-row">
                  <span className="cc-free-pill">
                    <CubPawIcon size={12} /> FREE FOREVER · ₹0/MO · NO CREDIT CARD
                  </span>
                </div>
                <h1>
                  Still using
                  <span className="cc-rotating-problem" key={problemIndex}>
                    {ROTATING_PROBLEMS[problemIndex]}
                  </span>
                  <span className="cc-blue-line">Free POS &amp; B2B Billing Dashboard.</span>
                </h1>
                <p className="cc-hero-copy">
                  Start at <strong>₹0/month forever</strong> for up to 5 products. Run POS billing,
                  GST invoices, WhatsApp receipts, inventory, GPS payroll &amp; B2C delivery — online
                  or offline, in 36+ currencies.
                </p>
                <div className="cc-hero-actions">
                  <button
                    type="button"
                    className="cc-primary-btn"
                    onClick={() => scrollToDemoForm({ planName: "Free" })}
                  >
                    Claim Free Dashboard <ArrowRight size={16} />
                  </button>
                  <a className="cc-secondary-btn" href="#pricing">
                    See Pricing <ArrowUpRight size={15} />
                  </a>
                </div>
                <div className="cc-trust-note">
                  <CheckCircle2 size={14} />
                  <span>
                    Free forever (₹0/mo) · Works offline ·{" "}
                    <span className="cc-trust-desktop-extra">Already have a store? </span>
                    <button
                      type="button"
                      className="cc-login"
                      style={{ textDecoration: "underline" }}
                      onClick={scrollToWorkspaceLogin}
                    >
                      Log in
                    </button>
                  </span>
                </div>
              </div>
              <div className="cc-hero-visual">
                <DashboardPreview />
              </div>
            </div>
          </div>
        </section>

        <TrustStripSection partners={partners} />

        <section className="cc-section" id="modes">
          <div className="cc-container">
            <div className="cc-section-heading">
              <div className="cc-section-label">BUILT FOR EVERY BUSINESS</div>
              <h2>
                Three operating modes. <span>One CounterCub.</span>
              </h2>
              <p>
                Run retail/cafe POS, B2B wholesale dispatch, or phone-first B2C delivery — standalone
                or combined.
              </p>
            </div>
            <div className="cc-mode-grid">
              <article className="cc-mode-card cc-mode-blue">
                <CubPawTrail className="cc-paw-trail-way" />
                <div className="cc-mode-top">
                  <span className="cc-mode-number">MODE 01 · COUNTER POS</span>
                  <span className="cc-mode-icon">
                    <Store size={19} />
                  </span>
                </div>
                <h3>Cafe, Pharmacy &amp; Retail POS</h3>
                <p>
                  3-tap billing, GST invoices, recipe/SKU stock, supplier POs, AI expense alerts &amp;
                  GPS staff payroll.
                </p>
                <div className="cc-mode-tags">
                  <span>Cafes &amp; QSR</span>
                  <span>Pharmacies</span>
                  <span>Supermarkets</span>
                  <span>Retail GST</span>
                </div>
                <ModePosMiniPreview />
                <button
                  type="button"
                  className="cc-mode-cta"
                  onClick={() => scrollToDemoForm({ industryId: "cafes", planName: "Free" })}
                >
                  Start Free for Counter POS <ArrowRight size={13} />
                </button>
              </article>

              <article className="cc-mode-card">
                <div className="cc-mode-top">
                  <span className="cc-mode-number">MODE 02 · WHOLESALE</span>
                  <span className="cc-mode-icon">
                    <Boxes size={19} />
                  </span>
                </div>
                <h3>Baker &amp; B2B Wholesale</h3>
                <p>
                  Client route dispatches, helper logs, credit ledgers, combined PDF statements &amp;
                  live 3D City view.
                </p>
                <div className="cc-mode-tags">
                  <span>Bakeries</span>
                  <span>Distributors</span>
                  <span>PDF Ledgers</span>
                  <span>3D City View</span>
                </div>
                <ModeCityMiniPreview />
                <button
                  type="button"
                  className="cc-mode-cta"
                  onClick={() => scrollToDemoForm({ industryId: "b2b", planName: "Free" })}
                >
                  Start Free for Wholesale <ArrowRight size={13} />
                </button>
              </article>

              <article className="cc-mode-card cc-mode-b2c">
                <div className="cc-mode-top">
                  <span className="cc-mode-number">MODE 03 · MOBILE B2C</span>
                  <span className="cc-mode-icon">
                    <Smartphone size={19} />
                  </span>
                </div>
                <h3>Daily Delivery &amp; Mobile B2C</h3>
                <p>
                  100% smartphone-first — 1-tap route drops, advance wallets, pending dues &amp;
                  WhatsApp UPI bills.
                </p>
                <div className="cc-mode-tags">
                  <span>Milk &amp; Dairy</span>
                  <span>Home Food</span>
                  <span>Water Cans</span>
                  <span>Phone-First</span>
                </div>
                <ModeB2cMiniPreview />
                <button
                  type="button"
                  className="cc-mode-cta"
                  onClick={() => scrollToDemoForm({ industryId: "b2c", planName: "Free" })}
                >
                  Start Free for Mobile B2C <ArrowRight size={13} />
                </button>
              </article>
            </div>
          </div>
        </section>

        <section className="cc-section cc-section-soft" id="features" ref={featuresSectionRef}>
          <div className="cc-container">
            <div className="cc-section-heading">
              <div className="cc-section-label">EVERYTHING IN ONE WORKSPACE</div>
              <h2>
                Built for speed. <span>Zero spreadsheet chaos.</span>
              </h2>
              <p>Explore the five core workflows included in your CounterCub dashboard.</p>
            </div>

            <div className="cc-feature-tabs-track">
              <div className="cc-feature-tabs" role="tablist" aria-label="CounterCub feature workflows">
                {FEATURE_TABS.map((tab) => {
                  const isActive = activeFeatureTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveFeatureTab(tab.id)}
                      className={`cc-feature-tab${isActive ? " cc-feature-tab-active" : ""}`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="cc-feature-tab-pill"
                          className="cc-feature-tab-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        />
                      )}
                      <span className="cc-feature-tab-label">
                        {tab.id === "pos" && <Receipt size={14} />}
                        {tab.id === "stock" && <Package size={14} />}
                        {tab.id === "payroll" && <MapPin size={14} />}
                        {tab.id === "b2b" && <Boxes size={14} />}
                        {tab.id === "b2c" && <Smartphone size={14} />}
                        <span>{tab.label}</span>
                      </span>
                      {isActive && (
                        <motion.span
                          key={`${tab.id}-progress`}
                          className="cc-feature-tab-progress"
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 6, ease: "linear" }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="cc-product-showcase cc-showcase-card" role="tabpanel">
              <div className="cc-showcase-visual cc-showcase-stage-col">
                <LandingFeatureScenes activeTab={activeFeatureTab} />
              </div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeFeature.id}
                  className="cc-showcase-copy"
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                >
                  <span className="cc-section-label">{activeFeature.eyebrow}</span>
                  <h3>{activeFeature.title}</h3>
                  <p>{activeFeature.summary}</p>
                  <div className="cc-check-list">
                    {activeFeature.bullets.map((bullet) => (
                      <span key={bullet}>
                        <CheckCircle2 size={15} /> {bullet}
                      </span>
                    ))}
                  </div>
                  <div className="cc-showcase-actions">
                    <button
                      type="button"
                      className="cc-primary-btn"
                      onClick={() => scrollToDemoForm({ planName: "Free" })}
                    >
                      Try It Free Forever <ArrowRight size={14} />
                    </button>
                    <button
                      type="button"
                      className="cc-showcase-next-btn"
                      onClick={() => setActiveFeatureTab(nextFeature.id)}
                    >
                      Next: {nextFeature.label} <ArrowRight size={14} />
                    </button>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="cc-infra-head">
              <span className="cc-infra-head-line" aria-hidden="true" />
              <span>BUILT INTO EVERY PLAN · EVEN FREE</span>
              <span className="cc-infra-head-line" aria-hidden="true" />
            </div>

            <div className="cc-infra-strip">
              <WorksOfflineTile />

              <article className="cc-infra-card cc-infra-global">
                <div className="cc-infra-top">
                  <span className="cc-infra-icon">
                    <Globe size={20} />
                  </span>
                  <span className="cc-infra-tag">India + 36 countries</span>
                </div>
                <h3>GST, UPI &amp; 36+ Currencies</h3>
                <p>GSTIN invoices and UPI built in for India — plus local currency &amp; timezone worldwide.</p>
                <div className="cc-infra-visual cc-infra-chips" aria-hidden="true">
                  {INFRA_CURRENCY_CHIPS.map((chip, i) => (
                    <motion.span
                      key={chip}
                      initial={{ opacity: 0, y: 6 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true }}
                      transition={{ delay: i * 0.06, duration: 0.3 }}
                    >
                      {chip}
                    </motion.span>
                  ))}
                </div>
              </article>

              <article className="cc-infra-card cc-infra-domain">
                <div className="cc-infra-top">
                  <span className="cc-infra-icon">
                    <ShieldCheck size={20} />
                  </span>
                  <span className="cc-infra-tag">Zero-trust secure</span>
                </div>
                <h3>Your Own Store Address</h3>
                <p title="Zero-Trust Multi-Tenant Retail &amp; Cafe Operating System">
                  A private, isolated workspace for your team with role-based staff logins.
                </p>
                <div className="cc-infra-visual cc-infra-url" aria-hidden="true">
                  <ShieldCheck size={13} />
                  <span>
                    <b>yourstore</b>.countercub.com
                  </span>
                  <motion.i
                    className="cc-url-caret"
                    animate={{ opacity: [1, 0, 1] }}
                    transition={{ duration: 1, repeat: Infinity }}
                  />
                </div>
                <span className="cc-visually-hidden">
                  Zero-Trust Multi-Tenant Retail &amp; Cafe Operating System
                </span>
              </article>
            </div>
          </div>
        </section>

        <section className="cc-section" id="pricing">
          <CubPawTrail className="cc-paw-trail-section-tl" />
          <div className="cc-container">
            <div className="cc-section-heading">
              <div className="cc-section-label">SIMPLE, TRANSPARENT PLANS</div>
              <h2>
                Start free forever. <span>Upgrade only when you grow.</span>
              </h2>
              <p>
                No credit card required for the Free plan. Prices adjust automatically to your
                location.
              </p>
            </div>

            <div className="cc-location-picker-wrap">
              <div className="cc-location-pill cc-location-pill-static" role="status">
                <span className="cc-location-dot" aria-hidden="true" />
                <MapPin size={13} />
                <span>
                  Prices for{" "}
                  <strong>
                    {detectedRegion} ({activeCurrencyCfg.code} {activeCurrencyCfg.symbol.trim()})
                  </strong>
                </span>
              </div>
            </div>

            <div className="cc-pricing-grid">
              {PLANS.map((plan) => (
                <article
                  className={`cc-price-card${plan.featured ? " cc-price-featured" : ""}${plan.inrPrice === 0 ? " cc-price-free" : ""}`}
                  key={plan.name}
                >
                  {plan.featured && <div className="cc-price-popular">POPULAR CHOICE</div>}
                  {plan.inrPrice === 0 && (
                    <div className="cc-price-free-badge">
                      FREE FOREVER · {formatPlanPrice(0, pricingCurrency)}
                    </div>
                  )}
                  <h3>{plan.name}</h3>
                  <div className="cc-price-description">{plan.description}</div>
                  <div className="cc-price-amount">
                    <motion.span
                      key={`${plan.name}-${pricingCurrency}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: "easeOut" }}
                      style={{ display: "inline-block" }}
                    >
                      {formatPlanPrice(plan.inrPrice, pricingCurrency)}
                    </motion.span>
                    <small> / month</small>
                  </div>
                  <div className="cc-price-period">
                    {plan.inrPrice === 0
                      ? "Free forever · No credit card · No expiry"
                      : pricingCurrency === "INR"
                        ? "Billed monthly (INR)"
                        : `Approx. (official billing ₹${plan.inrPrice}/mo)`}
                  </div>
                  <div className="cc-price-features">
                    {plan.features.map((feature) => (
                      <span key={feature}>
                        <Check size={13} />
                        {feature}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => scrollToDemoForm({ planName: plan.name })}
                    className={
                      plan.inrPrice === 0
                        ? "cc-free-btn"
                        : plan.featured
                          ? "cc-primary-btn"
                          : "cc-secondary-btn"
                    }
                  >
                    {plan.cta} <ArrowRight size={13} />
                  </button>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="cc-section cc-section-soft" id="book-demo">
          <CubPawTrail className="cc-paw-trail-demo" />
          <div className="cc-container">
            <div className="cc-demo-grid">
              <div className="cc-demo-copy">
                <div className="cc-section-label">FREE SETUP · ZERO RISK</div>
                <h2>
                  Claim your Free Dashboard
                  <br />
                  <span>in 2 minutes.</span>
                </h2>
                <p>
                  No card, no expiry. Tell us about your business and we&apos;ll set up your private
                  store workspace ready for billing.
                </p>

                <ol className="cc-setup-steps">
                  <li>
                    <span className="cc-step-num">01</span>
                    <div>
                      <strong>Share your store name</strong>
                      <small>Takes under 30 seconds — no credit card required.</small>
                    </div>
                  </li>
                  <li>
                    <span className="cc-step-num">02</span>
                    <div>
                      <strong>We launch your private address</strong>
                      <small>Your isolated &lt;store&gt;.countercub.com workspace + AI Excel import.</small>
                    </div>
                  </li>
                  <li>
                    <span className="cc-step-num">03</span>
                    <div>
                      <strong>Start billing free forever</strong>
                      <small>Up to 5 products at {formatPlanPrice(0, pricingCurrency)}/mo — upgrade anytime.</small>
                    </div>
                  </li>
                </ol>

                <div className="cc-demo-contact">
                  <Mail size={15} style={{ color: "#2563eb" }} />
                  <span>
                    Prefer email? <strong>support@countercub.com</strong>
                  </span>
                </div>
              </div>

              <div className="cc-demo-card cc-demo-card-elevated">
                <div className="cc-demo-card-ribbon">
                  <CheckCircle2 size={13} />
                  <span>
                    {demoPlan === "Free"
                      ? `FREE FOREVER · ${formatPlanPrice(0, pricingCurrency)}/MO · NO CARD NEEDED`
                      : `FREE DEMO · ${demoPlan.toUpperCase()} PLAN`}
                  </span>
                </div>
                {demoSubmitted ? (
                  <div className="cc-demo-success" role="status">
                    <div className="cc-demo-success-head">
                      <CheckCircle2 size={21} />
                      <span>Request sent to our team!</span>
                    </div>
                    <p style={{ margin: 0, fontSize: 12.5, color: "#475467", lineHeight: 1.65 }}>
                      Thank you, <strong>{demoName}</strong>. Your request has been sent to{" "}
                      <strong>support@countercub.com</strong> — our onboarding team will reach out
                      shortly.
                    </p>
                    <div className="cc-demo-summary">
                      {demoStoreName.trim() && (
                        <span>
                          <strong>Store:</strong> {demoStoreName.trim()}
                          {demoCity.trim() ? ` (${demoCity.trim()})` : ""}
                        </span>
                      )}
                      {!demoStoreName.trim() && demoCity.trim() && (
                        <span>
                          <strong>City / Country:</strong> {demoCity.trim()}
                        </span>
                      )}
                      <span>
                        <strong>Phone / WhatsApp:</strong> {demoPhone}
                      </span>
                      {demoEmail.trim() && (
                        <span>
                          <strong>Email:</strong> {demoEmail.trim()}
                        </span>
                      )}
                      <span>
                        <strong>Business Type:</strong> {selectedDemoIndustryName}
                      </span>
                      <span>
                        <strong>Selected Plan:</strong> {demoPlan} ({pricingCurrency})
                      </span>
                    </div>
                    <div className="cc-demo-success-actions">
                      <button
                        type="button"
                        className="cc-primary-btn"
                        onClick={() => setDemoSubmitted(false)}
                      >
                        Submit another request
                      </button>
                    </div>
                  </div>
                ) : (
                  <form id="cc-demo-form" onSubmit={handleDemoSubmit} noValidate>
                    <div className="cc-demo-honeypot" aria-hidden="true">
                      <label htmlFor="cc-demo-website">Website</label>
                      <input
                        id="cc-demo-website"
                        name="website"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={demoHoneypot}
                        onChange={(e) => setDemoHoneypot(e.target.value)}
                      />
                    </div>
                    <div className="cc-demo-fields">
                      <div className="cc-demo-field">
                        <label htmlFor="cc-demo-name">Full Name *</label>
                        <input
                          id="cc-demo-name"
                          type="text"
                          required
                          maxLength={100}
                          value={demoName}
                          onChange={(e) => {
                            setDemoName(e.target.value);
                            setDemoError("");
                          }}
                          placeholder="e.g., Arjun Kumar"
                        />
                      </div>
                      <div className="cc-demo-field">
                        <label htmlFor="cc-demo-phone">Phone / WhatsApp *</label>
                        <input
                          id="cc-demo-phone"
                          type="tel"
                          required
                          maxLength={30}
                          value={demoPhone}
                          onChange={(e) => {
                            setDemoPhone(e.target.value);
                            setDemoError("");
                          }}
                          placeholder="e.g., +91 98765 43210"
                        />
                      </div>
                      <div className="cc-demo-field">
                        <label htmlFor="cc-demo-store">Business / Store Name (Optional)</label>
                        <input
                          id="cc-demo-store"
                          type="text"
                          maxLength={120}
                          value={demoStoreName}
                          onChange={(e) => {
                            setDemoStoreName(e.target.value);
                            setDemoError("");
                          }}
                          placeholder="e.g., CarePlus Pharmacy"
                        />
                      </div>
                      <div className="cc-demo-field">
                        <label htmlFor="cc-demo-city">City / Country *</label>
                        <input
                          id="cc-demo-city"
                          type="text"
                          required
                          maxLength={100}
                          value={demoCity}
                          onChange={(e) => {
                            setDemoCity(e.target.value);
                            setDemoError("");
                          }}
                          placeholder="e.g., Chennai, India"
                        />
                      </div>
                      <div className="cc-demo-field cc-demo-field-full">
                        <label htmlFor="cc-demo-email">Contact Email (Optional)</label>
                        <input
                          id="cc-demo-email"
                          type="email"
                          maxLength={120}
                          value={demoEmail}
                          onChange={(e) => {
                            setDemoEmail(e.target.value);
                            setDemoError("");
                          }}
                          placeholder="e.g., owner@yourstore.com"
                        />
                      </div>
                      <div className="cc-demo-field">
                        <label htmlFor="cc-demo-industry">Business Type</label>
                        <select
                          id="cc-demo-industry"
                          value={demoIndustry}
                          onChange={(e) => setDemoIndustry(e.target.value)}
                        >
                          {INDUSTRIES.map((ind) => (
                            <option key={ind.id} value={ind.id}>
                              {ind.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="cc-demo-field">
                        <label htmlFor="cc-demo-plan">Selected Plan</label>
                        <select
                          id="cc-demo-plan"
                          value={demoPlan}
                          onChange={(e) => setDemoPlan(e.target.value)}
                        >
                          {PLANS.map((plan) => (
                            <option key={plan.name} value={plan.name}>
                              {plan.name} ({formatPlanPrice(plan.inrPrice, pricingCurrency)}/mo)
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="cc-live-slug-preview">
                      <ShieldCheck size={13} />
                      <span>
                        Your workspace:{" "}
                        <b>{previewSlug || "yourstore"}</b>.countercub.com
                      </span>
                    </div>
                    {demoError && (
                      <div className="cc-url-error" role="alert" style={{ marginTop: 10 }}>
                        {demoError}
                      </div>
                    )}
                    <button
                      type="submit"
                      className="cc-primary-btn"
                      disabled={demoSubmitting}
                      style={{ width: "100%", marginTop: 12, padding: "13px 16px", fontSize: 13.5 }}
                    >
                      {demoSubmitting
                        ? "Sending request..."
                        : demoPlan === "Free"
                          ? "Claim My Free Dashboard"
                          : `Book Free Demo (${demoPlan})`}{" "}
                      {!demoSubmitting && <ArrowRight size={15} />}
                    </button>
                    <p className="cc-demo-reassurance">
                      Replies on WhatsApp &amp; Email · Zero spam · Cancel or upgrade anytime
                    </p>
                  </form>
                )}
              </div>
            </div>

            <form
              id="workspace"
              className="cc-existing-store-bar"
              onSubmit={openStoreWorkspace}
            >
              <div className="cc-existing-store-copy">
                <strong>Already have a CounterCub store?</strong>
                <span>Jump straight to your workspace login (yourstore.countercub.com/login).</span>
              </div>
              <div className="cc-existing-store-controls">
                <div className="cc-url-field">
                  <input
                    id="cc-store-slug"
                    autoComplete="off"
                    value={storeSlug}
                    disabled={checkingSlug}
                    onChange={(event) => {
                      setStoreSlug(event.target.value);
                      setSlugError("");
                    }}
                    placeholder="yourstore"
                  />
                  <span className="cc-url-suffix">.countercub.com</span>
                </div>
                <button
                  type="submit"
                  disabled={checkingSlug}
                  className="cc-secondary-btn cc-inline-login-btn"
                >
                  {checkingSlug ? (
                    <>
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      Checking…
                    </>
                  ) : (
                    <>
                      Log in <ArrowRight size={14} />
                    </>
                  )}
                </button>
              </div>
              {slugError && (
                <div className="cc-url-error" role="alert" style={{ gridColumn: "1 / -1", marginTop: 0 }}>
                  {slugError}
                </div>
              )}
            </form>
          </div>
        </section>

        <section className="cc-section" id="faq">
          <div className="cc-container">
            <div className="cc-section-heading">
              <div className="cc-section-label">FREQUENTLY ASKED QUESTIONS</div>
              <h2>
                Quick answers. <span>Zero guesswork.</span>
              </h2>
            </div>

            <div className="cc-faq-list">
              {faqItems.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div className={`cc-faq-item${isOpen ? " cc-faq-open" : ""}`} key={item.question}>
                    <button
                      type="button"
                      className="cc-faq-q"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    >
                      <span>{item.question}</span>
                      <span className="cc-faq-icon" aria-hidden="true">
                        <ChevronDown size={16} />
                      </span>
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          key="content"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                          style={{ overflow: "hidden" }}
                        >
                          <div className="cc-faq-a">{item.answer}</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>

            <p className="cc-faq-foot">
              Still have questions? <span className="cc-faq-foot-extra">Email </span>
              <a href="mailto:support@countercub.com">support@countercub.com</a>
              <span className="cc-faq-foot-extra"> — we reply fast.</span>
            </p>
          </div>
        </section>
      </main>

      <footer className="cc-footer">
        <div className="cc-container">
          <div className="cc-footer-top">
            <div className="cc-footer-brand">
              <Logo />
              <p>
                Free-Forever POS billing, GST invoicing, inventory intelligence, GPS payroll &amp;
                B2B/B2C delivery OS for India and global businesses.
              </p>
            </div>
            <div className="cc-footer-col">
              <b>Product</b>
              <a href="#modes">POS, B2B &amp; B2C Modes</a>
              <a href="#features">Features &amp; Offline PWA</a>
              <a href="#pricing">Free Forever &amp; Plans</a>
            </div>
            <div className="cc-footer-col">
              <b>Platform</b>
              <a href="#faq">FAQ</a>
              <a href="#workspace" onClick={(e) => { e.preventDefault(); scrollToWorkspaceLogin(); }}>
                Store Workspace Login
              </a>
              <a href={resolvedPlatformUrl}>Platform Admin Login</a>
            </div>
            <div className="cc-footer-col">
              <b>Support</b>
              <a
                href="#book-demo"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToDemoForm({ planName: "Free" });
                }}
              >
                support@countercub.com
              </a>
              <a
                href={resolvedSignupUrl}
                onClick={(e) => {
                  if (!signupUrl) {
                    e.preventDefault();
                    scrollToDemoForm({ planName: "Free" });
                  }
                }}
              >
                Claim Free Dashboard
              </a>
              <a href="#top">Back to top</a>
            </div>
          </div>
          <div className="cc-footer-bottom">
            <span suppressHydrationWarning>© {new Date().getFullYear()} CounterCub. All rights reserved.</span>
            <span>Free POS · GST Billing · B2B Wholesale · B2C Mobile Delivery</span>
          </div>
        </div>
      </footer>
      <a
        href="https://wa.me/918148321017?text=Hi%20CounterCub%2C%20I%27d%20like%20to%20know%20more%20about%20the%20Free%20Forever%20POS%20%26%20B2B%20Billing%20Dashboard."
        target="_blank"
        rel="noopener noreferrer"
        className="cc-whatsapp-float"
        aria-label="Chat with CounterCub on WhatsApp (+91 8148321017)"
        title="Chat on WhatsApp (+91 8148321017)"
      >
        <svg viewBox="0 0 32 32" width="24" height="24" fill="currentColor" aria-hidden="true">
          <path d="M16.04 3C8.86 3 3.04 8.82 3.04 16c0 2.52.72 4.98 2.08 7.1L3 29l6.08-1.99A12.92 12.92 0 0 0 16.04 29C23.22 29 29.04 23.18 29.04 16S23.22 3 16.04 3zm0 23.62c-2.16 0-4.27-.62-6.1-1.78l-.44-.27-3.61 1.18 1.19-3.52-.29-.46A10.55 10.55 0 0 1 5.42 16c0-5.85 4.76-10.62 10.62-10.62S26.66 10.15 26.66 16s-4.76 10.62-10.62 10.62zm5.82-7.95c-.32-.16-1.88-.93-2.17-1.03-.29-.11-.5-.16-.72.16-.21.32-.82 1.03-1.01 1.24-.19.21-.37.24-.69.08-.32-.16-1.34-.49-2.55-1.58-.94-.84-1.58-1.88-1.76-2.2-.19-.32-.02-.49.14-.65.14-.14.32-.37.48-.56.16-.19.21-.32.32-.53.11-.21.05-.4-.03-.56-.08-.16-.72-1.73-.98-2.37-.26-.62-.52-.54-.72-.55h-.61c-.21 0-.56.08-.85.4-.29.32-1.12 1.09-1.12 2.66s1.14 3.09 1.3 3.3c.16.21 2.25 3.44 5.45 4.82.76.33 1.36.53 1.82.68.76.24 1.46.21 2.01.13.61-.09 1.88-.77 2.15-1.51.27-.74.27-1.38.19-1.51-.08-.13-.29-.21-.61-.37z" />
        </svg>
      </a>
    </div>
  );
}

export default CounterCubLandingPage;
