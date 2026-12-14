"use client";

import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useCart, totalCents, CartItem } from "@/store/cart";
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
  totalCents: number;
  pointsEarned?: number;
  pointsRedeemed?: number;
  paymentMode: string;
  customerName: string;
  customerPhone?: string;
  tableNumber?: string;
  date: string;
};

function formatMoney(cents: number, sym = "₹"): string {
  const rupees = cents / 100;
  return Number.isInteger(rupees) ? `${sym}${rupees}` : `${sym}${rupees.toFixed(2)}`;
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
  const [viewMode, setViewMode] = useState<"grid" | "compact">("grid");

  // Cart store
  const items = useCart((s) => s.items);
  const increment = useCart((s) => s.increment);
  const decrement = useCart((s) => s.decrement);
  const removeItem = useCart((s) => s.removeItem);
  const clear = useCart((s) => s.clear);

  // Checkout controls
  const [showCustomerStrip, setShowCustomerStrip] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<PosCustomerLookupMatch | null>(null);
  const [redeemPointsEnabled, setRedeemPointsEnabled] = useState(false);
  const [tableNumber, setTableNumber] = useState("");
  const [paymentMode, setPaymentMode] = useState<"upi" | "cash" | "card">("upi");
  const [cashTendered, setCashTendered] = useState<string>("");
  const [applyGst, setApplyGst] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  // Modals & sheets
  const [showQrModal, setShowQrModal] = useState(false);
  const [upiQrDataUrl, setUpiQrDataUrl] = useState("");
  const [showMobileCartSheet, setShowMobileCartSheet] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(null);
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
    return [{ id: "cat-all", name: "All", icon_emoji: "✨" }, ...source];
  }, [cloudCatalog, localCategories]);

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  // Live stock badges (only computed when Cafe POS Inventory is ON)
  const stockBadgeByProductId = useMemo(() => {
    const map = new Map<string, { status: "ok" | "low" | "out"; label: string }>();
    if (!isPosInventoryOn || !posInvData?.enabled) return map;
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
      if (m.stockStatus === "out") {
        map.set(p.id, { status: "out", label: "Out" });
      } else if (m.stockStatus === "low") {
        map.set(p.id, { status: "low", label: `Low: ${m.availableUnits}` });
      }
    }
    return map;
  }, [isPosInventoryOn, posInvData, products]);

  // Filtered menu items
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (activeCat !== "cat-all" && p.category_id !== activeCat) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.unit_label.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, activeCat, searchQuery]);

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
  const discountCents = appliedRedeem.discountCents;
  const finalTotalCents = Math.max(0, rawSubtotalCents + taxCents - discountCents);
  const phoneValidation = useMemo(
    () => validateIndianMobile(customerPhone, { required: false }),
    [customerPhone]
  );
  const modalPhoneValidation = useMemo(
    () => validateIndianMobile(modalPhone, { required: false }),
    [modalPhone]
  );
  const estimatedPointsEarned = phoneValidation.valid && phoneValidation.normalized
    ? computeEarnedPoints(finalTotalCents / 100, loyaltyConfig)
    : 0;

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

  const addProductToCart = useCallback(
    (p: Product) => {
      increment({
        product_id: p.id,
        name: p.name,
        price_cents: p.price_cents,
        qty: 1,
        image_url: null,
        unit_label: p.unit_label,
      });
    },
    [increment]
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

    if (!phoneValidation.valid) {
      setShowCustomerStrip(true);
      toast({
        title: "Invalid WhatsApp Number",
        description: phoneValidation.error || "Enter a valid 10-digit mobile number.",
        variant: "error",
      });
      return;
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
      let allocated = allocateLocalOfflineOrderNumbers(activeBizId);
      if (typeof navigator === "undefined" || navigator.onLine) {
        try {
          const headers = await getAuthHeaders();
          const seqRes = await fetch("/api/pos/orders/next-number", {
            method: "POST",
            headers,
            body: JSON.stringify({ business_id: activeBizId }),
          });
          if (seqRes.ok) {
            const seqJson = (await seqRes.json()) as {
              token_number?: number;
              order_number?: string;
              date_key?: string;
            };
            if (seqJson.token_number && seqJson.order_number) {
              allocated = {
                token_number: seqJson.token_number,
                order_number: seqJson.order_number,
                date_key: seqJson.date_key || allocated.date_key,
                is_offline: false,
              };
              syncLocalOrderCounterFloor(activeBizId, allocated.date_key, allocated.token_number);
            }
          }
        } catch {
          // Keep offline fallback allocation so billing never stalls
        }
      }

      const displayOrderId = allocated.order_number;
      const cleanCustomerName = customerName.trim() || "Walk-in Customer";
      const normalizedPhone = phoneValidation.normalized || null;

      const orderPayload: LocalOrder = {
        id: orderRecordId,
        user_id: localUserId,
        total_cents: finalTotalCents,
        subtotal_cents: rawSubtotalCents,
        tax_cents: taxCents,
        discount_cents: discountCents,
        status: "completed",
        business_id: activeBizId,
        payment_mode: (paymentMode || "cash").toLowerCase(),
        customer_name: cleanCustomerName,
        customer_phone: normalizedPhone,
        table_number: tableNumber.trim() || null,
        token_number: allocated.token_number,
        order_number: displayOrderId,
        created_at: new Date().toISOString(),
        is_offline: typeof navigator !== "undefined" ? !navigator.onLine : false,
      };

      const rows: LocalOrderItem[] = cartList.map((i) => ({
        id: crypto.randomUUID(),
        order_id: orderRecordId,
        product_id: i.product_id,
        qty: i.qty,
        price_cents: i.price_cents,
        business_id: activeBizId,
      }));

      // 1. Instant local IndexedDB persistence
      await putItem<LocalOrder>(STORES.orders, orderPayload);
      await bulkPutItems<LocalOrderItem>(STORES.order_items, rows);

      // 2. Queue idempotent cloud sync + stock/recipe deduction
      await enqueueSyncOperation({
        businessId: activeBizId,
        userId: localUserId,
        tableName: "orders",
        action: "INSERT",
        payload: {
          id: orderPayload.id,
          user_id: orderPayload.user_id,
          total_cents: orderPayload.total_cents,
          subtotal_cents: orderPayload.subtotal_cents,
          tax_cents: orderPayload.tax_cents,
          discount_cents: orderPayload.discount_cents,
          status: orderPayload.status,
          business_id: orderPayload.business_id,
          payment_mode: orderPayload.payment_mode,
          customer_name: orderPayload.customer_name,
          customer_phone: orderPayload.customer_phone,
          table_number: orderPayload.table_number,
          token_number: orderPayload.token_number,
          order_number: orderPayload.order_number,
          created_at: orderPayload.created_at,
        },
        customId: orderRecordId,
      });

      await enqueueSyncOperation({
        businessId: activeBizId,
        userId: localUserId,
        tableName: "order_items",
        action: "INSERT",
        payload: rows,
      });

      await enqueueSyncOperation({
        businessId: activeBizId,
        userId: localUserId,
        tableName: "stock_adjust",
        action: "RPC",
        payload: {
          items: rows.map((r) => ({ product_id: r.product_id, qty: r.qty })),
          idempotency_key: `pos_stock_${orderRecordId}`,
        },
        customId: `stock_adjust_${orderRecordId}`,
      });

      if (normalizedPhone) {
        const loyaltyPayload = {
          order_id: orderRecordId,
          customer_name: cleanCustomerName,
          customer_phone: normalizedPhone,
          total_cents: finalTotalCents,
          points_redeemed: appliedRedeem.pointsUsed,
        };
        let syncedDirectly = false;
        if (typeof navigator === "undefined" || navigator.onLine) {
          try {
            const headers = await getAuthHeaders();
            const lRes = await fetch("/api/pos/customers/lookup", {
              method: "POST",
              headers,
              body: JSON.stringify({ ...loyaltyPayload, business_id: activeBizId }),
            });
            syncedDirectly = lRes.ok;
          } catch {
            syncedDirectly = false;
          }
        }
        if (!syncedDirectly) {
          await enqueueSyncOperation({
            businessId: activeBizId,
            userId: localUserId,
            tableName: "pos_customer_loyalty",
            action: "RPC",
            payload: loyaltyPayload,
            customId: `pos_loyalty_${orderRecordId}`,
          });
        }
        queryClient.invalidateQueries({ queryKey: ["customer-directory", activeBizId] });
        queryClient.invalidateQueries({ queryKey: ["pos-customer-lookup", activeBizId] });
      }

      const receiptData: CompletedOrder = {
        orderId: displayOrderId,
        tokenNumber: allocated.token_number,
        items: [...cartList],
        subtotalCents: rawSubtotalCents,
        taxCents,
        discountCents,
        totalCents: finalTotalCents,
        pointsEarned: estimatedPointsEarned,
        pointsRedeemed: appliedRedeem.pointsUsed,
        paymentMode: paymentMode.toUpperCase(),
        customerName: cleanCustomerName,
        customerPhone: normalizedPhone || "",
        tableNumber: tableNumber.trim(),
        date: new Date().toLocaleString(),
      };

      setCompletedOrder(receiptData);
      setModalPhone(normalizedPhone || "");

      clear();
      setCustomerName("");
      setCustomerPhone("");
      setSelectedCustomer(null);
      setRedeemPointsEnabled(false);
      setTableNumber("");
      setCashTendered("");
      setShowMobileCartSheet(false);

      toast({
        title: "Bill Completed!",
        description: `${formatMoney(finalTotalCents, sym)} via ${paymentMode.toUpperCase()}`,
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
    business?.id,
    cartList,
    clear,
    customerName,
    discountCents,
    estimatedPointsEarned,
    appliedRedeem.pointsUsed,
    finalTotalCents,
    paymentMode,
    phoneValidation,
    queryClient,
    rawSubtotalCents,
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
      ? `🎫 *Token:* ${formatTokenNumber(order.tokenNumber)}\n`
      : "";
    const tableLine = order.tableNumber ? `🪑 *Table:* #${order.tableNumber}\n` : "";

    return `🧾 *${businessTitle}*
━━━━━━━━━━━━━━━━━━━━
${tokenLine}📅 *Date:* ${order.date}
🏷️ *Bill #:* ${order.orderId}
👤 *Customer:* ${order.customerName || "Walk-in Customer"}
${tableLine}━━━━━━━━━━━━━━━━━━━━
*ITEMS:*
${itemsList}
━━━━━━━━━━━━━━━━━━━━
💰 *Subtotal:* ${formatMoney(order.subtotalCents, sym)}
${order.taxCents > 0 ? `🏛️ *GST (5%):* ${formatMoney(order.taxCents, sym)}\n` : ""}💵 *Total Paid:* ${formatMoney(order.totalCents, sym)} (${order.paymentMode})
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

  const hasCustomerMeta = Boolean(tableNumber.trim() || customerName.trim() || customerPhone.trim());

  // Reusable payment & totals controls (used in both Desktop Rail & Mobile Sheet)
  const renderCheckoutControls = (compact = false) => (
    <div className={cn("shrink-0 border-t border-slate-200 bg-slate-50/80 space-y-2.5", compact ? "p-3.5" : "p-4")}>
      {/* Payment Mode Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
          <span>Payment Mode</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setApplyGst((v) => !v)}
              className={cn(
                "px-2 py-0.5 rounded-md text-[10.5px] font-extrabold border transition-colors cursor-pointer",
                applyGst
                  ? "bg-blue-50 text-[#2563EB] border-blue-200"
                  : "bg-white text-slate-500 border-slate-200 hover:text-slate-800"
              )}
            >
              GST 5%: {applyGst ? "ON" : "OFF"}
            </button>
            {paymentMode === "upi" && (
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="text-[#2563EB] font-extrabold text-[11px] inline-flex items-center gap-1 hover:underline cursor-pointer"
              >
                <QrCode className="w-3 h-3" /> QR
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-xs font-extrabold">
          {(
            [
              { id: "upi", label: "UPI / QR", Icon: QrCode },
              { id: "cash", label: "Cash", Icon: Banknote },
              { id: "card", label: "Card", Icon: CreditCard },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setPaymentMode(id)}
              className={cn(
                "py-2 rounded-xl border flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                paymentMode === id
                  ? "bg-[#2563EB] text-white border-[#2563EB] shadow-xs"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
              )}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Cash Tendered + Quick Denomination Pills */}
        {paymentMode === "cash" && (
          <div className="p-2.5 bg-white rounded-xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 font-semibold">Cash Received</span>
              <div className="flex items-center gap-1">
                <span className="font-bold text-slate-400">{sym}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder={(finalTotalCents / 100).toFixed(0)}
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  className="w-24 text-right font-black text-slate-900 border-b border-slate-300 focus:border-[#2563EB] outline-none text-xs py-0.5"
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setCashTendered((finalTotalCents / 100).toFixed(2))}
                className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-[#2563EB] text-[10px] font-extrabold text-slate-700 cursor-pointer"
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
                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-[#2563EB] text-[10px] font-extrabold text-slate-700 cursor-pointer"
                >
                  +{sym}
                  {amt}
                </button>
              ))}
            </div>
            {cashNumCents > finalTotalCents && (
              <div className="flex items-center justify-between text-xs pt-1.5 border-t border-dashed border-slate-200 font-extrabold text-emerald-700">
                <span>Change Due</span>
                <span>{formatMoney(changeDueCents, sym)}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Totals Box */}
      <div className="bg-white px-3 py-2.5 rounded-xl border border-slate-200 space-y-1 text-xs">
        {selectedCustomer && maxRedeemPreview.pointsUsed > 0 && (
          <div className="pb-1.5 mb-1 border-b border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-[#2563EB] inline-flex items-center gap-1">
              <Star className="w-3 h-3 fill-[#2563EB]" />
              {selectedCustomer.points_balance} pts available
            </span>
            <button
              type="button"
              onClick={() => setRedeemPointsEnabled((v) => !v)}
              className={cn(
                "px-2 py-0.5 rounded-lg text-[10.5px] font-black border cursor-pointer transition-colors",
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
        <div className="flex justify-between text-slate-500 font-medium">
          <span>Subtotal ({cartCount} items)</span>
          <span className="font-bold text-slate-900 tabular-nums">
            {formatMoney(rawSubtotalCents, sym)}
          </span>
        </div>
        {taxCents > 0 && (
          <div className="flex justify-between text-slate-500 font-medium">
            <span>GST (5%)</span>
            <span className="tabular-nums">{formatMoney(taxCents, sym)}</span>
          </div>
        )}
        {discountCents > 0 && (
          <div className="flex justify-between text-emerald-700 font-bold">
            <span>Loyalty Discount ({appliedRedeem.pointsUsed} pts)</span>
            <span className="tabular-nums">-{formatMoney(discountCents, sym)}</span>
          </div>
        )}
        <div className="pt-1.5 border-t border-slate-100 flex justify-between items-baseline">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Total Payable
          </span>
          <span className="text-xl font-black text-[#0F172A] tabular-nums">
            {formatMoney(finalTotalCents, sym)}
          </span>
        </div>
      </div>

      {/* Primary Checkout CTA */}
      <button
        type="button"
        disabled={cartList.length === 0 || isSubmitting}
        onClick={() => void submitOrder()}
        className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-sm shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        {isSubmitting ? (
          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
        ) : (
          <>
            <span>Complete &amp; Bill • {formatMoney(finalTotalCents, sym)}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </>
        )}
      </button>
    </div>
  );

  return (
    <div className="h-dvh max-h-dvh w-full bg-[#F8FAFC] flex flex-col overflow-hidden select-none">
      {/* ======================================================== */}
      {/* 1. COMPACT RESPONSIVE POS HEADER                         */}
      {/* ======================================================== */}
      <header className="bg-white border-b border-[#E2E8F0] shrink-0 z-30 px-3 sm:px-5 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Mobile Drawer Trigger / Desktop Store Title */}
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
            <div className="hidden md:flex w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/20 items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
                {business?.name || "CounterCub POS"}
              </h1>
              <p className="text-[11px] font-semibold text-slate-500 truncate leading-tight mt-0.5">
                {storeId ? `${storeId} • ` : ""}Fast Counter Billing
              </p>
            </div>
          </div>

          {/* Center: Desktop Search Bar */}
          <div className="flex-1 max-w-md hidden md:block">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search menu items... (Press '/' to focus)"
                className="w-full pl-9 pr-8 py-2 bg-slate-50 focus:bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 rounded-xl border border-slate-200 focus:border-[#2563EB] focus:ring-2 focus:ring-[#EFF6FF] outline-none transition-all font-medium"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-slate-200 text-slate-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right: Quick Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SyncStatusBadge variant="compact" />
            {isAdmin && (
              <Link
                href="/products"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-[#2563EB] border border-slate-200 transition-colors"
                title="Manage Menu, Prices & Inventory"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Menu</span>
              </Link>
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
        {/* LEFT: Categories + Image-Free Tactile Menu Grid */}
        <main className="flex-1 min-w-0 min-h-0 p-2.5 sm:p-4 flex flex-col gap-2.5 sm:gap-3 overflow-hidden">
          {/* Categories Carousel */}
          <div className="shrink-0 flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {categories.map((cat) => {
              const active = activeCat === cat.id;
              const count =
                cat.id === "cat-all"
                  ? products.length
                  : products.filter((p) => p.category_id === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCat(cat.id)}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all shrink-0 cursor-pointer border",
                    active
                      ? "bg-[#2563EB] text-white border-[#2563EB] shadow-xs"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900"
                  )}
                >
                  <span className="text-sm leading-none">{cat.icon_emoji}</span>
                  <span>{cat.name}</span>
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded-md text-[10px] font-extrabold",
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Scrollable Menu Area */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar pb-24 lg:pb-4">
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
                  {products.length === 0 ? "Your POS menu is empty" : "No matching items"}
                </h3>
                <p className="text-xs text-slate-500 max-w-xs">
                  {products.length === 0
                    ? "Add items in Menu & Pricing to start fast counter billing."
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
                    Reset Filter
                  </button>
                ) : null}
              </div>
            ) : viewMode === "grid" ? (
              /* Image-Free High-Density Tactile Tile Grid */
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-2.5 sm:gap-3">
                {filteredProducts.map((p) => {
                  const qInCart = items[p.id]?.qty || 0;
                  const cat = p.category_id ? categoryById.get(p.category_id) : undefined;
                  const stockBadge = stockBadgeByProductId.get(p.id);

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
                        "group bg-white rounded-2xl border p-3 flex flex-col justify-between gap-2.5 transition-all cursor-pointer active:scale-[0.98] relative text-left min-h-[118px]",
                        qInCart > 0
                          ? "border-[#2563EB] ring-2 ring-[#2563EB]/15 shadow-xs bg-blue-50/20"
                          : "border-slate-200/90 hover:border-[#2563EB]/50 hover:shadow-xs"
                      )}
                    >
                      {/* Top Meta Row: Emoji + Portion + Stock Badge / Qty Pill */}
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-xs shrink-0">
                            {cat?.icon_emoji || "☕"}
                          </span>
                          {p.unit_label && (
                            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-md truncate">
                              {p.unit_label}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {stockBadge && (
                            <span
                              className={cn(
                                "px-1.5 py-0.5 rounded-md text-[9.5px] font-black border",
                                stockBadge.status === "out"
                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                              )}
                            >
                              {stockBadge.label}
                            </span>
                          )}
                          {qInCart > 0 && (
                            <span className="min-w-[20px] h-5 px-1 rounded-full bg-[#2563EB] text-white text-[10.5px] font-black flex items-center justify-center">
                              {qInCart}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Title + Price Row & Optional Subtitle */}
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-xs sm:text-[13px] font-extrabold text-[#0F172A] leading-snug line-clamp-2 break-words min-w-0">
                            {p.name}
                          </h3>
                          <span className="text-sm sm:text-[15px] font-black text-[#0F172A] tabular-nums shrink-0 leading-snug">
                            {formatMoney(p.price_cents, sym)}
                          </span>
                        </div>
                        {p.subtitle && (
                          <p className="text-[10.5px] text-slate-400 line-clamp-1">
                            {p.subtitle}
                          </p>
                        )}
                      </div>

                      {/* Full-Width Big Add / Stepper Button (Mobile & Desktop) */}
                      <div className="pt-2 border-t border-slate-100">
                        {qInCart === 0 ? (
                          <span className="w-full h-10 px-3 rounded-xl bg-[#EFF6FF] group-hover:bg-[#2563EB] text-[#2563EB] group-hover:text-white border border-[#2563EB]/20 text-xs font-extrabold transition-colors inline-flex items-center justify-center gap-1.5">
                            <Plus className="w-4 h-4" /> Add
                          </span>
                        ) : (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full flex items-center justify-between bg-[#2563EB] text-white rounded-xl p-1 shadow-2xs"
                          >
                            <button
                              type="button"
                              onClick={() => decrement(p.id)}
                              aria-label={`Decrease ${p.name}`}
                              className="flex-1 h-9 flex items-center justify-center rounded-lg hover:bg-[#1D4ED8] active:bg-[#1E40AF] cursor-pointer"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="min-w-[32px] text-center text-sm font-black tabular-nums">
                              {qInCart}
                            </span>
                            <button
                              type="button"
                              onClick={() => addProductToCart(p)}
                              aria-label={`Increase ${p.name}`}
                              className="flex-1 h-9 flex items-center justify-center rounded-lg hover:bg-[#1D4ED8] active:bg-[#1E40AF] cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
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
                {filteredProducts.map((p) => {
                  const qInCart = items[p.id]?.qty || 0;
                  const cat = p.category_id ? categoryById.get(p.category_id) : undefined;
                  const stockBadge = stockBadgeByProductId.get(p.id);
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
                          <button
                            type="button"
                            onClick={() => addProductToCart(p)}
                            className="px-3 py-1.5 rounded-xl bg-[#EFF6FF] text-[#2563EB] hover:bg-[#2563EB] hover:text-white border border-[#2563EB]/20 text-xs font-extrabold cursor-pointer"
                          >
                            + Add
                          </button>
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
                              onClick={() => addProductToCart(p)}
                              className="w-7 h-7 flex items-center justify-center hover:bg-[#1D4ED8] rounded-lg cursor-pointer"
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
          </div>
        </main>

        {/* ======================================================== */}
        {/* RIGHT: DOCKED DESKTOP CHECKOUT RAIL (>= lg)              */}
        {/* ======================================================== */}
        <aside className="hidden lg:flex w-[360px] xl:w-[400px] 2xl:w-[430px] bg-white border-l border-slate-200 flex-col shrink-0 h-full overflow-hidden">
          {/* Header + Collapsible Customer/Table Strip */}
          <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/20 flex items-center justify-center shrink-0">
                  <Receipt className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-black text-slate-900 leading-tight">
                    Current Bill
                  </h2>
                  <p className="text-[11px] text-slate-500 font-semibold">
                    {cartCount} {cartCount === 1 ? "item" : "items"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCustomerStrip((v) => !v)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors",
                    showCustomerStrip || hasCustomerMeta
                      ? "bg-blue-50 text-[#2563EB] border-blue-200"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                  )}
                >
                  <User className="w-3 h-3" />
                  <span className="max-w-[110px] truncate">
                    {customerName.trim() ||
                      (phoneValidation.normalized ? phoneValidation.normalized : null) ||
                      (tableNumber ? `Table #${tableNumber}` : "+ Customer")}
                  </span>
                  {showCustomerStrip ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
                {cartCount > 0 && (
                  <button
                    type="button"
                    onClick={clear}
                    title="Clear Bill"
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {showCustomerStrip && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-2 gap-2">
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
                  <input
                    type="text"
                    placeholder="Customer Name"
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      if (selectedCustomer) {
                        setSelectedCustomer(null);
                        setRedeemPointsEnabled(false);
                      }
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] outline-none font-medium"
                  />
                </div>
                <div className="space-y-1">
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-[#2563EB] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="10-digit WhatsApp # (optional for e-bill & points)"
                      value={customerPhone}
                      onChange={(e) => {
                        setCustomerPhone(sanitizeMobileInput(e.target.value));
                        if (selectedCustomer) {
                          setSelectedCustomer(null);
                          setRedeemPointsEnabled(false);
                        }
                      }}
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
                        <span className="text-[10.5px] font-black text-[#2563EB] shrink-0">
                          ⭐ {m.points_balance} pts
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 space-y-2">
            {cartList.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
                <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-300 mb-3">
                  <ShoppingBag className="w-7 h-7 stroke-1.5" />
                </div>
                <h4 className="text-sm font-bold text-slate-700">No items in bill</h4>
                <p className="text-xs text-slate-400 mt-1 max-w-[200px]">
                  Tap any tile on the left to add items instantly.
                </p>
              </div>
            ) : (
              cartList.map((item) => (
                <div
                  key={item.product_id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70"
                >
                  <div className="min-w-0 flex-1">
                    <h4 className="text-xs font-extrabold text-slate-900 truncate">
                      {item.name}
                    </h4>
                    <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                      {formatMoney(item.price_cents, sym)} each
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => decrement(item.product_id)}
                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-black text-slate-900 tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => increment(item)}
                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                    </div>

                    <span className="text-xs font-black text-slate-900 min-w-[52px] text-right tabular-nums">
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
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none">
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
                          onClick={() => increment(item)}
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
              <div className="flex justify-between items-center pb-2.5 border-b border-slate-100 text-slate-500 font-medium">
                <span>
                  Customer:{" "}
                  <strong className="text-slate-900">{completedOrder.customerName}</strong>
                </span>
                <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] font-black border border-blue-200">
                  {completedOrder.paymentMode}
                </span>
              </div>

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
                <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-sm font-black text-slate-900">
                  <span>Total Paid</span>
                  <span className="text-lg text-[#0F172A] tabular-nums">
                    {formatMoney(completedOrder.totalCents, sym)}
                  </span>
                </div>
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
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceModalData(completedOrder);
                      setShowInvoiceModal(true);
                    }}
                    className="py-2.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-extrabold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs"
                  >
                    <Download className="w-3.5 h-3.5 text-[#2563EB]" /> PDF Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="py-2.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-extrabold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-600" /> Print Slip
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
                TAX INVOICE / BILL RECEIPT
              </p>
            </div>

            <div className="py-2 border-b border-dashed border-black text-[10px] space-y-0.5">
              {completedOrder.tokenNumber && (
                <div className="text-center py-1 mb-1 border border-black font-black text-xs">
                  TOKEN {formatTokenNumber(completedOrder.tokenNumber)}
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
              {completedOrder.customerPhone && <div>Phone: {completedOrder.customerPhone}</div>}
            </div>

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
              <div className="flex justify-between items-baseline pt-1 border-t border-black text-xs font-black">
                <span>NET TOTAL</span>
                <span className="text-sm font-black">
                  {formatMoney(completedOrder.totalCents, sym)}
                </span>
              </div>
              <div className="flex justify-between text-[10px] pt-0.5 text-slate-700">
                <span>Payment Mode:</span>
                <span className="font-bold uppercase">{completedOrder.paymentMode}</span>
              </div>
            </div>

            <div className="pt-2 text-center text-[9px] text-slate-700 space-y-1">
              {completedOrder.tableNumber && (
                <div className="py-1 px-3 border border-black inline-block rounded font-bold text-xs my-1">
                  TOKEN #{completedOrder.tableNumber}
                </div>
              )}
              <p className="font-semibold">Thank you for your visit!</p>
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
            Daily Dispatch Slips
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
