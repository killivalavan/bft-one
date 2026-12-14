"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { motion, AnimatePresence } from "motion/react";
import "./CounterCubLandingPage.css";
import {
  LandingFeatureScenes,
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
  MapPin,
  Mail,
  Menu,
  MessageCircle,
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
import { CURRENCY_OPTIONS } from "@/lib/utils/currencies";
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
    greetingTitle: string;
    greetingSub: string;
    metrics: { label: string; value: string; note: string; tone: "positive" | "warning" }[];
    chartTitle: string;
    chartTotal: string;
    bars: number[];
    activities: {
      title: string;
      subtitle: string;
      rightLabel?: string;
      tone: "blue" | "green" | "violet";
      icon: "receipt" | "package" | "users" | "truck";
    }[];
  }
> = {
  cafe: {
    id: "cafe",
    tabLabel: "Cafe POS",
    storeLabel: "Brew & Bean Cafe",
    greetingTitle: "Cafe counter live",
    greetingSub: "Fast billing, recipe stock & GPS staff check-ins.",
    metrics: [
      { label: "Today's sales", value: "₹18,450", note: "↗ 12.8% vs yesterday", tone: "positive" },
      { label: "Orders billed", value: "126", note: "↗ 8.4% peak rush", tone: "positive" },
      { label: "Recipe alerts", value: "03", note: "Milk & tea low", tone: "warning" },
    ],
    chartTitle: "Counter revenue",
    chartTotal: "₹82,640",
    bars: [38, 55, 43, 76, 60, 88, 69, 96, 72, 84, 63, 92],
    activities: [
      {
        title: "Order #1048 billed & sent",
        subtitle: "WhatsApp receipt · Just now",
        rightLabel: "₹840",
        tone: "blue",
        icon: "receipt",
      },
      {
        title: "Recipe stock auto-deducted",
        subtitle: "Milk powder · 8 min ago",
        tone: "green",
        icon: "package",
      },
      {
        title: "GPS geofenced check-in",
        subtitle: "Barista shift · 15 min ago",
        tone: "violet",
        icon: "users",
      },
    ],
  },
  pharmacy: {
    id: "pharmacy",
    tabLabel: "Pharmacy",
    storeLabel: "CarePlus Pharmacy",
    greetingTitle: "Billing desk ready",
    greetingSub: "Rapid SKU search, GST invoices & supplier POs.",
    metrics: [
      { label: "Counter sales", value: "₹42,890", note: "↗ 16.2% UPI & cash", tone: "positive" },
      { label: "GST bills", value: "194", note: "100% synced", tone: "positive" },
      { label: "Low-stock SKUs", value: "04", note: "PO suggested", tone: "warning" },
    ],
    chartTitle: "Weekly retail sales",
    chartTotal: "₹2,48,120",
    bars: [52, 68, 61, 80, 74, 92, 85, 79, 94, 88, 76, 98],
    activities: [
      {
        title: "Tax Invoice #INV-2094",
        subtitle: "WhatsApp GST PDF · 2 min ago",
        rightLabel: "₹1,420",
        tone: "blue",
        icon: "receipt",
      },
      {
        title: "Supplier PO #PO-418 received",
        subtitle: "MedSupply Co · 18 min ago",
        tone: "green",
        icon: "package",
      },
      {
        title: "AI Smart Import synced",
        subtitle: "350 SKUs mapped · 1 hr ago",
        tone: "violet",
        icon: "users",
      },
    ],
  },
  b2b: {
    id: "b2b",
    tabLabel: "B2B Wholesale",
    storeLabel: "Royal Wholesale Hub",
    greetingTitle: "Dispatch routes active",
    greetingSub: "Wholesale dispatches, ledgers & 3D City view.",
    metrics: [
      { label: "Route dispatch", value: "₹96,400", note: "↗ 14.5% today", tone: "positive" },
      { label: "Client stores", value: "38", note: "34 delivered", tone: "positive" },
      { label: "Collections due", value: "₹14,200", note: "Statements ready", tone: "warning" },
    ],
    chartTitle: "Wholesale volume",
    chartTotal: "₹5,94,800",
    bars: [48, 62, 70, 66, 82, 75, 91, 86, 95, 89, 84, 97],
    activities: [
      {
        title: "Morning dispatch slip sent",
        subtitle: "Green Mart · WhatsApp",
        rightLabel: "₹6,450",
        tone: "blue",
        icon: "truck",
      },
      {
        title: "Combined PDF ledger built",
        subtitle: "Monthly statement · 12 min",
        tone: "green",
        icon: "package",
      },
      {
        title: "3D City store status live",
        subtitle: "All 4 delivery vans active",
        tone: "violet",
        icon: "users",
      },
    ],
  },
  b2c: {
    id: "b2c",
    tabLabel: "B2C Delivery",
    storeLabel: "AquaPure 20L & Tiffins",
    greetingTitle: "Morning drops live",
    greetingSub: "Mobile-first route checklist, empty cans & pending dues.",
    metrics: [
      { label: "Drops done", value: "38/42", note: "4 flats left in Tower B", tone: "positive" },
      { label: "Cash & UPI", value: "₹4,860", note: "↗ 100% mobile logged", tone: "positive" },
      { label: "Empty cans out", value: "19", note: "Auto-tracked per flat", tone: "warning" },
    ],
    chartTitle: "Daily B2C collections",
    chartTotal: "₹34,250",
    bars: [44, 58, 66, 72, 68, 84, 79, 88, 92, 86, 91, 96],
    activities: [
      {
        title: "Flat B-402 · 2 × 20L Water Can",
        subtitle: "1 Empty returned · WhatsApp sent",
        rightLabel: "₹80",
        tone: "blue",
        icon: "truck",
      },
      {
        title: "Lunch Tiffin paused tomorrow",
        subtitle: "Flat A-104 · 1-tap vacation",
        tone: "green",
        icon: "package",
      },
      {
        title: "Advance wallet top-up",
        subtitle: "UPI received · Priya S.",
        rightLabel: "+₹500",
        tone: "violet",
        icon: "receipt",
      },
    ],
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
  windowTitle: string;
  windowBadge: string;
  headers: [string, string, string, string];
  rows: { col1: string; col2: string; col3: string; col4: string; warn?: boolean }[];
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
    windowTitle: "Recent POS & GST bills",
    windowBadge: "+ New bill",
    headers: ["INVOICE", "TYPE", "STATUS", "AMOUNT"],
    rows: [
      { col1: "#CC-1048", col2: "Cafe Counter (UPI)", col3: "WhatsApp Sent", col4: "₹840" },
      { col1: "#RX-2094", col2: "Pharmacy Tax Bill", col3: "Paid", col4: "₹1,420" },
      { col1: "#RT-5120", col2: "Retail GST Invoice", col3: "Paid", col4: "₹3,250" },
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
    windowTitle: "Stock & AI Expense Advisor",
    windowBadge: "360° Control",
    headers: ["ITEM / SKU", "STOCK", "SIGNAL", "ACTION"],
    rows: [
      { col1: "Amoxicillin 500mg", col2: "18 boxes", col3: "Healthy", col4: "In stock" },
      { col1: "Full Cream Milk", col2: "8 L", col3: "Price +11%", col4: "Bulk lock", warn: true },
      { col1: "Arabica Beans", col2: "24 kg", col3: "Recipe Auto", col4: "Tracked" },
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
    windowTitle: "Staff Geofence & Payroll",
    windowBadge: "GPS Verified",
    headers: ["TEAM MEMBER", "CHECK-IN", "STATUS", "PAYOUT"],
    rows: [
      { col1: "Arjun K. (Cashier)", col2: "08:58 AM · 18m", col3: "Inside Zone", col4: "₹18,500" },
      { col1: "Priya S. (Pharmacist)", col2: "09:02 AM · 12m", col3: "Inside Zone", col4: "₹26,000" },
      { col1: "Karthik R. (Baker)", col2: "05:30 AM · 9m", col3: "Settled", col4: "WhatsApp PDF" },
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
      "Route dispatches, helper tracking & WhatsApp dispatch slips",
      "Automated monthly PDF ledgers & pending balance alerts",
      "Interactive Three.js 3D Business City command view",
    ],
    windowTitle: "B2B Dispatch & Ledgers",
    windowBadge: "3D City Live",
    headers: ["WHOLESALE CLIENT", "DISPATCH", "LEDGER", "BALANCE"],
    rows: [
      { col1: "Green Basket Mart", col2: "42 trays", col3: "Slip Sent", col4: "₹12,400" },
      { col1: "City Medical Hub", col2: "18 boxes", col3: "PDF Ready", col4: "₹24,800" },
      { col1: "Metro Cafe Chain", col2: "65 loaves", col3: "Paid", col4: "₹0" },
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
    windowTitle: "B2C Mobile Route & Empty Cans",
    windowBadge: "Phone-First",
    headers: ["HOUSEHOLD", "DROP / CANS", "STATUS", "PENDING"],
    rows: [
      { col1: "Flat B-402 · Priya S.", col2: "2 × 20L · 1 Back", col3: "WhatsApp Sent", col4: "₹160" },
      { col1: "Flat A-108 · Karthik", col2: "1 × Lunch Tiffin", col3: "Adv Wallet", col4: "₹0" },
      { col1: "Flat C-205 · Meena", col2: "2 × 20L · 2 Back", col3: "Paid UPI", col4: "₹0" },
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
  label: string;
  symbol: string;
  rateFromInr: number;
}[] = [
  { code: "INR", label: "India (INR ₹)", symbol: "₹", rateFromInr: 1 },
  { code: "USD", label: "Global (USD $)", symbol: "$", rateFromInr: 1 / 84 },
  { code: "AED", label: "UAE (AED د.إ)", symbol: "AED ", rateFromInr: 1 / 23 },
  { code: "GBP", label: "UK (GBP £)", symbol: "£", rateFromInr: 1 / 106 },
  { code: "EUR", label: "Europe (EUR €)", symbol: "€", rateFromInr: 1 / 91 },
];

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

const FEATURED_GLOBAL_CODES = CURRENCY_OPTIONS.slice(0, 8)
  .map((c) => `${c.symbol} ${c.code}`)
  .join(" · ");

const DEFAULT_CLIENTS: Partner[] = [
  {
    name: "Brown Fening Tea",
    category: "Cafe & Tea Lounge · Navalur, Chennai",
  },
  {
    name: "Royal Baker Wholesale",
    category: "Bakery & B2B Dispatch · Chennai",
  },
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

function ActivityIcon({ kind }: { kind: "receipt" | "package" | "users" | "truck" }) {
  if (kind === "receipt") return <Receipt size={13} />;
  if (kind === "package") return <Package size={13} />;
  if (kind === "truck") return <Truck size={13} />;
  return <Users size={13} />;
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
          <div className="cc-dash-heading">
            <div>
              <span className="cc-dash-eyebrow">LIVE STORE WORKSPACE</span>
              <h3>{mode.greetingTitle}</h3>
              <p>{mode.greetingSub}</p>
            </div>
            <span className="cc-period">
              This month <ChevronDown size={12} />
            </span>
          </div>
          <div className="cc-metric-grid">
            {mode.metrics.map((m) => (
              <div className="cc-metric" key={m.label}>
                <span>{m.label}</span>
                <strong>{m.value}</strong>
                <small className={m.tone === "positive" ? "cc-positive" : "cc-warning"}>{m.note}</small>
              </div>
            ))}
          </div>
          <div className="cc-dash-lower">
            <div className="cc-chart-card">
              <div className="cc-card-heading">
                <div>
                  <b>{mode.chartTitle}</b>
                  <small>7-day trend</small>
                </div>
                <span>Weekly</span>
              </div>
              <div className="cc-chart-total">
                {mode.chartTotal} <small>sample data</small>
              </div>
              <div className="cc-chart-bars" aria-hidden="true">
                {mode.bars.map((height, index) => (
                  <i key={index} style={{ height: `${height}%` }} />
                ))}
              </div>
              <div className="cc-chart-days">
                <span>Mon</span>
                <span>Tue</span>
                <span>Wed</span>
                <span>Thu</span>
                <span>Fri</span>
                <span>Sat</span>
                <span>Sun</span>
              </div>
            </div>
            <div className="cc-activity-card">
              <div className="cc-card-heading">
                <div>
                  <b>Recent activity</b>
                  <small>Real-time store feed</small>
                </div>
                <ArrowUpRight size={14} />
              </div>
              {mode.activities.map((act) => (
                <div className="cc-activity-row" key={act.title}>
                  <span className={`cc-activity-icon ${act.tone}`}>
                    <ActivityIcon kind={act.icon} />
                  </span>
                  <div>
                    <b>{act.title}</b>
                    <small>{act.subtitle}</small>
                  </div>
                  {act.rightLabel ? <strong>{act.rightLabel}</strong> : <Check size={14} />}
                </div>
              ))}
            </div>
          </div>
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
  const displayPartners = partners.length > 0 ? partners : DEFAULT_CLIENTS;

  return (
    <section className="cc-trust-strip-section" aria-labelledby="partners-title">
      <div className="cc-container">
        <div className="cc-section-label" id="partners-title">
          TRUSTED BY REAL COUNTERS &amp; WHOLESALERS
        </div>
        <div className="cc-partner-cards">
          {displayPartners.map((partner) => {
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

        <div className="cc-trust-strip">
          <span>
            <CheckCircle2 size={14} /> Free Forever (₹0/mo)
          </span>
          <span>
            <Receipt size={14} /> GST &amp; UPI Billing
          </span>
          <span>
            <MessageCircle size={14} /> WhatsApp Receipts
          </span>
          <span>
            <CloudOff size={14} /> Offline-First PWA
          </span>
          <span>
            <Globe size={14} /> 36+ Currencies
          </span>
        </div>
      </div>
    </section>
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
  const [activeFeatureTab, setActiveFeatureTab] = useState<FeatureTabId>("pos");
  const [pricingCurrency, setPricingCurrency] = useState<PricingCurrencyCode>("INR");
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

  const resolvedPlatformUrl = platformUrl || clientPlatformUrl;
  const resolvedSignupUrl = signupUrl || "#book-demo";
  const faqItems = faqs && faqs.length > 0 ? faqs : DEFAULT_FAQS;
  const activeFeature = FEATURE_TABS.find((t) => t.id === activeFeatureTab) || FEATURE_TABS[0];
  const selectedDemoIndustryName =
    INDUSTRIES.find((i) => i.id === demoIndustry)?.name || INDUSTRIES[0].name;

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) return;
    const interval = window.setInterval(() => {
      setProblemIndex((current) => (current + 1) % ROTATING_PROBLEMS.length);
    }, 2600);
    return () => window.clearInterval(interval);
  }, []);

  const openStoreWorkspace = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const check = validateTenantSlug(storeSlug);
    if (!check.valid || !check.normalizedSlug) {
      setSlugError(check.error || "Enter a valid store URL using letters, numbers or hyphens.");
      return;
    }
    setSlugError("");
    window.location.assign(getTenantUrl(check.normalizedSlug, "/login"));
  };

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
    if (
      !demoName.trim() ||
      !demoPhone.trim() ||
      !demoStoreName.trim() ||
      !demoCity.trim() ||
      !demoEmail.trim()
    ) {
      setDemoError(
        "Please fill in your name, phone/WhatsApp, store name, city/country, and email."
      );
      return;
    }

    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,20}$/.test(demoEmail.trim())) {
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
                <strong>POS &amp; B2B Billing Dashboard at ₹0/mo</strong> · Up to 5 products · No credit card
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

      <header className="cc-nav">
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
          {mobileMenuOpen && (
            <>
              <div className="cc-mobile-backdrop" onClick={closeMobileMenu} aria-hidden="true" />
              <nav className="cc-mobile-menu" aria-label="Mobile navigation">
                <a href="#modes" onClick={closeMobileMenu}>
                  Modes
                </a>
                <a href="#features" onClick={closeMobileMenu}>
                  Features
                </a>
                <a href="#pricing" onClick={closeMobileMenu}>
                  Pricing
                </a>
                <a href="#faq" onClick={closeMobileMenu}>
                  FAQ
                </a>
                <button type="button" className="cc-mobile-link" onClick={scrollToWorkspaceLogin}>
                  Store login
                </button>
                <button
                  type="button"
                  className="cc-primary-btn"
                  onClick={() => scrollToDemoForm({ planName: "Free" })}
                >
                  Start Free <ArrowRight size={15} />
                </button>
              </nav>
            </>
          )}
        </div>
      </header>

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
                    Free forever (₹0/mo) · Works offline · Already have a store?{" "}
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
                <h3>Water Cans, Tiffins &amp; Daily B2C</h3>
                <p>
                  100% smartphone-first — 1-tap apartment drops, empty can/dabba ledger &amp;
                  WhatsApp UPI pending.
                </p>
                <div className="cc-mode-tags">
                  <span>Water Cans</span>
                  <span>Home Food</span>
                  <span>Empty Cans</span>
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

        <section className="cc-section cc-section-soft" id="features">
          <div className="cc-container">
            <div className="cc-section-heading">
              <div className="cc-section-label">EVERYTHING IN ONE WORKSPACE</div>
              <h2>
                Built for speed. <span>Zero spreadsheet chaos.</span>
              </h2>
              <p>Explore the five core workflows included in your CounterCub dashboard.</p>
            </div>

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
                    <span className="cc-feature-tab-label">{tab.label}</span>
                  </button>
                );
              })}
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
                  <div style={{ marginTop: 18 }}>
                    <button
                      type="button"
                      className="cc-primary-btn"
                      onClick={() => scrollToDemoForm({ planName: "Free" })}
                    >
                      Try It Free Forever <ArrowRight size={14} />
                    </button>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="cc-infra-strip">
              <article className="cc-infra-card">
                <span className="cc-industry-icon">
                  <CloudOff size={18} />
                </span>
                <div>
                  <h3>Offline-First PWA</h3>
                  <p>Keep billing during internet drops with IndexedDB; auto-syncs when online.</p>
                </div>
              </article>
              <article className="cc-infra-card">
                <span className="cc-industry-icon">
                  <Globe size={18} />
                </span>
                <div>
                  <h3>India GST + 36+ Currencies</h3>
                  <p>GSTIN, UPI &amp; ₹ INR built in, plus {FEATURED_GLOBAL_CODES} &amp; more.</p>
                </div>
              </article>
              <article className="cc-infra-card">
                <span className="cc-industry-icon">
                  <ShieldCheck size={18} />
                </span>
                <div>
                  <h3>Dedicated Store Subdomain</h3>
                  <p>
                    Zero-Trust Multi-Tenant Retail &amp; Cafe Operating System — isolated{" "}
                    <code>&lt;store&gt;.countercub.com</code> workspace.
                  </p>
                </div>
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
                No credit card required for the Free plan. Preview prices in Indian Rupees or global
                currencies.
              </p>
            </div>

            <div
              className="cc-currency-switcher"
              role="group"
              aria-label="Preview plan pricing currency"
            >
              {PRICING_CURRENCIES.map((cur) => (
                <button
                  key={cur.code}
                  type="button"
                  onClick={() => setPricingCurrency(cur.code)}
                  className={`cc-currency-btn${pricingCurrency === cur.code ? " cc-currency-btn-active" : ""}`}
                >
                  {cur.label}
                </button>
              ))}
            </div>

            <div className="cc-pricing-grid">
              {PLANS.map((plan) => (
                <article
                  className={`cc-price-card${plan.featured ? " cc-price-featured" : ""}${plan.inrPrice === 0 ? " cc-price-free" : ""}`}
                  key={plan.name}
                >
                  {plan.featured && <div className="cc-price-popular">POPULAR CHOICE</div>}
                  {plan.inrPrice === 0 && (
                    <div className="cc-price-free-badge">FREE FOREVER · ₹0</div>
                  )}
                  <h3>{plan.name}</h3>
                  <div className="cc-price-description">{plan.description}</div>
                  <div className="cc-price-amount">
                    {formatPlanPrice(plan.inrPrice, pricingCurrency)}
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
                <div className="cc-section-label">CLAIM FREE DASHBOARD &amp; STORE SETUP</div>
                <h2>
                  Claim your Free Dashboard <span>in 2 minutes.</span>
                </h2>
                <p>
                  Get your dedicated store workspace set up on the Free Forever plan (₹0/mo) — or
                  request a live walkthrough for your team.
                </p>
                <div className="cc-check-list">
                  <span>
                    <CheckCircle2 size={15} /> Dedicated &lt;yourstore&gt;.countercub.com workspace
                  </span>
                  <span>
                    <CheckCircle2 size={15} /> Assisted Excel/CSV catalog import with AI Smart Import
                  </span>
                  <span>
                    <CheckCircle2 size={15} /> Free Forever (up to 5 products) · No card needed
                  </span>
                </div>
                <div className="cc-demo-contact">
                  <Mail size={16} style={{ color: "#2563eb" }} />
                  <span>
                    Direct inbox: <strong>support@countercub.com</strong>
                  </span>
                </div>

                <form
                  id="workspace"
                  className="cc-inline-workspace"
                  onSubmit={openStoreWorkspace}
                >
                  <label className="cc-url-label" htmlFor="cc-store-slug">
                    Already have a CounterCub store? Log in directly:
                  </label>
                  <div className="cc-inline-workspace-row">
                    <div className="cc-url-field">
                      <input
                        id="cc-store-slug"
                        autoComplete="off"
                        value={storeSlug}
                        onChange={(event) => {
                          setStoreSlug(event.target.value);
                          setSlugError("");
                        }}
                        placeholder="yourstore"
                      />
                      <span className="cc-url-suffix">.countercub.com</span>
                    </div>
                    <button type="submit" className="cc-secondary-btn cc-inline-login-btn">
                      Open <ArrowRight size={14} />
                    </button>
                  </div>
                  {slugError && (
                    <div className="cc-url-error" role="alert">
                      {slugError}
                    </div>
                  )}
                  <div className="cc-url-hint">Example: yourstore.countercub.com/login</div>
                </form>
              </div>

              <div className="cc-demo-card">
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
                      <span>
                        <strong>Store:</strong> {demoStoreName}
                        {demoCity.trim() ? ` (${demoCity.trim()})` : ""}
                      </span>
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
                        <label htmlFor="cc-demo-store">Business / Store Name *</label>
                        <input
                          id="cc-demo-store"
                          type="text"
                          required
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
                        <label htmlFor="cc-demo-email">Contact Email *</label>
                        <input
                          id="cc-demo-email"
                          type="email"
                          required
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
                    {demoError && (
                      <div className="cc-url-error" role="alert" style={{ marginTop: 10 }}>
                        {demoError}
                      </div>
                    )}
                    <button
                      type="submit"
                      className="cc-primary-btn"
                      disabled={demoSubmitting}
                      style={{ width: "100%", marginTop: 14 }}
                    >
                      {demoSubmitting
                        ? "Sending request..."
                        : demoPlan === "Free"
                          ? "Claim My Free Dashboard"
                          : `Book Free Demo (${demoPlan})`}{" "}
                      {!demoSubmitting && <ArrowRight size={15} />}
                    </button>
                  </form>
                )}
              </div>
            </div>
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
                      <ChevronDown size={17} />
                    </button>
                    {isOpen && <div className="cc-faq-a">{item.answer}</div>}
                  </div>
                );
              })}
            </div>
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
            <span>© {new Date().getFullYear()} CounterCub. All rights reserved.</span>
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
