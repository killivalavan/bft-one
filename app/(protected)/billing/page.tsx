"use client";

import { useEffect, useState, useMemo, useRef, useCallback, useDeferredValue } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCart,
  totalCents,
  loadHeldBillsFromStorage,
  saveHeldBillsToStorage,
  type CartItem,
  type HeldBill,
} from "@/store/cart";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils/cn";
import { useTenant } from "@/lib/context/TenantContext";
import { useProfile } from "@/lib/hooks/useProfile";
import { usePosCatalog } from "@/lib/hooks/usePosCatalog";
import { useChannelInventory } from "@/lib/hooks/useChannelInventory";
import { resolveProductInventoryMetrics } from "@/lib/services/channelInventoryEngine";
import {
  usePosCustomerLookup,
  type PosCustomerLookupMatch,
} from "@/lib/hooks/useCustomerDirectory";
import {
  DEFAULT_LOYALTY_CONFIG,
  computeEarnedPoints,
  computeRedeemDiscountCents,
  sanitizeMobileInput,
  validateIndianMobile,
} from "@/lib/services/customerLoyaltyEngine";
import {
  allocateLocalOfflineOrderNumbers,
  formatTokenNumber,
  syncLocalOrderCounterFloor,
} from "@/lib/services/posOrderSequence";
import {
  DEFAULT_MAX_STAFF_DISCOUNT_PCT,
  isOrderCancelled,
  validatePaymentSplit,
} from "@/lib/services/posOrderIntegrity";
import {
  Search,
  X,
  Plus,
  Minus,
  Trash2,
  ShoppingBag,
  Receipt,
  CreditCard,
  QrCode,
  Banknote,
  Printer,
  Download,
  Grid,
  List,
  ArrowRight,
  Hash,
  Coffee,
  Zap,
  CheckCircle2,
  Phone,
  MessageCircle,
  Copy,
  Check,
  ExternalLink,
  Shield,
  Menu,
  User,
  ChevronDown,
  ChevronUp,
  Package,
  SlidersHorizontal,
  Star,
  PauseCircle,
  PlayCircle,
  History,
  Percent,
  Ban,
  ChefHat,
} from "lucide-react";
import { getBusinessStoreId } from "@/lib/utils/storeIdGenerator";
import { BoldFilledLock } from "@/components/ui/BoldFilledLock";
import { InvoiceDetailsModal } from "@/components/billing/InvoiceDetailsModal";
import { SyncStatusBadge } from "@/components/offline/SyncStatusBadge";
import {
  STORES,
  getItemsByTenant,
  bulkPutItems,
  putItem,
  type LocalProduct,
  type LocalCategory,
  type LocalOrder,
  type LocalOrderItem,
} from "@/lib/offline/db";
import { enqueueSyncOperation } from "@/lib/offline/syncEngine";
import { getAuthHeaders, getLocalUserId } from "@/lib/auth/clientAuth";

type Category = {
  id: string;
  name: string;
  icon_emoji: string;
};

type Product = {
  id: string;
  name: string;
  price_cents: number;
  category_id: string | null;
  unit_label: string;
  subtitle: string;
};

type CompletedOrder = {
  orderId: string;
  tokenNumber?: number;
  items: CartItem[];
  subtotalCents: number;
  taxCents: number;
  discountCents?: number;
  manualDiscountCents?: number;
  loyaltyDiscountCents?: number;
  totalCents: number;
  pointsEarned?: number;
  pointsRedeemed?: number;
  paymentMode: string;
  paymentSplit?: { cash_cents: number; upi_cents: number } | null;
  orderType?: "takeaway" | "dine_in";
  notes?: string;
  customerName: string;
  customerPhone?: string;
  tableNumber?: string;
  date: string;
};

function formatMoney(cents: number, sym = "₹"): string {
  const rupees = cents / 100;
  return Number.isInteger(rupees) ? `${sym}${rupees}` : `${sym}${rupees.toFixed(2)}`;
}

function getCategoryAccentClass(categoryName?: string | null): string {
  const s = String(categoryName || "").toLowerCase();
  if (s.includes("green")) return "bg-emerald-400";
  if (s.includes("lassi") || s.includes("shake")) return "bg-violet-400";
  if (s.includes("summer") || s.includes("cooler") || s.includes("drink") || s.includes("juice")) {
    return "bg-sky-400";
  }
  if (s.includes("coffee")) return "bg-orange-400";
  if (s.includes("snack") || s.includes("cake") || s.includes("bakery")) return "bg-rose-400";
  if (s.includes("tea") || s.includes("bft") || s.includes("chai") || s.includes("special")) {
    return "bg-amber-400";
  }
  return "bg-blue-400";
}

