"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coffee,
  Droplets,
  FileSpreadsheet,
  MapPin,
  Package,
  Pill,
  QrCode,
  Receipt,
  Search,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
} from "lucide-react";

export type FeatureSceneId = "pos" | "stock" | "payroll" | "b2b" | "b2c";
export type HeroModeId = "cafe" | "pharmacy" | "b2b" | "b2c";

/**
 * Runs an interval only while the element is visible on screen, the tab is active,
 * and the user has not enabled reduced motion.
 */
function useVisibleInterval(
  ref: RefObject<HTMLElement | null>,
  callback: () => void,
  delayMs: number
) {
  const cbRef = useRef(callback);
  cbRef.current = callback;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const el = ref.current;
    let isVisible = true;
    let timerId: number | null = null;

    const stop = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const sync = () => {
      if (isVisible && !document.hidden) {
        if (timerId === null) {
          timerId = window.setInterval(() => cbRef.current(), delayMs);
        }
      } else {
        stop();
      }
    };

    const onVisibility = () => sync();
    document.addEventListener("visibilitychange", onVisibility);

    const observer =
      el && "IntersectionObserver" in window
        ? new IntersectionObserver(
            ([entry]) => {
              isVisible = Boolean(entry?.isIntersecting);
              sync();
            },
            { threshold: 0.05 }
          )
        : null;
    if (el) observer?.observe(el);

    sync();

    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      observer?.disconnect();
    };
  }, [ref, delayMs]);
}

const LandingMini3DCity = dynamic(
  () => import("./LandingMini3DCity").then((m) => m.LandingMini3DCity),
  {
    ssr: false,
    loading: () => (
      <div className="cc-city-fallback">
        <div className="cc-city-fallback-bars" aria-hidden="true">
          <i style={{ height: "45%" }} />
          <i style={{ height: "76%" }} />
          <i style={{ height: "94%" }} />
          <i style={{ height: "62%" }} />
          <i style={{ height: "80%" }} />
        </div>
        <span>Loading 3D Business City…</span>
      </div>
    ),
  }
);

/* -------------------------------------------------------------------------- */
/* 01. POS & GST — Animated 3-Tap Counter Grid + Live UPI/WhatsApp Receipt     */
/* -------------------------------------------------------------------------- */
const POS_ITEMS = [
  { name: "Masala Chai", price: 30, qty: "×2" },
  { name: "Filter Coffee", price: 45, qty: "×2" },
  { name: "Paneer Puff", price: 55, qty: "×3" },
  { name: "Cold Brew", price: 110, qty: "×1" },
];

function PosGstScene() {
  const [step, setStep] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(sceneRef, () => setStep((s) => (s + 1) % 4), 1500);

  const totals = ["₹240", "₹420", "₹685", "₹840"];

  return (
    <div ref={sceneRef} className="cc-scene-pos">
      <div className="cc-pos-pad">
        <div className="cc-scene-mini-head">
          <span>
            <Coffee size={12} /> 3-Tap Counter POS
          </span>
          <span className="cc-scene-pill-blue">Rush Mode</span>
        </div>
        <div className="cc-pos-tiles">
          {POS_ITEMS.map((item, idx) => {
            const isTapped = step === idx;
            return (
              <motion.div
                key={item.name}
                className={`cc-pos-tile${isTapped ? " cc-pos-tile-active" : ""}`}
                animate={isTapped ? { scale: [1, 0.94, 1.03, 1] } : { scale: 1 }}
                transition={{ duration: 0.45 }}
              >
                <div className="cc-pos-tile-top">
                  <strong>{item.name}</strong>
                  <span>₹{item.price}</span>
                </div>
                <small>{isTapped ? `Tapped ${item.qty}` : "1-tap add"}</small>
                {isTapped && (
                  <motion.span
                    className="cc-tap-ripple"
                    initial={{ scale: 0.4, opacity: 0.85 }}
                    animate={{ scale: 1.9, opacity: 0 }}
                    transition={{ duration: 0.7 }}
                  />
                )}
              </motion.div>
            );
          })}
        </div>
      </div>

      <div className="cc-pos-receipt">
        <div className="cc-scene-mini-head">
          <span>
            <Receipt size={12} /> #CC-1048
          </span>
          <span className="cc-scene-pill-green">GSTIN Verified</span>
        </div>
        <div className="cc-receipt-lines">
          <div className="cc-receipt-row">
            <span>Subtotal + CGST/SGST</span>
            <b>{totals[step]}</b>
          </div>
          <div className="cc-receipt-qr">
            <div className="cc-qr-box">
              <QrCode size={28} />
              <motion.span
                className="cc-qr-scanline"
                animate={{ y: [-12, 12, -12] }}
                transition={{ duration: 2.1, repeat: Infinity, ease: "easeInOut" }}
              />
            </div>
            <div>
              <strong>UPI QR Ready</strong>
              <small>Auto-reconciled in 1s</small>
            </div>
          </div>
        </div>
        <motion.div
          key={step}
          className="cc-whatsapp-sent-toast"
          initial={{ opacity: 0, y: 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 360, damping: 24 }}
        >
          <CheckCircle2 size={13} />
          <span>WhatsApp PDF Bill Sent · {totals[step]}</span>
        </motion.div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 02. Stock & AI — Animated Price-Spike Sparkline + Live Stock Bars           */
/* -------------------------------------------------------------------------- */
function StockAiScene() {
  const [pulseTick, setPulseTick] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(sceneRef, () => setPulseTick((t) => (t + 1) % 2), 2400);

  return (
    <div ref={sceneRef} className="cc-scene-stock">
      <div className="cc-stock-radar-card">
        <div className="cc-scene-mini-head">
          <span>
            <Sparkles size={12} /> AI Expense Inflation Advisor
          </span>
          <motion.span
            className="cc-scene-pill-amber"
            animate={{ scale: [1, 1.06, 1] }}
            transition={{ duration: 1.8, repeat: Infinity }}
          >
            <AlertTriangle size={11} /> Milk +11% Spike
          </motion.span>
        </div>

        <div className="cc-sparkline-wrap">
          <svg viewBox="0 0 280 76" className="cc-sparkline-svg" aria-hidden="true">
            <defs>
              <linearGradient id="ccSpikeFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <path
              d="M 8 58 Q 52 54, 88 50 T 164 42 T 222 24 T 272 10 L 272 74 L 8 74 Z"
              fill="url(#ccSpikeFill)"
            />
            <motion.path
              d="M 8 58 Q 52 54, 88 50 T 164 42 T 222 24 T 272 10"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.4, ease: "easeOut" }}
            />
            <motion.circle
              cx="272"
              cy="10"
              r="5"
              fill="#f59e0b"
              animate={{ r: [4.5, 7, 4.5], opacity: [1, 0.65, 1] }}
              transition={{ duration: 1.6, repeat: Infinity }}
            />
          </svg>
          <div className="cc-sparkline-meta">
            <span>
              <TrendingUp size={12} /> Bulk lock saves <strong>₹4,200/mo</strong>
            </span>
            <small>Auto-detected from PO #418</small>
          </div>
        </div>
      </div>

      <div className="cc-stock-bars-grid">
        <div className="cc-stock-bar-card">
          <div className="cc-stock-bar-top">
            <span>
              <Package size={12} /> Arabica Beans
            </span>
            <b>{pulseTick === 0 ? "24.0 kg" : "23.4 kg"}</b>
          </div>
          <div className="cc-progress-track">
            <motion.div
              className="cc-progress-fill cc-fill-blue"
              animate={{ width: pulseTick === 0 ? "78%" : "72%" }}
              transition={{ duration: 0.7 }}
            />
          </div>
          <small>Recipe auto-deducted on bill</small>
        </div>

        <div className="cc-stock-bar-card">
          <div className="cc-stock-bar-top">
            <span>
              <FileSpreadsheet size={12} /> AI Smart Import
            </span>
            <b>350 SKUs</b>
          </div>
          <div className="cc-progress-track">
            <motion.div
              className="cc-progress-fill cc-fill-green"
              initial={{ width: "18%" }}
              animate={{ width: "100%" }}
              transition={{ duration: 1.2, ease: "easeOut" }}
            />
          </div>
          <small>Excel mapped · 1-click rollback</small>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 03. GPS Payroll — Pulsing 50m Store Geofence Radar + Auto Payslip           */
/* -------------------------------------------------------------------------- */
function GpsPayrollScene() {
  return (
    <div className="cc-scene-radar">
      <div className="cc-radar-map">
        <span className="cc-radar-zone-label">50m GPS Geofence</span>
        <motion.div
          className="cc-radar-ring cc-ring-outer"
          animate={{ scale: [0.95, 1.06, 0.95], opacity: [0.45, 0.85, 0.45] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
        />
        <div className="cc-radar-ring cc-ring-inner" />
        <motion.div
          className="cc-radar-sweep"
          animate={{ rotate: 360 }}
          transition={{ duration: 4.5, repeat: Infinity, ease: "linear" }}
        />
        <div className="cc-radar-store-pin" title="Store Center">
          <Store size={15} />
        </div>

        <motion.div
          className="cc-staff-pin cc-pin-1"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.15, type: "spring", stiffness: 260 }}
        >
          <span className="cc-pin-dot" /> Arjun · 18m
        </motion.div>
        <motion.div
          className="cc-staff-pin cc-pin-2"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.35, type: "spring", stiffness: 260 }}
        >
          <span className="cc-pin-dot" /> Priya · 12m
        </motion.div>
        <motion.div
          className="cc-staff-pin cc-pin-3"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.55, type: "spring", stiffness: 260 }}
        >
          <span className="cc-pin-dot" /> Karthik · 9m
        </motion.div>
      </div>

      <div className="cc-payroll-card">
        <div className="cc-scene-mini-head">
          <span>
            <MapPin size={12} /> Verified Payroll
          </span>
          <span className="cc-scene-pill-green">100% On-Site</span>
        </div>
        <div className="cc-payroll-rows">
          <div className="cc-payroll-row">
            <div>
              <strong>Arjun K.</strong>
              <small>26/26 shifts · 0 proxy</small>
            </div>
            <b>₹18,500</b>
          </div>
          <div className="cc-payroll-row">
            <div>
              <strong>Priya S.</strong>
              <small>26/26 shifts · Verified</small>
            </div>
            <b>₹26,000</b>
          </div>
        </div>
        <motion.div
          className="cc-whatsapp-sent-toast"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
        >
          <CheckCircle2 size={13} />
          <span>PDF Payslips Sent on WhatsApp</span>
        </motion.div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 05. B2C Mobile — 3D Smartphone Live Delivery Checklist & Empty Can Tracker  */