function RetailBillingView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { business, isModuleEnabled } = useTenant();
  const { flags } = useProfile();
  const { storeId } = getBusinessStoreId(business);
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";
  const isAdmin = Boolean(flags?.isAdmin || flags?.isSuperAdmin);
  const isPosInventoryOn = isModuleEnabled
    ? isModuleEnabled("pos_inventory_enabled")
    : false;

  // Cloud catalog + live POS inventory (only fetched when Inventory ON)
  const { data: cloudCatalog, isLoading: cloudLoading } = usePosCatalog(bizId);
  const { data: posInvData } = useChannelInventory(
    isPosInventoryOn ? bizId : undefined,
    "pos"
  );

  // Instant IndexedDB warm-start state
  const [localCategories, setLocalCategories] = useState<Category[]>([]);
  const [localProducts, setLocalProducts] = useState<Product[]>([]);
  const [activeCat, setActiveCat] = useState<string>("cat-all");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [viewMode, setViewMode] = useState<"grid" | "compact">("grid");
  const [recentSoldIds, setRecentSoldIds] = useState<string[]>([]);
  const [visibleMenuCount, setVisibleMenuCount] = useState(40);
  const menuLoadMoreRef = useRef<HTMLDivElement>(null);

  // Cart store
  const items = useCart((s) => s.items);
  const increment = useCart((s) => s.increment);
  const decrement = useCart((s) => s.decrement);
  const removeItem = useCart((s) => s.removeItem);
  const clear = useCart((s) => s.clear);
  const loadItems = useCart((s) => s.loadItems);

  // Checkout controls
  const [showCustomerStrip, setShowCustomerStrip] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<PosCustomerLookupMatch | null>(null);
  const [redeemPointsEnabled, setRedeemPointsEnabled] = useState(false);
  const [orderType, setOrderType] = useState<"takeaway" | "dine_in">("takeaway");
  const [tableNumber, setTableNumber] = useState("");
  const [kitchenNote, setKitchenNote] = useState("");
  const [paymentMode, setPaymentMode] = useState<"upi" | "cash" | "card" | "split">("upi");
  const [splitCashInput, setSplitCashInput] = useState<string>("");
  const [cashTendered, setCashTendered] = useState<string>("");
  const [applyGst, setApplyGst] = useState(false);
  const [showDiscountBox, setShowDiscountBox] = useState(false);
  const [discountMode, setDiscountMode] = useState<"flat" | "pct">("flat");
  const [discountInput, setDiscountInput] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  // Hold / Park & Recent Bills state
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [showHeldPopover, setShowHeldPopover] = useState(false);
  const [showRecentDrawer, setShowRecentDrawer] = useState(false);
  const [recentOrders, setRecentOrders] = useState<LocalOrder[]>([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [voidTarget, setVoidTarget] = useState<LocalOrder | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [isVoiding, setIsVoiding] = useState(false);

  // Modals & sheets
  const [showQrModal, setShowQrModal] = useState(false);
  const [upiQrDataUrl, setUpiQrDataUrl] = useState("");
  const [showMobileCartSheet, setShowMobileCartSheet] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(null);
  const [printMode, setPrintMode] = useState<"receipt" | "kot">("receipt");
  const [modalPhone, setModalPhone] = useState("");
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [invoiceModalData, setInvoiceModalData] = useState<CompletedOrder | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // 1. Instant IndexedDB warm start (0ms offline paint)
  useEffect(() => {
    let mounted = true;
    if (!bizId || bizId === "default") return;
    (async () => {
      try {
        const [cats, prods] = await Promise.all([
          getItemsByTenant<LocalCategory>(STORES.categories, bizId),
          getItemsByTenant<LocalProduct>(STORES.products, bizId),
        ]);
        if (!mounted) return;
        if (cats.length > 0) {
          setLocalCategories(
            cats.map((c) => ({
              id: c.id,
              name: c.name,
              icon_emoji: c.icon_emoji || "☕",
            }))
          );
        }
        if (prods.length > 0) {
          setLocalProducts(
            prods
              .filter((p) => p.active !== false)
              .map((p) => ({
                id: p.id,
                name: p.name,
                price_cents: p.price_cents,
                category_id: p.category_id || null,
                unit_label: p.unit_label || "Pcs",
                subtitle: p.subtitle || "",
              }))
          );
        }
      } catch {
        // IndexedDB warm start is best-effort
      }
    })();
    return () => {
      mounted = false;
    };
  }, [bizId]);

  // Prefer authoritative cloud catalog when loaded, otherwise IndexedDB warm-start
  const products: Product[] = useMemo(() => {
    if (cloudCatalog && cloudCatalog.products.length > 0) {
      return cloudCatalog.products
        .filter((p) => p.active !== false)
        .map((p) => ({
          id: p.id,
          name: p.name,
          price_cents: p.price_cents,
          category_id: p.category_id || null,
          unit_label: p.unit_label || "Pcs",
          subtitle: p.subtitle || "",
        }));
    }
    return localProducts;
  }, [cloudCatalog, localProducts]);

  const categories: Category[] = useMemo(() => {
    const source =
      cloudCatalog && cloudCatalog.categories.length > 0
        ? cloudCatalog.categories.map((c) => ({
          id: c.id,
          name: c.name,
          icon_emoji: c.icon_emoji || "☕",
        }))
        : localCategories;
    const populatedIds = new Set(
      products.map((p) => p.category_id).filter((id): id is string => Boolean(id))
    );
    const nonEmptySource = source.filter((c) => populatedIds.has(c.id));
    return [
      { id: "cat-all", name: "All Menu", icon_emoji: "" },
      ...(recentSoldIds.length > 0 ? [{ id: "cat-recent", name: "Recent", icon_emoji: "" }] : []),
      ...nonEmptySource,
    ];
  }, [cloudCatalog, localCategories, products, recentSoldIds.length]);

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  // Live stock badges & available unit caps (only computed when Cafe POS Inventory is ON)
  const { stockBadgeByProductId, availableStockByProductId } = useMemo(() => {
    const badges = new Map<string, { status: "ok" | "low" | "out"; label: string }>();
    const caps = new Map<string, number>();
    if (!isPosInventoryOn || !posInvData?.enabled) {
      return { stockBadgeByProductId: badges, availableStockByProductId: caps };
    }
    const materials = posInvData.materials || [];
    const recipes = posInvData.recipes || [];
    for (const p of products) {
      const m = resolveProductInventoryMetrics({
        inventoryEnabled: true,
        product: { id: p.id, name: p.name, making_cost: 0, unit: p.unit_label },
        materials,
        recipes,
      });
      if (m.trackingMode === "none" || m.availableUnits === null) continue;
      caps.set(p.id, Math.max(0, Math.floor(m.availableUnits)));
      if (m.stockStatus === "out") {
        badges.set(p.id, { status: "out", label: "Out" });
      } else if (m.stockStatus === "low") {
        badges.set(p.id, { status: "low", label: `Low: ${m.availableUnits}` });
      }
    }
    return { stockBadgeByProductId: badges, availableStockByProductId: caps };
  }, [isPosInventoryOn, posInvData, products]);

  // Seed recently sold product IDs from localStorage + IndexedDB order history
  useEffect(() => {
    let active = true;
    if (!bizId || bizId === "default") return;
    const storageKey = `bftone_pos_recent_sold_${bizId}`;
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRecentSoldIds(parsed.map(String).slice(0, 24));
        }
      }
    } catch {
      // Ignore storage errors
    }

    (async () => {
      try {
        const [orders, orderItems] = await Promise.all([
          getItemsByTenant<LocalOrder>(STORES.orders, bizId),
          getItemsByTenant<LocalOrderItem>(STORES.order_items, bizId),
        ]);
        if (!active || orders.length === 0) return;
        const orderTimeById = new Map<string, string>();
        for (const o of orders) {
          if (!isOrderCancelled(o.status)) orderTimeById.set(o.id, o.created_at || "");
        }
        const sortedItems = [...orderItems]
          .filter((it) => orderTimeById.has(it.order_id))
          .sort((a, b) =>
            (orderTimeById.get(b.order_id) || "").localeCompare(
              orderTimeById.get(a.order_id) || ""
            )
          );
        const ids: string[] = [];
        const seen = new Set<string>();
        for (const it of sortedItems) {
          if (!it.product_id || seen.has(it.product_id)) continue;
          seen.add(it.product_id);
          ids.push(it.product_id);
          if (ids.length >= 24) break;
        }
        if (active && ids.length > 0) {
          setRecentSoldIds((prev) => {
            const merged = Array.from(new Set([...prev, ...ids])).slice(0, 24);
            try {
              window.localStorage.setItem(storageKey, JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
      } catch {
        // Best-effort IndexedDB seed
      }
    })();
    return () => {
      active = false;
    };
  }, [bizId]);

  const recentSoldProducts = useMemo(() => {
    if (recentSoldIds.length === 0) return [];
    const byId = new Map(products.map((p) => [p.id, p]));
    return recentSoldIds
      .map((id) => byId.get(id))
      .filter((p): p is Product => Boolean(p));
  }, [products, recentSoldIds]);

  // Filtered menu items (uses deferredSearchQuery for smooth typing on large menus)
  const filteredProducts = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    // Searching always searches the full catalog so cashiers never miss an item while filtered
    const baseList = !q && activeCat === "cat-recent" ? recentSoldProducts : products;
    return baseList.filter((p) => {
      if (!q && activeCat !== "cat-all" && activeCat !== "cat-recent" && p.category_id !== activeCat) {
        return false;
      }
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.unit_label.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, recentSoldProducts, activeCat, deferredSearchQuery]);

  // Progressive lazy-render window (40 items at a time)
  const filterResetKey = `${activeCat}|${deferredSearchQuery}`;
  const [lastFilterResetKey, setLastFilterResetKey] = useState(filterResetKey);
  if (filterResetKey !== lastFilterResetKey) {
    setLastFilterResetKey(filterResetKey);
    setVisibleMenuCount(40);
  }

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleMenuCount),
    [filteredProducts, visibleMenuCount]
  );

  useEffect(() => {
    const el = menuLoadMoreRef.current;
    if (!el || visibleMenuCount >= filteredProducts.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleMenuCount((c) => Math.min(filteredProducts.length, c + 40));
        }
      },
      { rootMargin: "240px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleMenuCount, filteredProducts.length]);

  // Cart totals + loyalty points lookup & redemption
  const lookupQuery =
    customerPhone.trim().length >= 3
      ? customerPhone.trim()
      : customerName.trim().length >= 3
        ? customerName.trim()
        : "";
  const { data: lookupData } = usePosCustomerLookup(bizId, lookupQuery);
  const loyaltyConfig = lookupData?.loyaltyConfig || DEFAULT_LOYALTY_CONFIG;
  const customerSuggestions = useMemo(() => {
    if (!lookupQuery || !lookupData?.matches) return [];
    return lookupData.matches.filter((m) => m.id !== selectedCustomer?.id);
  }, [lookupData?.matches, lookupQuery, selectedCustomer?.id]);

  const cartList = useMemo(() => Object.values(items), [items]);
  const rawSubtotalCents = useMemo(() => totalCents(items), [items]);
  const cartCount = useMemo(
    () => cartList.reduce((sum, i) => sum + i.qty, 0),
    [cartList]
  );
  const taxCents = applyGst ? Math.round(rawSubtotalCents * 0.05) : 0;
  const maxRedeemPreview = useMemo(
    () =>
      selectedCustomer
        ? computeRedeemDiscountCents({
            requestedPoints: selectedCustomer.points_balance,
            availableBalance: selectedCustomer.points_balance,
            subtotalCents: rawSubtotalCents + taxCents,
            config: loyaltyConfig,
          })
        : { pointsUsed: 0, discountCents: 0 },
    [selectedCustomer, rawSubtotalCents, taxCents, loyaltyConfig]
  );
  const appliedRedeem = redeemPointsEnabled
    ? maxRedeemPreview
    : { pointsUsed: 0, discountCents: 0 };
  const loyaltyDiscountCents = appliedRedeem.discountCents;
  const maxStaffDiscountPct =
    loyaltyConfig.max_staff_discount_pct ?? DEFAULT_MAX_STAFF_DISCOUNT_PCT;

  const rawAfterLoyalty = Math.max(0, rawSubtotalCents + taxCents - loyaltyDiscountCents);
  const requestedManualDiscountCents = useMemo(() => {
    const val = parseFloat(discountInput || "0") || 0;
    if (val <= 0) return 0;
    if (discountMode === "pct") {
      return Math.round((rawSubtotalCents * Math.min(100, val)) / 100);
    }
    return Math.round(val * 100);
  }, [discountInput, discountMode, rawSubtotalCents]);

  const maxAllowedStaffCents = Math.round((rawSubtotalCents * maxStaffDiscountPct) / 100);
  const manualDiscountExceededCap =
    !isAdmin && requestedManualDiscountCents > maxAllowedStaffCents && rawSubtotalCents > 0;
  const manualDiscountCents = Math.min(
    requestedManualDiscountCents,
    isAdmin ? rawAfterLoyalty : Math.min(rawAfterLoyalty, maxAllowedStaffCents)
  );
  const discountCents = loyaltyDiscountCents + manualDiscountCents;
  const finalTotalCents = Math.max(0, rawSubtotalCents + taxCents - discountCents);

  const splitCashCents = Math.min(
    finalTotalCents,
    Math.max(0, Math.round((parseFloat(splitCashInput || "0") || 0) * 100))
  );
  const splitUpiCents = Math.max(0, finalTotalCents - splitCashCents);

  const phoneValidation = useMemo(
    () => validateIndianMobile(customerPhone, { required: false }),
    [customerPhone]
  );
  const modalPhoneValidation = useMemo(
    () => validateIndianMobile(modalPhone, { required: false }),
    [modalPhone]
  );
  const estimatedPointsEarned =
    isAdmin && phoneValidation.valid && phoneValidation.normalized
      ? computeEarnedPoints(finalTotalCents / 100, loyaltyConfig)
      : 0;

  // Load held bills when store changes
  useEffect(() => {
    if (!bizId || bizId === "default") return;
    setHeldBills(loadHeldBillsFromStorage(bizId));
  }, [bizId]);

  const holdCurrentBill = useCallback(() => {
    if (cartList.length === 0) return;
    const label =
      customerName.trim() ||
      (tableNumber.trim() ? `Table #${tableNumber.trim()}` : "") ||
      `${cartCount} item${cartCount === 1 ? "" : "s"}`;
    const newHeld: HeldBill = {
      id: crypto.randomUUID(),
      label,
      items: { ...items },
      customerName,
      customerPhone,
      tableNumber,
      orderType,
      kitchenNote,
      heldAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    const next = [newHeld, ...heldBills].slice(0, 10);
    setHeldBills(next);
    saveHeldBillsToStorage(bizId, next);
    clear();
    setCustomerName("");
    setCustomerPhone("");
    setSelectedCustomer(null);
    setRedeemPointsEnabled(false);
    setTableNumber("");
    setKitchenNote("");
    setDiscountInput("");
    setShowDiscountBox(false);
    setShowMobileCartSheet(false);
    toast({
      title: "Bill Parked",
      description: `Saved "${label}" to Held Bills (${next.length}).`,
      variant: "info",
    });
  }, [
    bizId,
    cartCount,
    cartList.length,
    clear,
    customerName,
    customerPhone,
    heldBills,
    items,
    kitchenNote,
    orderType,
    tableNumber,
    toast,
  ]);

  const resumeHeldBill = useCallback(
    (held: HeldBill) => {
      loadItems(held.items);
      setCustomerName(held.customerName);
      setCustomerPhone(held.customerPhone);
      setTableNumber(held.tableNumber);
      setOrderType(held.orderType);
      setKitchenNote(held.kitchenNote);
      const remaining = heldBills.filter((b) => b.id !== held.id);
      setHeldBills(remaining);
      saveHeldBillsToStorage(bizId, remaining);
      setShowHeldPopover(false);
      toast({ title: `Resumed "${held.label}"`, variant: "info" });
    },
    [bizId, heldBills, loadItems, toast]
  );

  const deleteHeldBill = useCallback(
    (id: string) => {
      const remaining = heldBills.filter((b) => b.id !== id);
      setHeldBills(remaining);
      saveHeldBillsToStorage(bizId, remaining);
    },
    [bizId, heldBills]
  );

  const openRecentBillsDrawer = useCallback(async () => {
    setShowRecentDrawer(true);
    if (!bizId || bizId === "default") return;
    setRecentLoading(true);
    try {
      const localList = await getItemsByTenant<LocalOrder>(STORES.orders, bizId);
      const sorted = [...localList]
        .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
        .slice(0, 20);
      setRecentOrders(sorted);
    } catch {
      setRecentOrders([]);
    } finally {
      setRecentLoading(false);
    }
  }, [bizId]);

  const handleReprintRecent = useCallback(
    async (ord: LocalOrder) => {
      try {
        const allItems = await getItemsByTenant<LocalOrderItem>(STORES.order_items, bizId);
        const ordItems = allItems.filter((it) => it.order_id === ord.id);
        const prodMap = new Map(products.map((p) => [p.id, p]));
        const cartItems: CartItem[] = ordItems.map((it) => {
          const p = prodMap.get(it.product_id);
          return {
            product_id: it.product_id,
            name: p?.name || "Menu Item",
            price_cents: it.price_cents,
            qty: it.qty,
            unit_label: p?.unit_label || "Pcs",
          };
        });
        const receiptData: CompletedOrder = {
          orderId: ord.order_number || `ORD-${ord.id.slice(0, 8).toUpperCase()}`,
          tokenNumber: ord.token_number ?? undefined,
          items: cartItems,
          subtotalCents: ord.subtotal_cents ?? ord.total_cents,
          taxCents: ord.tax_cents ?? 0,
          discountCents: ord.discount_cents ?? 0,
          manualDiscountCents: ord.manual_discount_cents ?? 0,
          totalCents: ord.total_cents,
          paymentMode: (ord.payment_mode || "cash").toUpperCase(),
          paymentSplit: ord.payment_split ?? null,
          orderType: ord.order_type || "takeaway",
          notes: ord.notes || undefined,
          customerName: ord.customer_name || "Walk-in Customer",
          customerPhone: ord.customer_phone || "",
          tableNumber: ord.table_number || "",
          date: new Date(ord.created_at).toLocaleString(),
        };
        setPrintMode("receipt");
        setCompletedOrder(receiptData);
        setModalPhone(ord.customer_phone || "");
        setShowRecentDrawer(false);
      } catch {
        toast({ title: "Could not load bill items", variant: "error" });
      }
    },
    [bizId, products, toast]
  );

  const handleVoidRecentOrder = useCallback(async () => {
    if (!voidTarget) return;
    setIsVoiding(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/orders/cancel", {
        method: "POST",
        headers,
        body: JSON.stringify({
          order_id: voidTarget.id,
          reason: voidReason.trim() || "Voided at POS",
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Failed to void bill");
      }
      const updatedOrder: LocalOrder = { ...voidTarget, status: "cancelled" };
      await putItem<LocalOrder>(STORES.orders, updatedOrder);
      setRecentOrders((prev) =>
        prev.map((o) => (o.id === voidTarget.id ? updatedOrder : o))
      );
      queryClient.invalidateQueries({ queryKey: ["customer-directory", bizId] });
      queryClient.invalidateQueries({ queryKey: ["channel-inventory", bizId, "pos"] });
      toast({
        title: "Bill Voided & Reversed",
        description: "Revenue, stock, and customer points updated.",
        variant: "success",
      });
      setVoidTarget(null);
      setVoidReason("");
    } catch (err: unknown) {
      toast({
        title: "Void Failed",
        description: err instanceof Error ? err.message : "Could not void bill",
        variant: "error",
      });
    } finally {
      setIsVoiding(false);
    }
  }, [bizId, queryClient, toast, voidReason, voidTarget]);

  // Cash tendered & change
  const cashNumCents = Math.round((parseFloat(cashTendered || "0") || 0) * 100);
  const changeDueCents = Math.max(0, cashNumCents - finalTotalCents);

  // UPI QR Code generator
  useEffect(() => {
    const upiId = business?.upi_id?.trim();
    if (!showQrModal || !upiId) {
      setUpiQrDataUrl("");
      return;
    }
    let active = true;
    const payload = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
      business?.name || "CounterCub"
    )}&am=${(finalTotalCents / 100).toFixed(2)}&cu=INR`;
    import("qrcode")
      .then((QRCode) => QRCode.toDataURL(payload, { width: 196, margin: 1 }))
      .then((url) => {
        if (active) setUpiQrDataUrl(url);
      })
      .catch(() => {
        if (active) setUpiQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [showQrModal, business?.upi_id, business?.name, finalTotalCents]);

  const safeIncrementItem = useCallback(
    (item: CartItem) => {
      const maxAvail = availableStockByProductId.get(item.product_id);
      const currentQty = items[item.product_id]?.qty || 0;
      if (maxAvail !== undefined && currentQty >= maxAvail) {
        toast({
          title: maxAvail <= 0 ? "Out of Stock" : "Stock Limit Reached",
          description:
            maxAvail <= 0
              ? `${item.name} is currently out of stock.`
              : `Only ${maxAvail} ${item.name} available in stock.`,
          variant: "error",
        });
        return;
      }
      increment(item);
    },
    [availableStockByProductId, increment, items, toast]
  );

  const addProductToCart = useCallback(
    (p: Product) => {
      safeIncrementItem({
        product_id: p.id,
        name: p.name,
        price_cents: p.price_cents,
        qty: 1,
        image_url: null,
        unit_label: p.unit_label,
      });
    },
    [safeIncrementItem]
  );

  // Submit and Complete Order (Offline-first + idempotent stock deduction)
  const submitOrder = useCallback(async () => {
    if (cartList.length === 0) {
      toast({
        title: "Cart is empty",
        description: "Tap any menu item to start a bill",
        variant: "error",
      });
      return;
    }

    for (const item of cartList) {
      const maxAvail = availableStockByProductId.get(item.product_id);
      if (maxAvail !== undefined && item.qty > maxAvail) {
        toast({
          title: "Insufficient Stock",
          description:
            maxAvail <= 0
              ? `${item.name} is out of stock. Remove it to continue.`
              : `Only ${maxAvail} ${item.name} available in stock (cart has ${item.qty}).`,
          variant: "error",
        });
        return;
      }
    }

    if (!phoneValidation.valid) {
      setShowCustomerStrip(true);
      toast({
        title: "Invalid WhatsApp Number",
        description: phoneValidation.error || "Enter a valid 10-digit mobile number.",
        variant: "error",
      });
      return;
    }

    if (paymentMode === "split") {
      const splitCheck = validatePaymentSplit({
        totalCents: finalTotalCents,
        cashCents: splitCashCents,
        upiCents: splitUpiCents,
      });
      if (!splitCheck.valid) {
        toast({
          title: "Invalid Split Payment",
          description: splitCheck.error,
          variant: "error",
        });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const localUserId = await getLocalUserId();
      const activeBizId = business?.id && business.id !== "default" ? business.id : null;
      if (!activeBizId) {
        toast({
          title: "Active Store Not Selected",
          description: "Cannot complete order without an active store context.",
          variant: "error",
        });
        setIsSubmitting(false);
        return;
      }

      const orderRecordId = crypto.randomUUID();
      const createdAtIso = new Date().toISOString();
      const cleanCustomerName = customerName.trim() || "Walk-in Customer";
      const normalizedPhone = phoneValidation.normalized || null;
      const paymentSplitPayload =
        paymentMode === "split"
          ? { cash_cents: splitCashCents, upi_cents: splitUpiCents }
          : null;

      let displayOrderId = "";
      let tokenNumber = 0;
      let verifiedSubtotalCents = rawSubtotalCents;
      let verifiedTaxCents = taxCents;
      let verifiedDiscountCents = discountCents;
      let verifiedManualDiscountCents = manualDiscountCents;
      let verifiedTotalCents = finalTotalCents;
      let verifiedPointsEarned = estimatedPointsEarned;
      let verifiedPointsRedeemed = appliedRedeem.pointsUsed;
      let completedOnline = false;

      const completeRequestBody = {
        order_id: orderRecordId,
        business_id: activeBizId,
        items: cartList.map((i) => ({ product_id: i.product_id, qty: i.qty })),
        apply_gst: applyGst,
        redeem_points: redeemPointsEnabled,
        manual_discount_cents: manualDiscountCents,
        payment_mode: paymentMode,
        payment_split: paymentSplitPayload,
        order_type: orderType,
        table_number: tableNumber.trim() || null,
        notes: kitchenNote.trim() || null,
        customer_id: selectedCustomer?.id || null,
        customer_name: cleanCustomerName,
        customer_phone: normalizedPhone,
        created_at: createdAtIso,
      };

      if (typeof navigator === "undefined" || navigator.onLine) {
        try {
          const headers = await getAuthHeaders();
          const res = await fetch("/api/pos/orders/complete", {
            method: "POST",
            headers,
            body: JSON.stringify(completeRequestBody),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              token_number?: number;
              order_number?: string;
              subtotal_cents?: number;
              tax_cents?: number;
              discount_cents?: number;
              manual_discount_cents?: number;
              total_cents?: number;
              points_earned?: number;
              points_redeemed?: number;
            };
            tokenNumber = Number(json.token_number) || 1;
            displayOrderId = json.order_number || "";
            if (typeof json.subtotal_cents === "number") verifiedSubtotalCents = json.subtotal_cents;
            if (typeof json.tax_cents === "number") verifiedTaxCents = json.tax_cents;
            if (typeof json.discount_cents === "number") verifiedDiscountCents = json.discount_cents;
            if (typeof json.manual_discount_cents === "number") verifiedManualDiscountCents = json.manual_discount_cents;
            if (typeof json.total_cents === "number") verifiedTotalCents = json.total_cents;
            if (typeof json.points_earned === "number") verifiedPointsEarned = json.points_earned;
            if (typeof json.points_redeemed === "number") verifiedPointsRedeemed = json.points_redeemed;
            syncLocalOrderCounterFloor(activeBizId, createdAtIso.slice(0, 10), tokenNumber);
            completedOnline = true;
          } else {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            if (res.status >= 400 && res.status < 500 && errJson.error) {
              toast({
                title: "Order Validation Error",
                description: errJson.error,
                variant: "error",
              });
              setIsSubmitting(false);
              return;
            }
          }
        } catch {
          completedOnline = false;
        }
      }

      if (!completedOnline) {
        const offlineAllocated = allocateLocalOfflineOrderNumbers(activeBizId);
        tokenNumber = offlineAllocated.token_number;
        displayOrderId = offlineAllocated.order_number;
      }

      const orderPayload: LocalOrder = {
        id: orderRecordId,
        user_id: localUserId,
        total_cents: verifiedTotalCents,
        subtotal_cents: verifiedSubtotalCents,
        tax_cents: verifiedTaxCents,
        discount_cents: verifiedDiscountCents,
        manual_discount_cents: verifiedManualDiscountCents,
        status: "completed",
        business_id: activeBizId,
        payment_mode: (paymentMode || "cash").toLowerCase(),
        payment_split: paymentSplitPayload,
        order_type: orderType,
        notes: kitchenNote.trim() || null,
        customer_name: cleanCustomerName,
        customer_phone: normalizedPhone,
        table_number: tableNumber.trim() || null,
        token_number: tokenNumber,
        order_number: displayOrderId,
        created_at: createdAtIso,
        is_offline: !completedOnline,
      };

      const rows: LocalOrderItem[] = cartList.map((i) => ({
        id: crypto.randomUUID(),
        order_id: orderRecordId,
        product_id: i.product_id,
        qty: i.qty,
        price_cents: i.price_cents,
        business_id: activeBizId,
      }));

      // 1. Instant local IndexedDB persistence (for offline / Recent Bills)
      await putItem<LocalOrder>(STORES.orders, orderPayload);
      await bulkPutItems<LocalOrderItem>(STORES.order_items, rows);

      // Update Recently Sold chip immediately
      const soldNowIds = cartList.map((i) => i.product_id);
      setRecentSoldIds((prev) => {
        const next = Array.from(new Set([...soldNowIds, ...prev])).slice(0, 24);
        try {
          window.localStorage.setItem(`bftone_pos_recent_sold_${activeBizId}`, JSON.stringify(next));
        } catch {}
        return next;
      });

      // 2. If offline or server unreachable, queue atomic replay via syncEngine
      if (!completedOnline) {
        await enqueueSyncOperation({
          businessId: activeBizId,
          userId: localUserId,
          tableName: "pos_order_complete",
          action: "RPC",
          payload: {
            ...completeRequestBody,
            token_number: tokenNumber,
            order_number: displayOrderId,
          },
          customId: `pos_complete_${orderRecordId}`,
        });
      }

      queryClient.invalidateQueries({ queryKey: ["customer-directory", activeBizId] });
      queryClient.invalidateQueries({ queryKey: ["pos-customer-lookup", activeBizId] });
      if (isPosInventoryOn) {
        queryClient.invalidateQueries({ queryKey: ["channel-inventory", activeBizId, "pos"] });
      }

      const receiptData: CompletedOrder = {
        orderId: displayOrderId,
        tokenNumber,
        items: [...cartList],
        subtotalCents: verifiedSubtotalCents,
        taxCents: verifiedTaxCents,
        discountCents: verifiedDiscountCents,
        manualDiscountCents: verifiedManualDiscountCents,
        loyaltyDiscountCents,
        totalCents: verifiedTotalCents,
        pointsEarned: verifiedPointsEarned,
        pointsRedeemed: verifiedPointsRedeemed,
        paymentMode: paymentMode.toUpperCase(),
        paymentSplit: paymentSplitPayload,
        orderType,
        notes: kitchenNote.trim() || undefined,
        customerName: cleanCustomerName,
        customerPhone: normalizedPhone || "",
        tableNumber: tableNumber.trim(),
        date: new Date().toLocaleString(),
      };

      setPrintMode("receipt");
      setCompletedOrder(receiptData);
      setModalPhone(normalizedPhone || "");

      clear();
      setCustomerName("");
      setCustomerPhone("");
      setSelectedCustomer(null);
      setRedeemPointsEnabled(false);
      setOrderType("takeaway");
      setTableNumber("");
      setKitchenNote("");
      setDiscountInput("");
      setShowDiscountBox(false);
      setSplitCashInput("");
      setCashTendered("");
      setShowMobileCartSheet(false);

      toast({
        title: "Bill Completed!",
        description: `${formatTokenNumber(tokenNumber)} • ${formatMoney(verifiedTotalCents, sym)} via ${paymentMode.toUpperCase()}`,
        variant: "success",
      });
    } catch (err: unknown) {
      toast({
        title: "Checkout Error",
        description: err instanceof Error ? err.message : "Failed to complete bill",
        variant: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  }, [
    applyGst,
    appliedRedeem.pointsUsed,
    availableStockByProductId,
    business?.id,
    cartList,
    clear,
    customerName,
    discountCents,
    estimatedPointsEarned,
    finalTotalCents,
    isPosInventoryOn,
    kitchenNote,
    loyaltyDiscountCents,
    manualDiscountCents,
    orderType,
    paymentMode,
    phoneValidation,
    queryClient,
    rawSubtotalCents,
    redeemPointsEnabled,
    selectedCustomer?.id,
    splitCashCents,
    splitUpiCents,
    sym,
    tableNumber,
    taxCents,
    toast,
  ]);

  // Keyboard power-shortcuts ('/' search, 'Escape' clear, 'Ctrl+Enter' checkout)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.key === "/" && !inInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape" && document.activeElement === searchInputRef.current) {
        searchInputRef.current?.blur();
        setSearchQuery("");
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && cartList.length > 0 && !isSubmitting) {
        e.preventDefault();
        void submitOrder();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cartList.length, isSubmitting, submitOrder]);

  function generateBillText(order: CompletedOrder): string {
    const itemsList = order.items
      .map(
        (it) =>
          `• ${it.qty}x ${it.name} - ${formatMoney(it.price_cents * it.qty, sym)}`
      )
      .join("\n");
    const businessTitle = (business?.name || "CounterCub POS").toUpperCase();

    const tokenLine = order.tokenNumber
      ? `🎫 *Token:* ${formatTokenNumber(order.tokenNumber)} (${order.orderType === "dine_in" ? "Dine-In" : "Takeaway"})\n`
      : "";
    const tableLine = order.tableNumber ? `🪑 *Table:* #${order.tableNumber}\n` : "";
    const noteLine = order.notes ? `📝 *Note:* ${order.notes}\n` : "";
    const discLine =
      (order.discountCents || 0) > 0
        ? `🏷️ *Discount:* -${formatMoney(order.discountCents || 0, sym)}\n`
        : "";
    const splitLine =
      order.paymentSplit
        ? ` (Cash ${formatMoney(order.paymentSplit.cash_cents, sym)} + UPI ${formatMoney(order.paymentSplit.upi_cents, sym)})`
        : "";
    const pointsLine =
      isAdmin && (order.pointsEarned || 0) > 0
        ? `\n⭐ *Loyalty Points Earned:* +${order.pointsEarned} pts`
        : "";

    return `🧾 *${businessTitle}*
━━━━━━━━━━━━━━━━━━━━
${tokenLine}📅 *Date:* ${order.date}
🏷️ *Bill #:* ${order.orderId}
👤 *Customer:* ${order.customerName || "Walk-in Customer"}
${tableLine}${noteLine}━━━━━━━━━━━━━━━━━━━━
*ITEMS:*
${itemsList}
━━━━━━━━━━━━━━━━━━━━
💰 *Subtotal:* ${formatMoney(order.subtotalCents, sym)}
${order.taxCents > 0 ? `🏛️ *GST (5%):* ${formatMoney(order.taxCents, sym)}\n` : ""}${discLine}💵 *Total Paid:* ${formatMoney(order.totalCents, sym)} (${order.paymentMode}${splitLine})${pointsLine}
━━━━━━━━━━━━━━━━━━━━
✨ *Thank you for visiting!* ✨`;
  }

  async function copyBillToClipboard(order: CompletedOrder | null) {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(generateBillText(order));
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
      toast({ title: "Receipt Copied", variant: "success" });
    } catch {
      toast({ title: "Copy failed", variant: "error" });
    }
  }

  function sendWhatsAppBill(order: CompletedOrder | null, targetPhone?: string) {
    if (!order) return;
    const rawPhone =
      targetPhone !== undefined ? targetPhone : order.customerPhone || customerPhone || "";
    const check = validateIndianMobile(rawPhone, { required: Boolean(rawPhone.trim()) });
    if (rawPhone.trim() && !check.valid) {
      toast({
        title: "Invalid WhatsApp Number",
        description: check.error || "Enter a valid 10-digit mobile number (starting with 6–9).",
        variant: "error",
      });
      return;
    }
    const formattedPhone = check.normalized ? `91${check.normalized}` : "";
    const msg = generateBillText(order);
    const encoded = encodeURIComponent(msg);
    try {
      navigator.clipboard.writeText(msg);
    } catch { }
    const url = formattedPhone
      ? `https://wa.me/${formattedPhone}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  const hasCustomerMeta = Boolean(
    tableNumber.trim() || customerName.trim() || customerPhone.trim() || kitchenNote.trim()
  );

  // Reusable payment & totals controls (used in both Desktop Rail & Mobile Sheet)
  const renderCheckoutControls = (compact = false) => (
    <div className={cn("shrink-0 border-t border-slate-200 bg-white space-y-3", compact ? "p-3.5" : "px-5 py-4")}>
      {/* Payment Mode Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500">
          <span>Payment</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowDiscountBox((v) => !v)}
              className={cn(
                "px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1",
                showDiscountBox || manualDiscountCents > 0
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-slate-50 text-slate-600 border-slate-200/90 hover:text-slate-900 hover:bg-slate-100"
              )}
            >
              <Percent className="w-2.5 h-2.5" />
              {manualDiscountCents > 0 ? `-${formatMoney(manualDiscountCents, sym)}` : "Discount"}
            </button>
            <button
              type="button"
              onClick={() => setApplyGst((v) => !v)}
              className={cn(
                "px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer",
                applyGst
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-slate-50 text-slate-600 border-slate-200/90 hover:text-[#2563EB] hover:border-blue-200 hover:bg-blue-50/60"
              )}
            >
              GST 5% {applyGst ? "On" : "Off"}
            </button>
            {(paymentMode === "upi" || paymentMode === "split") && (
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="px-2 py-0.5 rounded-md bg-blue-50/80 hover:bg-blue-100 border border-blue-200 text-[#2563EB] font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <QrCode className="w-3 h-3" /> QR
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5 text-xs font-semibold">
          {(
            [
              { id: "upi", label: "UPI", Icon: QrCode },
              { id: "cash", label: "Cash", Icon: Banknote },
              { id: "card", label: "Card", Icon: CreditCard },
              { id: "split", label: "Split", Icon: ShoppingBag },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setPaymentMode(id);
                if (id === "split" && !splitCashInput) {
                  setSplitCashInput(String(Math.floor(finalTotalCents / 200)));
                }
              }}
              className={cn(
                "py-2 rounded-lg border flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                paymentMode === id
                  ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                  : "bg-white text-slate-600 border-slate-200 hover:border-blue-300 hover:text-[#2563EB] hover:bg-blue-50/40"
              )}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Manual Discount Box (Role-capped for staff) */}
        {showDiscountBox && (
          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center bg-white p-0.5 rounded-md border border-slate-200">
                <button
                  type="button"
                  onClick={() => setDiscountMode("flat")}
                  className={cn(
                    "px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer",
                    discountMode === "flat" ? "bg-[#2563EB] text-white" : "text-slate-500"
                  )}
                >
                  {sym} Flat
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountMode("pct")}
                  className={cn(
                    "px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer",
                    discountMode === "pct" ? "bg-[#2563EB] text-white" : "text-slate-500"
                  )}
                >
                  % Off
                </button>
              </div>
              <input
                type="number"
                min="0"
                step="1"
                placeholder={discountMode === "pct" ? "e.g. 10%" : "e.g. 20"}
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                className="w-24 text-right font-bold text-slate-900 bg-white rounded-md border border-slate-200 px-2 py-1 focus:border-[#2563EB] outline-none text-xs tabular-nums"
              />
            </div>
            {manualDiscountExceededCap && (
              <p className="text-[11px] font-medium text-amber-700">
                Staff discount capped at {maxStaffDiscountPct}% ({formatMoney(maxAllowedStaffCents, sym)}).
              </p>
            )}
          </div>
        )}

        {/* Split Cash + UPI Box */}
        {paymentMode === "split" && (
          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 font-medium">Cash ({sym})</span>
              <input
                type="number"
                min="0"
                step="1"
                value={splitCashInput}
                onChange={(e) => setSplitCashInput(e.target.value)}
                className="w-24 text-right font-bold text-slate-900 bg-white rounded-md border border-slate-200 px-2 py-1 focus:border-[#2563EB] outline-none text-xs tabular-nums"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
              <span>UPI Balance</span>
              <span className="tabular-nums font-bold text-[#2563EB]">{formatMoney(splitUpiCents, sym)}</span>
            </div>
          </div>
        )}

        {/* Cash Tendered + Quick Denomination Pills */}
        {paymentMode === "cash" && (
          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 font-medium">Cash Received</span>
              <div className="flex items-center gap-1">
                <span className="font-semibold text-slate-400">{sym}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder={(finalTotalCents / 100).toFixed(0)}
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  className="w-24 text-right font-bold text-slate-900 bg-white rounded-md border border-slate-200 px-2 py-1 focus:border-[#2563EB] outline-none text-xs tabular-nums"
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setCashTendered((finalTotalCents / 100).toFixed(2))}
                className="px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:border-slate-400 text-[11px] font-semibold text-slate-700 cursor-pointer"
              >
                Exact
              </button>
              {[50, 100, 200, 500].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() =>
                    setCashTendered(String((parseFloat(cashTendered || "0") || 0) + amt))
                  }
                  className="px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:border-slate-400 text-[11px] font-semibold text-slate-700 cursor-pointer tabular-nums"
                >
                  +{sym}
                  {amt}
                </button>
              ))}
            </div>
            {cashNumCents > finalTotalCents && (
              <div className="flex items-center justify-between text-xs pt-1.5 border-t border-dashed border-slate-200 font-bold text-emerald-700">
                <span>Change Due</span>
                <span className="tabular-nums">{formatMoney(changeDueCents, sym)}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Clean Typographic Totals (No nested box-in-box) */}
      <div className="pt-2.5 border-t border-slate-200/80 space-y-1.5 text-xs">
        {isAdmin && selectedCustomer && maxRedeemPreview.pointsUsed > 0 && (
          <div className="pb-1.5 mb-1 border-b border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#2563EB] inline-flex items-center gap-1">
              <Star className="w-3 h-3 fill-[#2563EB]" />
              {selectedCustomer.points_balance} pts available
            </span>
            <button
              type="button"
              onClick={() => setRedeemPointsEnabled((v) => !v)}
              className={cn(
                "px-2 py-0.5 rounded-md text-[11px] font-bold border cursor-pointer transition-colors",
                redeemPointsEnabled
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-blue-50 text-[#2563EB] border-blue-200 hover:bg-blue-100"
              )}
            >
              {redeemPointsEnabled
                ? `Redeemed -${formatMoney(discountCents, sym)}`
                : `Redeem -${formatMoney(maxRedeemPreview.discountCents, sym)}`}
            </button>
          </div>
        )}
        <div className="flex justify-between text-slate-500">
          <span>Subtotal ({cartCount} {cartCount === 1 ? "item" : "items"})</span>
          <span className="font-semibold text-slate-800 tabular-nums">
            {formatMoney(rawSubtotalCents, sym)}
          </span>
        </div>
        {taxCents > 0 && (
          <div className="flex justify-between text-slate-500">
            <span>GST (5%)</span>
            <span className="font-medium text-slate-700 tabular-nums">{formatMoney(taxCents, sym)}</span>
          </div>
        )}
        {loyaltyDiscountCents > 0 && (
          <div className="flex justify-between text-emerald-700 font-semibold">
            <span>Loyalty Discount ({appliedRedeem.pointsUsed} pts)</span>
            <span className="tabular-nums">-{formatMoney(loyaltyDiscountCents, sym)}</span>
          </div>
        )}
        {manualDiscountCents > 0 && (
          <div className="flex justify-between text-emerald-700 font-semibold">
            <span>Manual Discount</span>
            <span className="tabular-nums">-{formatMoney(manualDiscountCents, sym)}</span>
          </div>
        )}
        <div className="pt-2 flex justify-between items-baseline">
          <span className="text-xs font-bold text-slate-700">
            Total Payable
          </span>
          <span className="text-2xl font-black tracking-tight text-[#0F172A] tabular-nums">
            {formatMoney(finalTotalCents, sym)}
          </span>
        </div>
      </div>

      {/* Primary Checkout CTA */}
      <button
        type="button"
        disabled={cartList.length === 0 || isSubmitting}
        onClick={() => void submitOrder()}
        className={cn(
          "w-full h-12 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer",
          cartList.length === 0
            ? "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed"
            : "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm"
        )}
      >
        {isSubmitting ? (
          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
        ) : cartList.length === 0 ? (
          <span>Select items to bill</span>
        ) : (
          <>
            <span>Complete &amp; Bill · {formatMoney(finalTotalCents, sym)}</span>
            <kbd className="hidden xl:inline-block ml-1 px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-mono font-semibold text-white/90">
              Ctrl↵
            </kbd>
          </>
        )}
      </button>
    </div>
  );

  return (
    <div className="h-dvh max-h-dvh w-full bg-[#F8FAFC] flex flex-col overflow-hidden select-none">
      {/* ======================================================== */}
      {/* 1. STREAMLINED COUNTER COMMAND BAR                       */}
      {/* ======================================================== */}
      <header className="bg-white border-b border-slate-200/90 shrink-0 z-30 px-3 sm:px-5 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-2.5 sm:gap-4">
          {/* Left: Mobile Drawer Trigger + Store Name on mobile; Search Bar front-and-center on desktop */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new CustomEvent("countercub_open_mobile_drawer"));
                }
              }}
              aria-label="Open Navigation Menu"
              className="md:hidden w-10 h-10 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 text-[#0F172A] flex items-center justify-center border border-[#E2E8F0] shrink-0 cursor-pointer"
            >
              <Menu size={18} strokeWidth={2.2} />
            </button>
            <div className="min-w-0 md:hidden">
              <h1 className="text-sm font-bold text-[#0F172A] leading-tight truncate">
                {business?.name || "CounterCub POS"}
              </h1>
              <p className="text-[11px] font-medium text-slate-500 truncate leading-tight mt-0.5">
                {storeId ? `${storeId} · ` : ""}Counter Billing
              </p>
            </div>

            {/* Desktop Primary Search Bar */}
            <div className="hidden md:block flex-1 max-w-lg">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search menu items..."
                  className="w-full h-9.5 pl-10 pr-12 bg-slate-50 focus:bg-white text-sm text-slate-900 placeholder:text-slate-400 rounded-xl border border-slate-200 focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10 outline-none transition-all font-medium"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md hover:bg-slate-200 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <kbd className="absolute right-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-mono font-semibold text-slate-400 pointer-events-none">
                    /
                  </kbd>
                )}
              </div>
            </div>
          </div>

          {/* Right: Quiet Utility Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
            <SyncStatusBadge variant="compact" />
            {heldBills.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHeldPopover((v) => !v)}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-colors cursor-pointer"
                title="Held / Parked Bills"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                <span>Held ({heldBills.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void openRecentBillsDrawer()}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
              title="Past Bills (Reprint / Void)"
            >
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden xl:inline">Past Bills</span>
            </button>
            {isAdmin && (
              <Link
                href="/products"
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors"
                title="Manage Menu, Prices & Inventory"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden xl:inline">Menu</span>
              </Link>
            )}

            {showHeldPopover && heldBills.length > 0 && (
              <div className="absolute right-0 top-11 z-40 w-72 bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-900">
                    Parked Bills ({heldBills.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowHeldPopover(false)}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {heldBills.map((b) => (
                    <div
                      key={b.id}
                      className="p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 truncate">{b.label}</p>
                        <p className="text-[10.5px] text-slate-500">
                          {Object.values(b.items).reduce((s, i) => s + i.qty, 0)} items • {b.heldAt}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => resumeHeldBill(b)}
                          className="px-2 py-1 rounded-lg bg-[#2563EB] text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <PlayCircle className="w-3 h-3" /> Resume
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteHeldBill(b.id)}
                          aria-label="Discard held bill"
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Grid / Compact Toggle */}
            <div className="hidden sm:flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={cn(
                  "p-1.5 rounded-lg transition-all cursor-pointer",
                  viewMode === "grid"
                    ? "bg-white text-[#2563EB] shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                )}
                title="Grid View"
                aria-label="Grid View"
              >
                <Grid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("compact")}
                className={cn(
                  "p-1.5 rounded-lg transition-all cursor-pointer",
                  viewMode === "compact"
                    ? "bg-white text-[#2563EB] shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                )}
                title="Compact List View"
                aria-label="Compact List View"
              >
                <List className="w-4 h-4" />
              </button>
            </div>

            {/* Mobile/Tablet Cart Pill */}
            <button
              type="button"
              onClick={() => setShowMobileCartSheet(true)}
              className="lg:hidden relative flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-extrabold text-xs shadow-xs active:scale-95 transition-all cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">{formatMoney(finalTotalCents, sym)}</span>
              {cartCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#2563EB] text-[10px] font-black flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Mobile Search Bar */}
        <div className="mt-2 md:hidden">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search menu items..."
              className="w-full pl-8 pr-8 py-2 bg-slate-50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 rounded-xl border border-slate-200 focus:border-[#2563EB] outline-none font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ======================================================== */}
      {/* 2. MAIN RESPONSIVE WORKSPACE                             */}
      {/* ======================================================== */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row min-w-0 overflow-hidden">
        {/* LEFT: Categories + High-Density Tactile Counter Menu */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#F8FAFC]">
          {/* Clean Horizontal Category Tabs (No emoji/nested-pill clutter) */}
          <div className="shrink-0 bg-white border-b border-slate-200/80 px-3 sm:px-5 flex items-center gap-1 overflow-x-auto no-scrollbar">
            {categories.map((cat) => {
              const active = activeCat === cat.id;
              const count =
                cat.id === "cat-recent"
                  ? recentSoldProducts.length
                  : cat.id === "cat-all"
                    ? products.length
                    : products.filter((p) => p.category_id === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCat(cat.id)}
                  className={cn(
                    "relative flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors shrink-0 cursor-pointer border-b-2 -mb-px",
                    active
                      ? "border-[#2563EB] text-[#2563EB] font-bold"
                      : "border-transparent text-slate-500 hover:text-[#2563EB]"
                  )}
                >
                  <span>{cat.name}</span>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      active ? "text-[#2563EB] font-bold" : "text-slate-400"
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Scrollable Menu Area */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar p-3 sm:p-5 pb-24 lg:pb-6 space-y-4">
            {/* Compact Quick-Repeat Strip (1-tap access to recently sold items while showing full menu below) */}
            {activeCat === "cat-all" && !deferredSearchQuery.trim() && recentSoldProducts.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-500">
                    Quick repeat
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Tap any item to add
                  </span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {recentSoldProducts.slice(0, 8).map((p) => {
                    const qInCart = items[p.id]?.qty || 0;
                    return (
                      <button
                        key={`quick-${p.id}`}
                        type="button"
                        onClick={() => addProductToCart(p)}
                        className={cn(
                          "shrink-0 inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs transition-all active:scale-[0.98] cursor-pointer",
                          qInCart > 0
                            ? "bg-[#EFF6FF] border-[#2563EB] text-[#1E3A8A]"
                            : "bg-white border-slate-200/90 hover:border-slate-300 text-slate-800"
                        )}
                      >
                        <span className="font-semibold max-w-[140px] truncate">{p.name}</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatMoney(p.price_cents, sym)}
                        </span>
                        {qInCart > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#2563EB] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                            {qInCart}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {cloudLoading && products.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-28 rounded-2xl bg-white border border-slate-200/80 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-10 bg-white rounded-3xl border border-slate-200 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#2563EB] flex items-center justify-center">
                  {products.length === 0 ? (
                    <Package className="w-6 h-6" />
                  ) : (
                    <Search className="w-6 h-6" />
                  )}
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {products.length === 0
                    ? "Your POS menu is empty"
                    : activeCat === "cat-recent" && recentSoldProducts.length === 0
                      ? "No recently sold items yet"
                      : "No matching items"}
                </h3>
                <p className="text-xs text-slate-500 max-w-xs">
                  {products.length === 0
                    ? "Add items in Menu & Pricing to start fast counter billing."
                    : activeCat === "cat-recent" && recentSoldProducts.length === 0
                      ? "Items you sell will appear here automatically for 1-tap repeat billing."
                      : "Try another search term or switch back to All categories."}
                </p>
                {products.length === 0 && isAdmin ? (
                  <Link
                    href="/products"
                    className="mt-1 px-4 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Add Menu Items
                  </Link>
                ) : products.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCat("cat-all");
                      setSearchQuery("");
                    }}
                    className="mt-1 px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-xl text-xs font-extrabold cursor-pointer"
                  >
                    {activeCat === "cat-recent" && recentSoldProducts.length === 0
                      ? "Show All Items"
                      : "Reset Filter"}
                  </button>
                ) : null}
              </div>
            ) : viewMode === "grid" ? (
              /* Clean Tactile Counter Tile Grid — Tap-anywhere to add, stepper only when in cart */
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5 sm:gap-3">
                {visibleProducts.map((p) => {
                  const qInCart = items[p.id]?.qty || 0;
                  const cat = p.category_id ? categoryById.get(p.category_id) : undefined;
                  const accent = getCategoryAccentClass(cat?.name);
                  const stockBadge = stockBadgeByProductId.get(p.id);
                  const maxAvail = availableStockByProductId.get(p.id);
                  const isOutOfStock = maxAvail !== undefined && maxAvail <= 0;
                  const atStockLimit = maxAvail !== undefined && qInCart >= maxAvail;

                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => addProductToCart(p)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          addProductToCart(p);
                        }
                      }}
                      className={cn(
                        "group bg-white rounded-xl border p-3 sm:p-3.5 flex flex-col justify-between gap-3 transition-all cursor-pointer active:scale-[0.985] relative text-left min-h-[104px]",
                        isOutOfStock
                          ? "opacity-60 border-slate-200 bg-slate-50"
                          : qInCart > 0
                            ? "border-[#2563EB] ring-1 ring-[#2563EB]/20 bg-[#EFF6FF]/35 shadow-2xs"
                            : "border-slate-200/90 hover:border-[#2563EB]/60 hover:shadow-2xs"
                      )}
                    >
                      {/* Top: Title + Category Accent Dot / Stock Status */}
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[13px] sm:text-sm font-bold text-[#0F172A] leading-snug line-clamp-2 break-words min-w-0">
                            {p.name}
                          </h3>
                          <span
                            className={cn("w-2 h-2 rounded-full shrink-0 mt-1.5", accent)}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {p.unit_label && (
                            <span className="text-[11px] font-medium text-slate-500">
                              {p.unit_label}
                            </span>
                          )}
                          {p.subtitle && (
                            <span className="text-[11px] text-slate-400 line-clamp-1">
                              · {p.subtitle}
                            </span>
                          )}
                          {stockBadge && (
                            <span
                              className={cn(
                                "px-1.5 py-0.2 rounded text-[10px] font-bold border",
                                stockBadge.status === "out"
                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                              )}
                            >
                              {stockBadge.label}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Bottom: Prominent Price + Inline Qty Stepper (only when in cart) */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[15px] sm:text-base font-extrabold text-[#0F172A] tabular-nums">
                          {formatMoney(p.price_cents, sym)}
                        </span>

                        {isOutOfStock ? (
                          <span className="text-[11px] font-semibold text-rose-600">
                            Out
                          </span>
                        ) : qInCart === 0 ? (
                          <span className="w-7 h-7 rounded-lg bg-[#EFF6FF] group-hover:bg-[#2563EB] text-[#2563EB] group-hover:text-white border border-blue-200/80 group-hover:border-[#2563EB] flex items-center justify-center transition-colors">
                            <Plus className="w-3.5 h-3.5" />
                          </span>
                        ) : (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center bg-[#2563EB] text-white rounded-lg p-0.5 shadow-2xs"
                          >
                            <button
                              type="button"
                              onClick={() => decrement(p.id)}
                              aria-label={`Decrease ${p.name}`}
                              className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#1D4ED8] cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="min-w-[24px] text-center text-xs font-bold tabular-nums">
                              {qInCart}
                            </span>
                            <button
                              type="button"
                              disabled={atStockLimit}
                              onClick={() => addProductToCart(p)}
                              aria-label={`Increase ${p.name}`}
                              className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#1D4ED8] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Compact List Mode (Image-Free) */
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
                {visibleProducts.map((p) => {
                  const qInCart = items[p.id]?.qty || 0;
                  const cat = p.category_id ? categoryById.get(p.category_id) : undefined;
                  const stockBadge = stockBadgeByProductId.get(p.id);
                  const maxAvail = availableStockByProductId.get(p.id);
                  const isOutOfStock = maxAvail !== undefined && maxAvail <= 0;
                  const atStockLimit = maxAvail !== undefined && qInCart >= maxAvail;
                  return (
                    <div
                      key={p.id}
                      onClick={() => addProductToCart(p)}
                      className={cn(
                        "px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors",
                        qInCart > 0 ? "bg-blue-50/40" : "hover:bg-slate-50"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-sm shrink-0">
                          {cat?.icon_emoji || "☕"}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                              {p.name}
                            </h4>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-bold">
                              {p.unit_label}
                            </span>
                            {stockBadge && (
                              <span
                                className={cn(
                                  "px-1.5 py-0.5 rounded text-[9.5px] font-black border",
                                  stockBadge.status === "out"
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : "bg-amber-50 text-amber-700 border-amber-200"
                                )}
                              >
                                {stockBadge.label}
                              </span>
                            )}
                          </div>
                          {p.subtitle && (
                            <p className="text-[11px] text-slate-400 truncate">{p.subtitle}</p>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-3 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-sm font-black text-slate-900 tabular-nums">
                          {formatMoney(p.price_cents, sym)}
                        </span>
                        {qInCart === 0 ? (
                          isOutOfStock ? (
                            <span className="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 text-xs font-extrabold">
                              Out
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addProductToCart(p)}
                              className="px-3 py-1.5 rounded-xl bg-[#EFF6FF] text-[#2563EB] hover:bg-[#2563EB] hover:text-white border border-[#2563EB]/20 text-xs font-extrabold cursor-pointer"
                            >
                              + Add
                            </button>
                          )
                        ) : (
                          <div className="flex items-center bg-[#2563EB] text-white rounded-xl p-0.5">
                            <button
                              type="button"
                              onClick={() => decrement(p.id)}
                              className="w-7 h-7 flex items-center justify-center hover:bg-[#1D4ED8] rounded-lg cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-black tabular-nums">
                              {qInCart}
                            </span>
                            <button
                              type="button"
                              disabled={atStockLimit}
                              onClick={() => addProductToCart(p)}
                              className="w-7 h-7 flex items-center justify-center hover:bg-[#1D4ED8] rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {visibleProducts.length < filteredProducts.length && (
              <div ref={menuLoadMoreRef} className="py-4 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleMenuCount((c) => Math.min(filteredProducts.length, c + 40))
                  }
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-extrabold text-slate-600 cursor-pointer"
                >
                  Showing {visibleProducts.length} of {filteredProducts.length} — Load More
                </button>
              </div>
            )}
          </div>
        </main>

        {/* ======================================================== */}
        {/* RIGHT: PAPER-RECEIPT DESKTOP CHECKOUT RAIL (>= lg)       */}
        {/* ======================================================== */}
        <aside className="hidden lg:flex w-[368px] xl:w-[404px] 2xl:w-[432px] bg-white border-l border-slate-200 flex-col shrink-0 h-full overflow-hidden">
          {/* Header + Order Type & Collapsible Customer Strip */}
          <div className="shrink-0 px-5 py-3.5 border-b border-slate-200/90 bg-white space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[15px] font-extrabold text-[#0F172A] tracking-tight">
                  Current Bill
                </h2>
                <span className="text-xs font-medium text-slate-400 tabular-nums">
                  {cartCount} {cartCount === 1 ? "item" : "items"}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCustomerStrip((v) => !v)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer transition-colors",
                    showCustomerStrip || hasCustomerMeta
                      ? "bg-blue-50 text-[#2563EB] border-blue-200"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900"
                  )}
                >
                  <User className="w-3 h-3" />
                  <span className="max-w-[110px] truncate">
                    {customerName.trim() ||
                      (phoneValidation.normalized ? phoneValidation.normalized : null) ||
                      (tableNumber ? `Table #${tableNumber}` : "Customer")}
                  </span>
                  {showCustomerStrip ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
                {cartCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={holdCurrentBill}
                      title="Hold / Park Bill"
                      className="px-2 py-1 text-[11px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <PauseCircle className="w-3 h-3" /> Hold
                    </button>
                    <button
                      type="button"
                      onClick={clear}
                      title="Clear Bill"
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Order Type + Quick Kitchen Note */}
            <div className="flex items-center gap-2">
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0">
                {(
                  [
                    { id: "takeaway", label: "Takeaway" },
                    { id: "dine_in", label: "Dine-In" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setOrderType(t.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer",
                      orderType === t.id
                        ? "bg-[#2563EB] text-white shadow-2xs font-bold"
                        : "text-slate-500 hover:text-slate-800"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={120}
                placeholder="Kitchen note (e.g. Less sugar)..."
                value={kitchenNote}
                onChange={(e) => setKitchenNote(e.target.value)}
                className="flex-1 min-w-0 h-7.5 px-2.5 text-xs bg-slate-50 focus:bg-white rounded-lg border border-slate-200/90 focus:border-[#2563EB] outline-none font-medium transition-colors"
              />
            </div>

            {showCustomerStrip && (
              <div className="space-y-2 pt-1">
                {selectedCustomer ? (
                  <div className="px-2.5 py-2 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">
                        {selectedCustomer.name}
                      </p>
                      <p className="text-[10.5px] font-semibold text-[#2563EB]">
                        {selectedCustomer.phone}
                        {isAdmin ? ` • ⭐ ${selectedCustomer.points_balance ?? 0} pts` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(null);
                        setCustomerName("");
                        setCustomerPhone("");
                        setRedeemPointsEnabled(false);
                      }}
                      aria-label="Clear selected customer"
                      className="p-1 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1">
                      <div className="relative">
                        <Phone className="w-3.5 h-3.5 text-[#2563EB] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          placeholder={
                            isAdmin
                              ? "10-digit WhatsApp # (for points, e-bill & profile)"
                              : "10-digit WhatsApp # (optional for e-bill)"
                          }
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(sanitizeMobileInput(e.target.value))}
                          className={cn(
                            "w-full pl-8 pr-7 py-1.5 text-xs bg-white rounded-lg border outline-none font-medium transition-colors",
                            customerPhone.trim() && !phoneValidation.valid
                              ? "border-rose-400 focus:border-rose-500 text-rose-700"
                              : customerPhone.trim() && phoneValidation.valid
                                ? "border-emerald-400 focus:border-emerald-500"
                                : "border-slate-200 focus:border-[#2563EB]"
                          )}
                        />
                        {customerPhone.trim() && phoneValidation.valid && (
                          <Check className="w-3.5 h-3.5 text-emerald-600 absolute right-2.5 top-1/2 -translate-y-1/2" />
                        )}
                      </div>
                      {customerPhone.trim() && !phoneValidation.valid && (
                        <p className="text-[10.5px] font-semibold text-rose-600 px-1">
                          {phoneValidation.error}
                        </p>
                      )}
                    </div>

                    <div className={cn("grid gap-2", orderType === "dine_in" ? "grid-cols-2" : "grid-cols-1")}>
                      <input
                        type="text"
                        placeholder="Customer Name (or search)"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] outline-none font-medium"
                      />
                      {orderType === "dine_in" && (
                        <div className="relative">
                          <Hash className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Table # (optional)"
                            value={tableNumber}
                            onChange={(e) => setTableNumber(e.target.value)}
                            className="w-full pl-8 pr-2 py-1.5 text-xs bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] outline-none font-medium"
                          />
                        </div>
                      )}
                    </div>

                    {customerName.trim() && !customerPhone.trim() && (
                      <p className="text-[10.5px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                        {isAdmin
                          ? "Walk-in name only — add 10-digit WhatsApp # to save profile & earn points."
                          : "Walk-in name only — add 10-digit WhatsApp # to send an e-bill."}
                      </p>
                    )}
                  </>
                )}

                {customerSuggestions.length > 0 && (
                  <div className="rounded-xl border border-blue-200 bg-white divide-y divide-slate-100 shadow-sm overflow-hidden">
                    {customerSuggestions.slice(0, 4).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(m);
                          setCustomerName(m.name);
                          setCustomerPhone(m.phone);
                          setRedeemPointsEnabled(false);
                        }}
                        className="w-full px-2.5 py-1.5 flex items-center justify-between text-left hover:bg-blue-50 text-xs cursor-pointer"
                      >
                        <span className="font-bold text-slate-900 truncate">
                          {m.name} <span className="text-slate-400 font-medium">· {m.phone}</span>
                        </span>
                        {isAdmin && typeof m.points_balance === "number" && (
                          <span className="text-[10.5px] font-black text-[#2563EB] shrink-0">
                            ⭐ {m.points_balance} pts
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cart Items — Clean Receipt Line List */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-2 divide-y divide-slate-100">
            {cartList.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 text-slate-400">
                <Receipt className="w-7 h-7 stroke-[1.5] text-slate-300 mb-2.5" />
                <p className="text-sm font-semibold text-slate-700">Bill is empty</p>
                <p className="text-xs text-slate-400 mt-1 max-w-[200px] leading-relaxed">
                  Tap any menu tile on the left or press <kbd className="px-1 py-0.5 rounded border border-slate-200 bg-slate-50 font-mono text-[10px] text-slate-500">/</kbd> to search.
                </p>
              </div>
            ) : (
              cartList.map((item) => (
                <div
                  key={item.product_id}
                  className="py-3 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <h4 className="text-[13px] font-semibold text-slate-900 truncate">
                      {item.name}
                    </h4>
                    <p className="text-[11px] text-slate-400 font-medium tabular-nums mt-0.5">
                      {formatMoney(item.price_cents, sym)} each
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="flex items-center bg-slate-50 border border-slate-200/90 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => decrement(item.product_id)}
                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-white rounded cursor-pointer"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold text-slate-900 tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => safeIncrementItem(item)}
                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-white rounded cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                    </div>

                    <span className="text-[13px] font-bold text-slate-900 min-w-[54px] text-right tabular-nums">
                      {formatMoney(item.price_cents * item.qty, sym)}
                    </span>

                    <button
                      type="button"
                      onClick={() => removeItem(item.product_id)}
                      aria-label={`Remove ${item.name}`}
                      className="text-slate-300 hover:text-rose-500 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {renderCheckoutControls(false)}
        </aside>
      </div>

      {/* ======================================================== */}
      {/* 3. MOBILE/TABLET FLOATING BOTTOM CART BAR (< lg)         */}
      {/* ======================================================== */}
      <div className="lg:hidden fixed bottom-0 left-0 md:left-[68px] right-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none">
        <button
          type="button"
          onClick={() => setShowMobileCartSheet(true)}
          className="pointer-events-auto w-full bg-[#0F172A] text-white px-4 py-3 rounded-2xl shadow-xl flex items-center justify-between ring-1 ring-white/10 active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="relative">
              <ShoppingBag className="w-5 h-5 text-blue-400" />
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#2563EB] text-white text-[9.5px] font-black flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </div>
            <div className="text-left">
              <p className="text-[10px] text-slate-400 uppercase tracking-wider font-bold leading-none">
                {cartCount} {cartCount === 1 ? "Item" : "Items"}
              </p>
              <p className="text-base font-black text-white leading-tight tabular-nums mt-0.5">
                {formatMoney(finalTotalCents, sym)}
              </p>
            </div>
          </div>

          <span className="px-3.5 py-2 bg-[#2563EB] text-white font-extrabold text-xs rounded-xl inline-flex items-center gap-1.5 shadow-sm">
            <span>View Bill &amp; Pay</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* 4. MOBILE/TABLET SLIDE-UP CHECKOUT SHEET (< lg)          */}
      {/* ======================================================== */}
      {showMobileCartSheet && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-xs"
          onClick={() => setShowMobileCartSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl max-h-[92dvh] flex flex-col shadow-2xl pb-[env(safe-area-inset-bottom)]"
          >
            <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-sm font-black text-slate-900">
                  Current Bill ({cartCount} {cartCount === 1 ? "item" : "items"})
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                {cartCount > 0 && (
                  <button
                    type="button"
                    onClick={clear}
                    className="px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowMobileCartSheet(false)}
                  aria-label="Close bill drawer"
                  className="p-1.5 rounded-full bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Customer & Table Fields */}
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-1.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Table #"
                  value={tableNumber}
                  onChange={(e) => setTableNumber(e.target.value)}
                  className="px-2.5 py-2 text-xs bg-white rounded-xl border border-slate-200 focus:border-[#2563EB] outline-none font-medium"
                />
                <input
                  type="text"
                  placeholder="Customer"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="px-2.5 py-2 text-xs bg-white rounded-xl border border-slate-200 focus:border-[#2563EB] outline-none font-medium"
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="10-digit #"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(sanitizeMobileInput(e.target.value))}
                  className={cn(
                    "px-2.5 py-2 text-xs bg-white rounded-xl border outline-none font-medium",
                    customerPhone.trim() && !phoneValidation.valid
                      ? "border-rose-400 focus:border-rose-500 text-rose-700"
                      : "border-slate-200 focus:border-[#2563EB]"
                  )}
                />
              </div>
              {customerPhone.trim() && !phoneValidation.valid && (
                <p className="text-[10.5px] font-semibold text-rose-600 px-0.5">
                  {phoneValidation.error}
                </p>
              )}
            </div>

            {/* Cart List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2 max-h-[38dvh]">
              {cartList.length === 0 ? (
                <div className="text-center py-6 text-slate-400">
                  <p className="text-sm font-bold text-slate-600">Your bill is empty</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Tap any menu item to add it here
                  </p>
                </div>
              ) : (
                cartList.map((item) => (
                  <div
                    key={item.product_id}
                    className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 rounded-xl border border-slate-200/70"
                  >
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-extrabold text-slate-900 truncate">
                        {item.name}
                      </h4>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {formatMoney(item.price_cents, sym)} each
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="flex items-center bg-white border border-slate-200 rounded-xl p-0.5">
                        <button
                          type="button"
                          onClick={() => decrement(item.product_id)}
                          aria-label={`Decrease ${item.name}`}
                          className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <Minus className="w-4 h-4 text-slate-700" />
                        </button>
                        <span className="w-7 text-center text-xs font-black tabular-nums">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => safeIncrementItem(item)}
                          aria-label={`Increase ${item.name}`}
                          className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <Plus className="w-4 h-4 text-slate-700" />
                        </button>
                      </div>
                      <span className="text-xs font-black text-slate-900 min-w-[50px] text-right tabular-nums">
                        {formatMoney(item.price_cents * item.qty, sym)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {renderCheckoutControls(true)}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. UPI QR CODE MODAL                                     */}
      {/* ======================================================== */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowQrModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-sm shadow-2xl border border-slate-200 p-6 text-center space-y-3"
          >
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-[#2563EB]" />
                <h3 className="text-sm font-black text-slate-900">Scan &amp; Pay UPI</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 bg-blue-50/70 rounded-2xl border border-blue-100 inline-block">
              {business?.upi_id?.trim() && upiQrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={upiQrDataUrl}
                  alt="UPI QR Code"
                  className="w-44 h-44 rounded-lg mix-blend-multiply mx-auto"
                />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-xs font-semibold text-amber-800 px-3">
                  Set your shop UPI ID in Business Profile to generate a payment QR.
                </div>
              )}
            </div>

            <p className="text-lg font-black text-slate-900 tabular-nums">
              {formatMoney(finalTotalCents, sym)}
            </p>
            <p className="text-xs text-slate-500">
              Scan via Google Pay, PhonePe, Paytm, or BHIM
            </p>

            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="w-full py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-xl text-xs font-extrabold cursor-pointer"
            >
              Done Scanning
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 6. ORDER SUCCESS RECEIPT & WHATSAPP MODAL                */}
      {/* ======================================================== */}
      {completedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-200 max-h-[92dvh] flex flex-col">
            <div className="px-5 pt-5 pb-4 bg-white border-b border-slate-100 text-center shrink-0">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto mb-2.5">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-black text-[#0F172A]">Bill Completed!</h3>
              <div className="mt-1.5 flex items-center justify-center gap-2 flex-wrap">
                {completedOrder.tokenNumber && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] text-xs font-black">
                    Token {formatTokenNumber(completedOrder.tokenNumber)}
                  </span>
                )}
                <span className="text-xs text-slate-500 font-semibold">
                  #{completedOrder.orderId}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium mt-1">
                {completedOrder.date}
              </p>
            </div>

            <div className="p-5 space-y-4 text-xs overflow-y-auto">
              <div className="flex justify-between items-center pb-2.5 border-b border-slate-100 text-slate-500 font-medium gap-2 flex-wrap">
                <span>
                  Customer:{" "}
                  <strong className="text-slate-900">{completedOrder.customerName}</strong>
                  {completedOrder.orderType === "dine_in" && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                      Dine-In{completedOrder.tableNumber ? ` #${completedOrder.tableNumber}` : ""}
                    </span>
                  )}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] font-black border border-blue-200">
                  {completedOrder.paymentMode}
                </span>
              </div>
              {completedOrder.notes && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1 font-semibold">
                  Note: {completedOrder.notes}
                </p>
              )}

              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {completedOrder.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between items-center text-slate-700">
                    <span className="truncate max-w-[220px] font-medium">
                      {it.qty}x {it.name}
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatMoney(it.price_cents * it.qty, sym)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-2.5 border-t border-dashed border-slate-200 space-y-1 text-slate-500">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="tabular-nums">
                    {formatMoney(completedOrder.subtotalCents, sym)}
                  </span>
                </div>
                {completedOrder.taxCents > 0 && (
                  <div className="flex justify-between">
                    <span>GST (5%)</span>
                    <span className="tabular-nums">
                      {formatMoney(completedOrder.taxCents, sym)}
                    </span>
                  </div>
                )}
                {(completedOrder.discountCents || 0) > 0 && (
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>Discount</span>
                    <span className="tabular-nums">
                      -{formatMoney(completedOrder.discountCents || 0, sym)}
                    </span>
                  </div>
                )}
                {completedOrder.paymentSplit && (
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Split Payment</span>
                    <span className="tabular-nums">
                      Cash {formatMoney(completedOrder.paymentSplit.cash_cents, sym)} + UPI{" "}
                      {formatMoney(completedOrder.paymentSplit.upi_cents, sym)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-sm font-black text-slate-900">
                  <span>Total Paid</span>
                  <span className="text-lg text-[#0F172A] tabular-nums">
                    {formatMoney(completedOrder.totalCents, sym)}
                  </span>
                </div>
                {isAdmin && (completedOrder.pointsEarned || 0) > 0 && (
                  <div className="pt-1 text-[11px] font-extrabold text-[#2563EB] flex items-center justify-between">
                    <span>Loyalty Points Earned</span>
                    <span>+{completedOrder.pointsEarned} pts</span>
                  </div>
                )}
              </div>

              {/* WhatsApp Bill Card */}
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-[#0F172A] flex items-center gap-1.5">
                    <MessageCircle className="w-4 h-4 text-emerald-600" /> WhatsApp Receipt
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyBillToClipboard(completedOrder)}
                    className="text-[10px] text-slate-700 font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{isCopied ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="10-digit mobile number"
                      value={modalPhone}
                      onChange={(e) => setModalPhone(sanitizeMobileInput(e.target.value))}
                      className={cn(
                        "w-full pl-8 pr-2 py-2 text-xs bg-white rounded-xl border outline-none font-semibold text-slate-900",
                        modalPhone.trim() && !modalPhoneValidation.valid
                          ? "border-rose-400 focus:border-rose-500 text-rose-700"
                          : "border-slate-200 focus:border-[#2563EB]"
                      )}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => sendWhatsAppBill(completedOrder, modalPhone)}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <span>Send</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
                {modalPhone.trim() && !modalPhoneValidation.valid && (
                  <p className="text-[10.5px] font-semibold text-rose-600 px-0.5">
                    {modalPhoneValidation.error}
                  </p>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceModalData(completedOrder);
                      setShowInvoiceModal(true);
                    }}
                    className="py-2.5 px-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-extrabold rounded-xl flex items-center justify-center gap-1 cursor-pointer text-xs"
                  >
                    <Download className="w-3.5 h-3.5 text-[#2563EB]" /> PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrintMode("receipt");
                      setTimeout(() => window.print(), 30);
                    }}
                    className="py-2.5 px-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-extrabold rounded-xl flex items-center justify-center gap-1 cursor-pointer text-xs"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-600" /> Slip
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrintMode("kot");
                      setTimeout(() => window.print(), 30);
                    }}
                    className="py-2.5 px-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-extrabold rounded-xl flex items-center justify-center gap-1 cursor-pointer text-xs"
                  >
                    <ChefHat className="w-3.5 h-3.5 text-amber-600" /> KOT
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setCompletedOrder(null)}
                  className="w-full py-3 px-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-extrabold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs shadow-sm"
                >
                  <span>Start Next Bill</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <InvoiceDetailsModal
        isOpen={showInvoiceModal}
        onClose={() => setShowInvoiceModal(false)}
        orderData={invoiceModalData}
      />

      {/* ======================================================== */}
      {/* 7. 58MM / 80MM THERMAL & DESKTOP PRINTABLE RECEIPT SLIP  */}
      {/* ======================================================== */}
      {completedOrder && (
        <div id="printable-receipt-wrapper" className="hidden print:block">
          <div id="printable-receipt" className="text-black bg-white">
            <div className="text-center pb-2 border-b border-dashed border-black">
              <h2 className="text-sm font-bold tracking-tight uppercase leading-tight">
                {business?.name || "STORE"}
              </h2>
              <p className="text-[10px] text-slate-700 mt-0.5 font-medium">
                {printMode === "kot" ? "KITCHEN ORDER TICKET (KOT)" : "TAX INVOICE / BILL RECEIPT"}
              </p>
            </div>

            <div className="py-2 border-b border-dashed border-black text-[10px] space-y-0.5">
              {completedOrder.tokenNumber && (
                <div className="text-center py-1 mb-1 border border-black font-black text-xs">
                  TOKEN {formatTokenNumber(completedOrder.tokenNumber)} •{" "}
                  {completedOrder.orderType === "dine_in" ? "DINE-IN" : "TAKEAWAY"}
                </div>
              )}
              <div className="flex justify-between">
                <span>
                  Bill #: <strong>{completedOrder.orderId}</strong>
                </span>
                <span>{completedOrder.date}</span>
              </div>
              <div className="flex justify-between">
                <span>Customer: {completedOrder.customerName || "Walk-in Customer"}</span>
                {completedOrder.tableNumber && (
                  <span>
                    Table: <strong>#{completedOrder.tableNumber}</strong>
                  </span>
                )}
              </div>
              {completedOrder.notes && (
                <div className="font-bold pt-0.5">Note: {completedOrder.notes}</div>
              )}
              {printMode === "receipt" && completedOrder.customerPhone && (
                <div>Phone: {completedOrder.customerPhone}</div>
              )}
            </div>

            {printMode === "kot" ? (
              <div className="py-2 border-b border-dashed border-black text-xs space-y-1">
                {completedOrder.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between font-bold">
                    <span>{it.name}</span>
                    <span>x{it.qty}</span>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="py-2 border-b border-dashed border-black">
                  <table className="w-full text-left text-[10px]">
                    <thead>
                      <tr className="border-b border-black font-bold">
                        <th className="py-1">Item</th>
                        <th className="py-1 text-center">Qty</th>
                        <th className="py-1 text-right">Rate</th>
                        <th className="py-1 text-right">Amt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-dotted divide-slate-300">
                      {completedOrder.items.map((it, idx) => (
                        <tr key={idx}>
                          <td className="py-1 pr-1 font-medium leading-tight">{it.name}</td>
                          <td className="py-1 text-center font-bold">{it.qty}</td>
                          <td className="py-1 text-right">
                            {formatMoney(it.price_cents, sym)}
                          </td>
                          <td className="py-1 text-right font-bold">
                            {formatMoney(it.price_cents * it.qty, sym)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="py-2 border-b border-dashed border-black text-[10px] space-y-1">
                  <div className="flex justify-between">
                    <span>
                      Subtotal ({completedOrder.items.reduce((s, i) => s + i.qty, 0)} items)
                    </span>
                    <span>{formatMoney(completedOrder.subtotalCents, sym)}</span>
                  </div>
                  {completedOrder.taxCents > 0 && (
                    <div className="flex justify-between">
                      <span>GST (5%)</span>
                      <span>{formatMoney(completedOrder.taxCents, sym)}</span>
                    </div>
                  )}
                  {(completedOrder.discountCents || 0) > 0 && (
                    <div className="flex justify-between font-bold">
                      <span>Discount</span>
                      <span>-{formatMoney(completedOrder.discountCents || 0, sym)}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-baseline pt-1 border-t border-black text-xs font-black">
                    <span>NET TOTAL</span>
                    <span className="text-sm font-black">
                      {formatMoney(completedOrder.totalCents, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[10px] pt-0.5 text-slate-700">
                    <span>Payment Mode:</span>
                    <span className="font-bold uppercase">
                      {completedOrder.paymentMode}
                      {completedOrder.paymentSplit
                        ? ` (Cash ${formatMoney(completedOrder.paymentSplit.cash_cents, sym)} + UPI ${formatMoney(completedOrder.paymentSplit.upi_cents, sym)})`
                        : ""}
                    </span>
                  </div>
                  {isAdmin && (completedOrder.pointsEarned || 0) > 0 && (
                    <div className="flex justify-between text-[10px] font-bold">
                      <span>Points Earned:</span>
                      <span>+{completedOrder.pointsEarned} pts</span>
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="pt-2 text-center text-[9px] text-slate-700 space-y-1">
              <p className="font-semibold">
                {printMode === "kot" ? "--- END OF KOT ---" : "Thank you for your visit!"}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 8. RECENT BILLS SLIDE-OVER & ADMIN VOID MODAL            */}
      {/* ======================================================== */}
      {showRecentDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
          onClick={() => setShowRecentDrawer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-sm font-black text-slate-900">Recent Counter Bills</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRecentDrawer(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {recentLoading ? (
                <p className="text-xs text-slate-500 text-center py-8">Loading recent bills...</p>
              ) : recentOrders.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No bills recorded on this device yet.</p>
              ) : (
                recentOrders.map((ord) => {
                  const cancelled = isOrderCancelled(ord.status);
                  return (
                    <div
                      key={ord.id}
                      className={cn(
                        "p-3 rounded-2xl border space-y-2",
                        cancelled
                          ? "bg-rose-50/40 border-rose-200"
                          : "bg-slate-50 border-slate-200"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {ord.token_number && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-black">
                                {formatTokenNumber(ord.token_number)}
                              </span>
                            )}
                            <span className="text-xs font-black text-slate-900">
                              #{ord.order_number || ord.id.slice(0, 8).toUpperCase()}
                            </span>
                            {cancelled && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-black">
                                VOIDED
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {ord.customer_name || "Walk-in Customer"} •{" "}
                            {new Date(ord.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "text-sm font-black tabular-nums",
                            cancelled ? "line-through text-rose-600" : "text-slate-900"
                          )}
                        >
                          {formatMoney(ord.total_cents, sym)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleReprintRecent(ord)}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-extrabold text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" /> Reprint / WhatsApp
                        </button>
                        {isAdmin && !cancelled && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidTarget(ord);
                              setVoidReason("");
                            }}
                            className="py-1.5 px-2.5 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-[11px] font-extrabold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3 h-3" /> Void
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {voidTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setVoidTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-3 shadow-2xl border border-slate-200"
          >
            <h3 className="text-sm font-black text-slate-900">
              Void Bill #{voidTarget.order_number || voidTarget.id.slice(0, 8).toUpperCase()}?
            </h3>
            <p className="text-xs text-slate-500">
              This marks the bill cancelled, restores deducted stock/recipes, and reverses any loyalty points.
            </p>
            <input
              type="text"
              placeholder="Reason (e.g. Wrong item / customer cancelled)"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-rose-500 outline-none font-medium"
            />
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold cursor-pointer"
              >
                Keep Bill
              </button>
              <button
                type="button"
                disabled={isVoiding}
                onClick={() => void handleVoidRecentOrder()}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {isVoiding ? "Voiding..." : "Confirm Void"}
              </button>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        @media print {
          html,
          body {
            height: auto !important;
            min-height: 0 !important;
            max-height: 100% !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          body > * {
            visibility: hidden !important;
          }
          #printable-receipt-wrapper,
          #printable-receipt-wrapper *,
          #printable-receipt,
          #printable-receipt * {
            visibility: visible !important;
          }
          #printable-receipt-wrapper {
            display: block !important;
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          #printable-receipt {
            position: relative !important;
            display: block !important;
            width: 100% !important;
            max-width: 78mm !important;
            margin: 0 auto !important;
            padding: 4px 8px !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-sizing: border-box !important;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace !important;
            page-break-after: avoid !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          @page {
            margin: 0;
            size: auto;
          }
        }
      `}</style>
    </div>
  );
}

function LockedCafePosView() {
  return (
    <div className="min-h-[calc(100vh-68px)] flex items-center justify-center p-4 bg-slate-50">
      <div className="max-w-md w-full bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 text-center space-y-5 shadow-xl text-[#0F172A]">
        <div className="relative inline-block">
          <div className="w-20 h-20 rounded-3xl bg-blue-50 border border-blue-200/60 flex items-center justify-center text-blue-600 mx-auto shadow-inner">
            <Coffee size={38} />
          </div>
          <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-amber-50 border border-amber-300 flex items-center justify-center text-amber-500 shadow-md">
            <BoldFilledLock size={14} />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200/80">
            <BoldFilledLock size={11} className="text-amber-500" />
            <span>Retail POS Locked</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-[#0F172A]">
            Cafe POS is Locked
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 leading-relaxed max-w-sm mx-auto">
            This workspace is configured exclusively for <strong>B2B Supply &amp; Wholesale</strong>. Retail billing and counter receipts are locked.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-left text-xs text-slate-600 flex items-start gap-2.5">
          <Shield size={16} className="text-blue-600 shrink-0 mt-0.5" />
          <p className="leading-snug">
            To activate retail counter billing alongside B2B wholesale, contact your Super Administrator from the CounterCub Command Center.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-1">
          <Link
            href="/b2b"
            className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-bold text-white text-center"
          >
            Go to B2B Supply Hub
          </Link>
          <Link
            href="/b2b/dispatch"
            className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs sm:text-sm font-bold text-slate-700 border border-slate-200 text-center"
          >
            Quick Dispatch
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function BillingPage() {
  const { isModuleEnabled } = useTenant();
  const isBillingEnabled = isModuleEnabled ? isModuleEnabled("billing") : true;

  if (!isBillingEnabled) {
    return <LockedCafePosView />;
  }

  return <RetailBillingView />;
}