/* -------------------------------------------------------------------------- */
const B2C_DROPS = [
  { flat: "Flat B-402 · Priya S.", item: "2 × 20L Water Can", empty: "1 Empty Back", pay: "₹80 UPI" },
  { flat: "Flat A-108 · Karthik", item: "1 × Lunch Tiffin", empty: "1 Dabba Back", pay: "Adv Wallet" },
  { flat: "Flat C-205 · Meena", item: "2 × 20L Water Can", empty: "2 Empty Back", pay: "₹80 Paid" },
];

function B2cMobileScene() {
  const [doneIndex, setDoneIndex] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(
    sceneRef,
    () => setDoneIndex((i) => (i + 1) % B2C_DROPS.length),
    1800
  );

  const doneCount = 38 + doneIndex + 1;
  const pct = Math.round((doneCount / 42) * 100);

  return (
    <div ref={sceneRef} className="cc-scene-mobile">
      <motion.div
        className="cc-phone-mockup"
        initial={{ rotateY: -6, rotateX: 3 }}
        animate={{ rotateY: [-6, -2, -6], rotateX: [3, 1, 3] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      >
        <div className="cc-phone-notch" aria-hidden="true" />
        <div className="cc-phone-head">
          <div>
            <strong>
              <Droplets size={12} /> Tower B · Morning Route
            </strong>
            <small>100% Phone-First · No Laptop</small>
          </div>
          <span className="cc-scene-pill-blue">{doneCount}/42</span>
        </div>

        <div className="cc-progress-track" style={{ marginBottom: 10 }}>
          <motion.div
            className="cc-progress-fill cc-fill-blue"
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.45 }}
          />
        </div>

        <div className="cc-phone-drops">
          {B2C_DROPS.map((drop, idx) => {
            const isDelivered = idx <= doneIndex;
            const isJustTapped = idx === doneIndex;
            return (
              <motion.div
                key={drop.flat}
                className={`cc-phone-drop-card${isJustTapped ? " cc-phone-drop-active" : ""}`}
                animate={isJustTapped ? { scale: [1, 0.97, 1.02, 1] } : { scale: 1 }}
                transition={{ duration: 0.4 }}
              >
                <div>
                  <strong>{drop.flat}</strong>
                  <small>
                    {drop.item} · <b>{drop.empty}</b>
                  </small>
                </div>
                <span className={`cc-drop-status${isDelivered ? " cc-drop-done" : ""}`}>
                  {isDelivered ? `✓ ${drop.pay}` : "1-Tap Drop"}
                </span>
              </motion.div>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Compact Animated Mini-Previews for the 3 Operating Mode Cards              */
/* -------------------------------------------------------------------------- */
const MODE_POS_BILLS = [
  {
    bill: "#CC-1048",
    lines: [
      ["Masala Chai ×2", "₹60"],
      ["Paneer Puff ×2", "₹110"],
    ],
    total: "₹179",
  },
  {
    bill: "#RX-2094",
    lines: [
      ["Paracetamol 650", "₹32"],
      ["Vitamin C Strip", "₹95"],
    ],
    total: "₹133",
  },
  {
    bill: "#RT-5120",
    lines: [
      ["Cotton Kurta", "₹899"],
      ["Carry Bag", "₹10"],
    ],
    total: "₹954",
  },
];

export function ModePosMiniPreview() {
  const [idx, setIdx] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(
    sceneRef,
    () => setIdx((i) => (i + 1) % MODE_POS_BILLS.length),
    2600
  );

  const bill = MODE_POS_BILLS[idx];

  return (
    <div ref={sceneRef} className="cc-mode-mini-stage cc-mode-mini-printer" aria-label="Animated POS receipt printing preview">
      <div className="cc-printer-body">
        <span className="cc-printer-led" />
        <span className="cc-printer-slot" />
      </div>
      <div className="cc-receipt-clip">
        <AnimatePresence mode="wait">
          <motion.div
            key={bill.bill}
            className="cc-receipt-paper"
            initial={{ y: "-100%" }}
            animate={{ y: "0%" }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="cc-receipt-paper-head">
              <b>GST INVOICE</b>
              <span>{bill.bill}</span>
            </div>
            {bill.lines.map(([name, amt]) => (
              <div className="cc-receipt-paper-line" key={name}>
                <span>{name}</span>
                <span>{amt}</span>
              </div>
            ))}
            <div className="cc-receipt-paper-total">
              <span>Total incl. GST</span>
              <b>{bill.total}</b>
            </div>
            <motion.span
              className="cc-receipt-stamp"
              initial={{ scale: 1.8, opacity: 0, rotate: -18 }}
              animate={{ scale: 1, opacity: 1, rotate: -12 }}
              transition={{ delay: 0.85, type: "spring", stiffness: 300, damping: 16 }}
            >
              PAID · UPI
            </motion.span>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

const MINI_TOWERS = [
  { height: 52, color: "#3b82f6", delay: 0.0 },
  { height: 42, color: "#6366f1", delay: 0.12 },
  { height: 78, color: "#2563eb", delay: 0.24 },
  { height: 60, color: "#10b981", delay: 0.36 },
  { height: 48, color: "#0ea5e9", delay: 0.48 },
];

export function ModeCityMiniPreview() {
  return (
    <div className="cc-mode-mini-stage cc-mode-mini-city" aria-label="Animated 3D city wholesale preview">
      <span className="cc-mode-city-pill">
        <i /> 38 Stores Live
      </span>
      <div className="cc-mode-city-skyline">
        {MINI_TOWERS.map((tower, i) => (
          <motion.div
            key={i}
            className="cc-mode-tower"
            style={{
              height: `${tower.height}px`,
              background: `linear-gradient(180deg, ${tower.color}, #1d4ed8)`,
              transformOrigin: "bottom center",
            }}
            initial={{ scaleY: 0.08, opacity: 0.35 }}
            whileInView={{ scaleY: 1, opacity: 1 }}
            viewport={{ once: true, amount: 0.3 }}
            animate={{
              scaleY: [1, 1.07, 1],
            }}
            transition={{
              scaleY: {
                delay: 0.7 + tower.delay,
                duration: 2.6 + i * 0.25,
                repeat: Infinity,
                ease: "easeInOut",
              },
              opacity: { delay: tower.delay, duration: 0.45 },
            }}
          >
            <span className="cc-mode-tower-windows" aria-hidden="true" />
            <motion.span
              className="cc-mode-tower-beacon"
              animate={{ opacity: [0.45, 1, 0.45], scale: [0.9, 1.2, 0.9] }}
              transition={{ duration: 1.8, delay: tower.delay, repeat: Infinity }}
            />
          </motion.div>
        ))}
      </div>
      <div className="cc-mode-city-road" aria-hidden="true">
        <motion.span
          className="cc-mode-city-van"
          animate={{ x: ["-15%", "115%"] }}
          transition={{ duration: 4.2, repeat: Infinity, ease: "linear" }}
        />
      </div>
    </div>
  );
}

// Route stops in SVG viewBox coordinates (0 0 220 110)
const ROUTE_STOPS = [
  { x: 22, y: 80, label: "Depot", ly: 98 },
  { x: 70, y: 34, label: "A-108", ly: 21 },
  { x: 124, y: 78, label: "B-402", ly: 96 },
  { x: 176, y: 30, label: "C-205", ly: 17 },
  { x: 202, y: 80, label: "D-11", ly: 98 },
];
const ROUTE_PATH = "M 22 80 C 36 48, 52 34, 70 34 S 108 78, 124 78 S 160 30, 176 30 S 198 58, 202 80";

export function ModeB2cMiniPreview() {
  const [stop, setStop] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(
    sceneRef,
    () => setStop((s) => (s + 1) % ROUTE_STOPS.length),
    1500
  );

  const current = ROUTE_STOPS[stop];
  const delivered = 38 + stop;

  return (
    <div ref={sceneRef} className="cc-mode-mini-stage cc-mode-mini-route" aria-label="Animated B2C delivery route map preview">
      <svg viewBox="0 0 220 110" className="cc-route-svg" aria-hidden="true">
        <path d={ROUTE_PATH} className="cc-route-path-bg" />
        <motion.path
          d={ROUTE_PATH}
          className="cc-route-path-done"
          initial={false}
          animate={{ pathLength: stop / (ROUTE_STOPS.length - 1) }}
          transition={{ duration: 0.9, ease: "easeInOut" }}
        />
        {ROUTE_STOPS.map((s, i) => {
          const done = i <= stop;
          return (
            <g key={s.label}>
              <motion.circle
                cx={s.x}
                cy={s.y}
                r={i === 0 ? 6 : 5.5}
                animate={{ fill: done ? "#10b981" : "#ffffff", stroke: done ? "#059669" : "#93c5fd" }}
                strokeWidth={2}
                transition={{ duration: 0.3 }}
              />
              <text x={s.x} y={s.ly} textAnchor="middle" className="cc-route-label">
                {s.label}
              </text>
            </g>
          );
        })}
        <motion.g
          initial={false}
          animate={{ x: current.x, y: current.y }}
          transition={{ duration: 0.9, ease: "easeInOut" }}
        >
          <circle r="9" className="cc-route-scooter-halo" />
          <circle r="5" className="cc-route-scooter" />
        </motion.g>
      </svg>
      <div className="cc-route-hud">
        <span>
          <Droplets size={10} /> {delivered}/42 drops
        </span>
        <motion.b
          key={stop}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          {stop === 0 ? "Route started" : `✓ ${current.label} · Delivered`}
        </motion.b>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4 Distinct Animated Workspaces for the Hero DashboardPreview               */
/* -------------------------------------------------------------------------- */
const HERO_CAFE_MENU = [
  { name: "Masala Chai", price: 30, tag: "Hot" },
  { name: "Filter Coffee", price: 45, tag: "Hot" },
  { name: "Paneer Puff", price: 55, tag: "Snack" },
  { name: "Cold Brew", price: 110, tag: "Iced" },
  { name: "Veg Roll", price: 70, tag: "Snack" },
  { name: "Croissant", price: 95, tag: "Bake" },
];

function HeroCafeWorkspace() {
  const [tapIdx, setTapIdx] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(
    sceneRef,
    () => setTapIdx((i) => (i + 1) % HERO_CAFE_MENU.length),
    1500
  );

  const currentItem = HERO_CAFE_MENU[tapIdx];
  const itemSubtotal = currentItem.price * 2 + 45;
  const payableTotal = Math.round(itemSubtotal * 1.05);

  return (
    <div ref={sceneRef} className="cc-hero-ws cc-hero-ws-cafe">
      <div className="cc-hero-ws-head">
        <div>
          <span className="cc-dash-eyebrow cc-eyebrow-amber">CAFE COUNTER TERMINAL</span>
          <h3>Brew &amp; Bean · Live Register</h3>
        </div>
        <span className="cc-hero-ws-badge cc-ws-badge-amber">
          <Coffee size={11} /> 126 Orders
        </span>
      </div>

      <div className="cc-hero-cafe-grid">
        <div className="cc-hero-cafe-pad">
          {HERO_CAFE_MENU.map((item, idx) => {
            const active = idx === tapIdx;
            return (
              <motion.div
                key={item.name}
                className={`cc-hero-cafe-tile${active ? " cc-hero-cafe-tile-active" : ""}`}
                animate={active ? { scale: [1, 0.94, 1.03, 1] } : { scale: 1 }}
                transition={{ duration: 0.42 }}
              >
                <small>{item.tag}</small>
                <strong>{item.name}</strong>
                <span>₹{item.price}</span>
              </motion.div>
            );
          })}
        </div>

        <div className="cc-hero-cafe-ticket">
          <div className="cc-hero-ticket-top">
            <span>Bill #CC-1048</span>
            <motion.i
              className="cc-hero-kot-pill"
              animate={{ opacity: [0.65, 1, 0.65] }}
              transition={{ duration: 1.6, repeat: Infinity }}
            >
              <Clock size={9} /> KOT Prep
            </motion.i>
          </div>
          <div className="cc-hero-ticket-lines">
            <div>
              <span>2× {HERO_CAFE_MENU[tapIdx].name}</span>
              <b>₹{HERO_CAFE_MENU[tapIdx].price * 2}</b>
            </div>
            <div>
              <span>1× Filter Coffee</span>
              <b>₹45</b>
            </div>
            <div className="cc-hero-ticket-gst">
              <span>CGST + SGST (5%)</span>
              <b>incl.</b>
            </div>
          </div>
          <div className="cc-hero-ticket-total">
            <span>Payable</span>
            <motion.strong
              key={tapIdx}
              initial={{ scale: 0.9, opacity: 0.5 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 360, damping: 20 }}
            >
              ₹{payableTotal}
            </motion.strong>
          </div>
          <div className="cc-hero-ticket-cta">
            <QrCode size={11} /> UPI + WhatsApp Sent
          </div>
        </div>
      </div>
    </div>
  );
}

const HERO_PHARMA_ROWS = [
  { name: "Amoxicillin 500mg", batch: "#AM24", exp: "04/27", stock: "18 box", status: "OK" },
  { name: "Paracetamol 650mg", batch: "#PC19", exp: "01/27", stock: "04 box", status: "LOW" },
  { name: "Vitamin D3 Sachet", batch: "#VD08", exp: "08/27", stock: "42 pcs", status: "OK" },
];

function HeroPharmacyWorkspace() {
  const [matchIdx, setMatchIdx] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(
    sceneRef,
    () => setMatchIdx((i) => (i + 1) % HERO_PHARMA_ROWS.length),
    1900
  );

  return (
    <div ref={sceneRef} className="cc-hero-ws cc-hero-ws-pharma">
      <div className="cc-hero-ws-head">
        <div>
          <span className="cc-dash-eyebrow cc-eyebrow-teal">PHARMACY &amp; GST DESK</span>
          <h3>CarePlus · Batch &amp; Expiry</h3>
        </div>
        <span className="cc-hero-ws-badge cc-ws-badge-teal">
          <Pill size={11} /> 194 GST Bills
        </span>
      </div>

      <div className="cc-hero-search">
        <Search size={12} />
        <span>Searching: </span>
        <motion.b
          key={matchIdx}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          {HERO_PHARMA_ROWS[matchIdx].name}
        </motion.b>
        <i className="cc-hero-caret" aria-hidden="true" />
      </div>

      <div className="cc-hero-pharma-list">
        {HERO_PHARMA_ROWS.map((row, idx) => {
          const active = idx === matchIdx;
          const isLow = row.status === "LOW";
          return (
            <div
              key={row.batch}
              className={`cc-hero-pharma-row${active ? " cc-hero-pharma-row-active" : ""}`}
            >
              <div>
                <strong>{row.name}</strong>
                <small>
                  Batch {row.batch} · {row.stock}
                </small>
              </div>
              <span className={`cc-exp-pill${isLow ? " cc-exp-warn" : ""}`}>
                EXP {row.exp}
              </span>
              <span className={`cc-pharma-tag${isLow ? " cc-pharma-low" : ""}`}>
                {isLow ? "PO Alert" : "In Stock"}
              </span>
            </div>
          );
        })}
      </div>

      <div className="cc-hero-pharma-foot">
        <span>
          <Receipt size={12} /> Tax Invoice <b>#RX-2094</b> · ₹1,420
        </span>
        <span className="cc-hero-pharma-sent">
          <CheckCircle2 size={11} /> WhatsApp PDF
        </span>
      </div>
    </div>
  );
}

const HERO_B2B_TOWERS = [34, 52, 76, 48, 66];

function HeroB2bWorkspace() {
  return (
    <div className="cc-hero-ws cc-hero-ws-b2b">
      <div className="cc-hero-ws-head">
        <div>
          <span className="cc-dash-eyebrow cc-eyebrow-indigo">WHOLESALE &amp; 3D CITY</span>
          <h3>Royal Hub · Route Dispatch</h3>
        </div>
        <span className="cc-hero-ws-badge cc-ws-badge-indigo">
          <Truck size={11} /> 4 Vans Active
        </span>
      </div>

      <div className="cc-hero-b2b-kpis">
        <div>
          <small>Today Dispatch</small>
          <strong>₹96,400</strong>
        </div>
        <div>
          <small>Client Stores</small>
          <strong>38 Live</strong>
        </div>
        <div>
          <small>Due Ledger</small>
          <strong className="cc-b2b-warn">₹14,200</strong>
        </div>
      </div>

      <div className="cc-hero-b2b-lower">
        <div className="cc-hero-b2b-city">
          <div className="cc-hero-city-bars">
            {HERO_B2B_TOWERS.map((h, i) => (
              <motion.span
                key={i}
                className="cc-hero-city-bar"
                style={{ height: `${h}%`, transformOrigin: "bottom center" }}
                initial={{ scaleY: 0.15 }}
                animate={{ scaleY: [0.92, 1.04, 0.92] }}
                transition={{
                  duration: 2.4 + i * 0.2,
                  delay: i * 0.12,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
            ))}
          </div>
          <div className="cc-hero-city-road">
            <motion.i
              animate={{ x: ["-12%", "112%"] }}
              transition={{ duration: 3.4, repeat: Infinity, ease: "linear" }}
            />
          </div>
          <small>3D Business City</small>
        </div>

        <div className="cc-hero-b2b-ledger">
          <div className="cc-hero-ledger-row">
            <span>Green Mart</span>
            <b className="cc-led-blue">Dispatched</b>
          </div>
          <div className="cc-hero-ledger-row">
            <span>City Medical</span>
            <b className="cc-led-amber">PDF Ready</b>
          </div>
          <div className="cc-hero-ledger-row">
            <span>Metro Cafe</span>
            <b className="cc-led-green">Paid ₹0</b>
          </div>
        </div>
      </div>
    </div>
  );
}

const HERO_B2C_DROPS = [
  { flat: "B-402 · Priya", info: "2 × 20L · 1 Back", pay: "₹80 UPI" },
  { flat: "A-108 · Karthik", info: "1 × Tiffin · Wallet", pay: "Paid" },
  { flat: "C-205 · Meena", info: "2 × 20L · 2 Back", pay: "₹80 Cash" },
];

function HeroB2cWorkspace() {
  const [step, setStep] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);

  useVisibleInterval(
    sceneRef,
    () => setStep((s) => (s + 1) % HERO_B2C_DROPS.length),
    1700
  );

  const doneCount = 38 + step + 1;

  return (
    <div ref={sceneRef} className="cc-hero-ws cc-hero-ws-b2c">
      <div className="cc-hero-ws-head">
        <div>
          <span className="cc-dash-eyebrow cc-eyebrow-sky">MOBILE-FIRST B2C ROUTE</span>
          <h3>AquaPure · Tower B Drops</h3>
        </div>
        <span className="cc-hero-ws-badge cc-ws-badge-sky">
          <Droplets size={11} /> {doneCount}/42 Done
        </span>
      </div>

      <div className="cc-hero-b2c-layout">
        <div className="cc-hero-mini-phone">
          <div className="cc-hero-mini-notch" aria-hidden="true" />
          <div className="cc-progress-track" style={{ height: 5, marginBottom: 7 }}>
            <motion.div
              className="cc-progress-fill cc-fill-blue"
              animate={{ width: `${Math.round((doneCount / 42) * 100)}%` }}
              transition={{ duration: 0.4 }}
            />
          </div>
          {HERO_B2C_DROPS.map((drop, i) => {
            const done = i <= step;
            return (
              <motion.div
                key={drop.flat}
                className={`cc-hero-phone-item${i === step ? " cc-hero-phone-item-active" : ""}`}
                animate={i === step ? { scale: [1, 0.96, 1.02, 1] } : { scale: 1 }}
                transition={{ duration: 0.35 }}
              >
                <div>
                  <strong>{drop.flat}</strong>
                  <small>{drop.info}</small>
                </div>
                <span className={`cc-hero-drop-pill${done ? " cc-hero-drop-done" : ""}`}>
                  {done ? `✓ ${drop.pay}` : "Drop"}
                </span>
              </motion.div>
            );
          })}
        </div>

        <div className="cc-hero-b2c-stats">
          <div className="cc-hero-stat-tile">
            <small>Collected Today</small>
            <strong>₹4,860</strong>
            <span className="cc-positive">↗ UPI &amp; Cash</span>
          </div>
          <div className="cc-hero-stat-tile">
            <small>Empty Cans Out</small>
            <strong>19 Jars</strong>
            <span className="cc-warning">Auto-tracked</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HeroModeWorkspace({ activeMode }: { activeMode: HeroModeId }) {
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={activeMode}
        className="cc-hero-ws-anim"
        initial={{ opacity: 0, y: 10, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.985 }}
        transition={{ duration: 0.24, ease: "easeOut" }}
      >
        {activeMode === "cafe" && <HeroCafeWorkspace />}
        {activeMode === "pharmacy" && <HeroPharmacyWorkspace />}
        {activeMode === "b2b" && <HeroB2bWorkspace />}
        {activeMode === "b2c" && <HeroB2cWorkspace />}
      </motion.div>
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/* Root Switcher with AnimatePresence                                          */
/* -------------------------------------------------------------------------- */
export function LandingFeatureScenes({ activeTab }: { activeTab: FeatureSceneId }) {
  return (
    <div className="cc-scene-stage">
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          className="cc-scene-motion-frame"
          initial={{ opacity: 0, y: 12, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.985 }}
          transition={{ duration: 0.26, ease: "easeOut" }}
        >
          {activeTab === "pos" && <PosGstScene />}
          {activeTab === "stock" && <StockAiScene />}
          {activeTab === "payroll" && <GpsPayrollScene />}
          {activeTab === "b2b" && <LandingMini3DCity />}
          {activeTab === "b2c" && <B2cMobileScene />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default LandingFeatureScenes;
