"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTenant } from "@/lib/context/TenantContext";
import { useIsStoreAdmin } from "@/lib/hooks/useIsStoreAdmin";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils/cn";
import { supabaseClient } from "@/lib/supabaseClient";
import { format, parseISO } from "date-fns";
import {
  Send, Plus, Minus, Download, Store, Package, CheckCircle2,
  ArrowRight, Search, FileText, History, Eye, RotateCcw, X,
  LayoutGrid, List, ChevronDown, UserRound, Printer
} from "lucide-react";
import { generateBillPdf, BillPdfData } from "@/lib/utils/billPdf";
import {
  printB2BSlip,
  PRINT_PAPER_SIZES,
  loadSavedPrintPaperSize,
  savePrintPaperSize,
  type PrintPaperSize,
  type PrintPaperGroup,
} from "@/lib/utils/b2bPrintSlip";
import { putItem, STORES, LocalInvoice } from "@/lib/offline/db";
import {
  type BakerProduct,
  INITIAL_BAKER_PRODUCTS,
  capitalizeWords,
  normalizeBakerProduct,
  formatCafeName,
  DEFAULT_BAKER_SAMPLE_STORES,
  sanitizeBakerStores,
} from "@/lib/utils/bakerUtils";
import { fetchB2BClients, saveB2BClient, B2B_CUSTOMERS_UPDATED_EVENT } from "@/lib/services/b2bClients";
import {
  generateWhatsAppSlipMessage,
  resolveBusinessPaymentContact,
  summarizeB2BSlip,
  formatSlipDisplayDate,
  formatSlipTime,
  formatSlipDateWithTime,
  formatDispatchNumber,
} from "@/lib/utils/b2bSlipWhatsapp";
import { resolveStoreWhatsAppConfig } from "@/lib/whatsapp/whatsappConfig";
import { openWhatsAppDeepLink, WHATSAPP_WINDOW_NAME } from "@/lib/whatsapp/deepLink";
import { WhatsAppSlipModal } from "@/components/baker/WhatsAppSlipModal";
import { useB2BWorkspace, useCreateDispatchMutation, useRecordPaymentMutation } from "@/lib/hooks/useB2BData";
import { useChannelInventory } from "@/lib/hooks/useChannelInventory";
import {
  formatProductStockBadge,
  resolveProductInventoryMetrics,
  type ProductInventoryMetrics,
} from "@/lib/services/channelInventoryEngine";
import { useSearchParams } from "next/navigation";
import {
  LiveDispatchSlipRail,
  type DispatchSettlementMode,
  type DispatchPaymentMethod,
} from "@/components/baker/LiveDispatchSlipRail";

interface BakerStore {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  business_id?: string;
}

const WALKIN_STORE_ID = "__walkin_random__";

function sanitizeIndiaPhone(val: string): string {
  let digits = val.replace(/\D/g, "");
  if (digits.startsWith("91") && digits.length > 10) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0") && digits.length > 10) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

export default function BakerDispatchPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab");
  const bizId = business?.id || "default";

  // Authoritative cloud workspace data & mutation hooks via TanStack Query
  const { data: cloudWorkspace } = useB2BWorkspace(bizId);
  const createDispatchMutation = useCreateDispatchMutation(bizId);
  const recordPaymentMutation = useRecordPaymentMutation(bizId);
  const { isAdmin } = useIsStoreAdmin();
  const { data: b2bInv } = useChannelInventory(bizId, "b2b");
  const isInventoryOn = Boolean(
    b2bInv?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2b_inventory_enabled") : false)
  );

  // Tab State: "entry" (Unified Delivery & Return Slip) | "history" (Saved Slips)
  const [activeTab, setActiveTab] = useState<"entry" | "history">(() => {
    if (tabParam === "history") return "history";
    return "entry";
  });

  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (tabParam === "history") {
      setActiveTab("history");
    } else if (tabParam === "entry" || tabParam === "return") {
      setActiveTab("entry");
    }
  }, [tabParam]);

  // Stores
  const [stores, setStores] = useState<BakerStore[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [storeSearch, setStoreSearch] = useState("");
  const [isStorePickerOpen, setIsStorePickerOpen] = useState(false);
  const storePickerRef = useRef<HTMLDivElement | null>(null);
  const [walkinName, setWalkinName] = useState("");
  const [walkinPhone, setWalkinPhone] = useState("");
  const isWalkinSelected = selectedStoreId === WALKIN_STORE_ID;

  // Slip Date & Unified Settlement State (Partner Stores & Walk-in)
  const [slipDateIso, setSlipDateIso] = useState<string>(() => format(new Date(), "yyyy-MM-dd"));
  const [settlementMode, setSettlementMode] = useState<DispatchSettlementMode>("credit");
  const [partialPaidInput, setPartialPaidInput] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<DispatchPaymentMethod>("UPI");
  const draftHydratedBizRef = useRef<string | null>(null);

  const selectRecipientStore = (nextStoreId: string) => {
    setSelectedStoreId(nextStoreId);
    setSettlementMode(nextStoreId === WALKIN_STORE_ID ? "paid" : "credit");
    setPartialPaidInput("");
  };

  // Add Store Modal State
  const [isAddStoreOpen, setIsAddStoreOpen] = useState(false);
  const [newStoreName, setNewStoreName] = useState("");
  const [newStorePhone, setNewStorePhone] = useState("");
  const [newStoreAddress, setNewStoreAddress] = useState("");

  // Products
  const [products, setProducts] = useState<BakerProduct[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [productFilter, setProductFilter] = useState<"all" | "selected" | "returns">("all");
  const [productViewMode, setProductViewMode] = useState<"grid" | "list">("grid");
  const productSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      const savedMode = localStorage.getItem("bftone_b2b_product_view_mode");
      if (savedMode === "grid" || savedMode === "list") {
        setProductViewMode(savedMode);
      }
    } catch {}
  }, []);

  const handleSelectProductViewMode = (mode: "grid" | "list") => {
    setProductViewMode(mode);
    try {
      localStorage.setItem("bftone_b2b_product_view_mode", mode);
    } catch {}
  };
  const [deliveryQuantities, setDeliveryQuantities] = useState<Record<string, number>>({});
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [expandedReturnIds, setExpandedReturnIds] = useState<Record<string, boolean>>({});
  const [includePreviousDue, setIncludePreviousDue] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [savingIntent, setSavingIntent] = useState<"record" | "whatsapp" | "pdf" | null>(null);
  const [waModalState, setWaModalState] = useState<{
    open: boolean;
    title: string;
    recipientName: string;
    phone: string;
    message: string;
    reasonHint?: string;
  }>({
    open: false,
    title: "Send Dispatch on WhatsApp",
    recipientName: "",
    phone: "",
    message: "",
  });
  const [lastExpressSlip, setLastExpressSlip] = useState<any | null>(null);

  // Invoices / Saved Delivery Slips
  const [savedInvoices, setSavedInvoices] = useState<any[]>([]);
  const [historySearch, setHistorySearch] = useState("");
  const [createdSlipModal, setCreatedSlipModal] = useState<any | null>(null);
  const [viewingSlipDetails, setViewingSlipDetails] = useState<any | null>(null);
  const [printPaperSize, setPrintPaperSize] = useState<PrintPaperSize>("A4");

  useEffect(() => {
    setPrintPaperSize(loadSavedPrintPaperSize());
  }, []);

  const handleSelectPaperSize = (size: PrintPaperSize) => {
    setPrintPaperSize(size);
    savePrintPaperSize(size);
  };

  // Load Products, Stores & Past Invoices
  useEffect(() => {
    try {
      // 1. Products
      const storedProds = localStorage.getItem(`bftone_baker_products_${bizId}`);
      if (storedProds !== null) {
        const parsed = JSON.parse(storedProds);
        if (Array.isArray(parsed)) {
          setProducts(parsed.map(normalizeBakerProduct).filter((p: BakerProduct) => p.is_active));
        } else {
          setProducts([]);
        }
      } else {
        setProducts([]);
      }

      // 2. Stores (Baker's own B2B client customer shops)
      const storedCusts = localStorage.getItem(`bftone_customers_${bizId}`);
      if (storedCusts) {
        const parsed = JSON.parse(storedCusts);
        const cleaned = sanitizeBakerStores(parsed);
        if (cleaned.length > 0) {
          setStores(cleaned);
        }
      }

      // 3. Saved Invoices
      const storedInvs = localStorage.getItem(`bftone_b2b_dispatches_${bizId}`) || localStorage.getItem(`bftone_invoices_${bizId}`);
      if (storedInvs) {
        setSavedInvoices(JSON.parse(storedInvs));
      }
    } catch { }

    // Fetch authoritative partner stores from /api/b2b/clients (with localStorage auto-sync)
    if (bizId && bizId !== "default") {
      fetchB2BClients(bizId).then((serverClients) => {
        if (Array.isArray(serverClients) && serverClients.length > 0) {
          setStores(serverClients);
        }
      });
    }

    // Synchronize cloud data from TanStack Query
    if (cloudWorkspace) {
      if (Array.isArray(cloudWorkspace.invoices) && cloudWorkspace.invoices.length > 0) {
        setSavedInvoices(cloudWorkspace.invoices);
      }
      if (Array.isArray(cloudWorkspace.products)) {
        setProducts(cloudWorkspace.products.map(normalizeBakerProduct).filter((p: any) => p.is_active));
      }
      if (Array.isArray(cloudWorkspace.stores) && cloudWorkspace.stores.length > 0) {
        const sanitizedCloudStores = sanitizeBakerStores(cloudWorkspace.stores);
        setStores((prev) => {
          const prevKey = prev.map((s) => `${s.id}:${s.name}`).join("|");
          const nextKey = sanitizedCloudStores.map((s: any) => `${s.id}:${s.name}`).join("|");
          return prevKey === nextKey ? prev : sanitizedCloudStores;
        });
      }
    }

    const handleStoresUpdated = (e: any) => {
      if (e?.detail?.clients) {
        setStores(e.detail.clients);
      }
    };
    window.addEventListener(B2B_CUSTOMERS_UPDATED_EVENT, handleStoresUpdated);

    return () => {
      window.removeEventListener(B2B_CUSTOMERS_UPDATED_EVENT, handleStoresUpdated);
    };
  }, [bizId, business?.id]);

  // Synchronize cloud data reactively from TanStack Query (preserving any freshly saved local slip not yet returned)
  useEffect(() => {
    if (cloudWorkspace) {
      if (Array.isArray(cloudWorkspace.invoices) && cloudWorkspace.invoices.length > 0) {
        setSavedInvoices((prev) => {
          const cloudIds = new Set(
            cloudWorkspace.invoices.map((inv: any) => String(inv.id || inv.invoiceNumber || ""))
          );
          const nowMs = Date.now();
          const freshLocalOnly = prev.filter((inv: any) => {
            const key = String(inv.id || inv.invoiceNumber || "");
            if (!key || cloudIds.has(key)) return false;
            const ts = inv.createdAt || inv.created_at;
            if (!ts) return false;
            const ms = new Date(ts).getTime();
            return Number.isFinite(ms) && nowMs - ms < 60_000;
          });
          return [...freshLocalOnly, ...cloudWorkspace.invoices];
        });
      }
      if (Array.isArray(cloudWorkspace.products)) {
        setProducts(cloudWorkspace.products.map(normalizeBakerProduct).filter((p: any) => p.is_active));
      }
      if (Array.isArray(cloudWorkspace.stores) && cloudWorkspace.stores.length > 0) {
        const sanitizedCloudStores = sanitizeBakerStores(cloudWorkspace.stores);
        setStores((prev) => {
          const prevKey = prev.map((s) => `${s.id}:${s.name}`).join("|");
          const nextKey = sanitizedCloudStores.map((s: any) => `${s.id}:${s.name}`).join("|");
          return prevKey === nextKey ? prev : sanitizedCloudStores;
        });
      }
    }
  }, [cloudWorkspace]);

  // Hydrate in-progress draft from sessionStorage (preserves work across /b2b/products visits & refresh)
  useEffect(() => {
    if (typeof window === "undefined" || !bizId) return;
    if (draftHydratedBizRef.current === bizId) return;
    draftHydratedBizRef.current = bizId;
    try {
      const raw = sessionStorage.getItem(`bftone_b2b_dispatch_draft_${bizId}`);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.selectedStoreId === "string") setSelectedStoreId(saved.selectedStoreId);
      if (typeof saved.walkinName === "string") setWalkinName(saved.walkinName);
      if (typeof saved.walkinPhone === "string") setWalkinPhone(saved.walkinPhone);
      if (typeof saved.slipDateIso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saved.slipDateIso)) {
        setSlipDateIso(saved.slipDateIso);
      }
      if (saved.settlementMode === "credit" || saved.settlementMode === "paid" || saved.settlementMode === "partial") {
        setSettlementMode(saved.settlementMode);
      }
      if (typeof saved.partialPaidInput === "string") setPartialPaidInput(saved.partialPaidInput);
      if (saved.paymentMethod === "UPI" || saved.paymentMethod === "Cash") {
        setPaymentMethod(saved.paymentMethod);
      }
      if (saved.deliveryQuantities && typeof saved.deliveryQuantities === "object") {
        setDeliveryQuantities(saved.deliveryQuantities);
      }
      if (saved.returnQuantities && typeof saved.returnQuantities === "object") {
        setReturnQuantities(saved.returnQuantities);
        const expanded: Record<string, boolean> = {};
        Object.entries(saved.returnQuantities).forEach(([k, v]) => {
          if (Number(v) > 0) expanded[k] = true;
        });
        setExpandedReturnIds(expanded);
      }
    } catch { }
  }, [bizId]);

  // Auto-save draft changes to sessionStorage
  useEffect(() => {
    if (typeof window === "undefined" || !bizId || draftHydratedBizRef.current !== bizId) return;
    try {
      const payload = {
        selectedStoreId,
        walkinName,
        walkinPhone,
        slipDateIso,
        settlementMode,
        partialPaidInput,
        paymentMethod,
        deliveryQuantities,
        returnQuantities,
      };
      sessionStorage.setItem(`bftone_b2b_dispatch_draft_${bizId}`, JSON.stringify(payload));
    } catch { }
  }, [
    bizId,
    selectedStoreId,
    walkinName,
    walkinPhone,
    slipDateIso,
    settlementMode,
    partialPaidInput,
    paymentMethod,
    deliveryQuantities,
    returnQuantities,
  ]);

  // Prevent background body scroll when any modal is active
  useEffect(() => {
    const hasOpenModal = Boolean(createdSlipModal || viewingSlipDetails || isAddStoreOpen);
    if (typeof document !== "undefined") {
      if (hasOpenModal) {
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
  }, [createdSlipModal, viewingSlipDetails, isAddStoreOpen]);

  // Close the searchable store picker on outside click or Escape
  useEffect(() => {
    if (!isStorePickerOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (storePickerRef.current && !storePickerRef.current.contains(e.target as Node)) {
        setIsStorePickerOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsStorePickerOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isStorePickerOpen]);

  const selectedStore = useMemo(() => {
    if (!selectedStoreId) return null;
    if (selectedStoreId === WALKIN_STORE_ID) {
      return {
        id: WALKIN_STORE_ID,
        name: walkinName.trim() ? capitalizeWords(walkinName.trim()) : "Walk-in / Random Supply",
        phone: walkinPhone.trim() ? `+91 ${walkinPhone.trim()}` : "",
        address: "",
      };
    }
    return stores.find((s) => s.id === selectedStoreId) || null;
  }, [stores, selectedStoreId, walkinName, walkinPhone]);

  // Compute pending balance per store with return credit reconciliation
  const storeBalances = useMemo(() => {
    const map: Record<string, { dues: number; credits: number }> = {};
    savedInvoices.forEach((inv) => {
      const sName = (inv.customerName || inv.client_name || "").toLowerCase().trim();
      if (!sName) return;
      if (!map[sName]) map[sName] = { dues: 0, credits: 0 };

      const s = String(inv.status || "").toLowerCase();
      if (s === "paid") return;
      const summary = summarizeB2BSlip(inv);
      const rawTotal = Number(inv.totalAmount ?? inv.total_amount ?? summary.netTotal ?? 0);
      const isRet = summary.isPureReturn || rawTotal < 0;

      const total = Math.abs(rawTotal);
      const paid = Math.abs(Number(inv.paidAmount ?? inv.paid_amount ?? 0));

      if (isRet) {
        map[sName].credits += Math.max(0, total - paid);
      } else {
        const due = Number(inv.balanceDue ?? inv.balance_due ?? Math.max(0, total - paid));
        if (s === "unpaid" || s === "pending" || due > 0) {
          map[sName].dues += Math.max(0, due);
        }
      }
    });

    const finalMap: Record<string, number> = {};
    Object.entries(map).forEach(([sName, { dues, credits }]) => {
      finalMap[sName] = Math.max(0, dues - credits);
    });
    return finalMap;
  }, [savedInvoices]);

  const showWalkinOption = useMemo(() => {
    const q = storeSearch.toLowerCase().trim();
    if (!q) return true;
    return ["walk-in", "walkin", "random", "supply", "cash", "guest", "one-time", "adhoc"].some(
      (k) => k.includes(q) || q.includes(k)
    );
  }, [storeSearch]);

  const filteredStores = useMemo(() => {
    let list = stores;
    if (storeSearch.trim()) {
      const q = storeSearch.toLowerCase();
      list = list.filter(
        (s) => s.name.toLowerCase().includes(q) || (s.phone && s.phone.includes(q))
      );
    }
    return [...list].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [stores, storeSearch]);

  const selectedProductCount = useMemo(
    () => products.filter((p) => (deliveryQuantities[p.id] || 0) > 0 || (returnQuantities[p.id] || 0) > 0).length,
    [products, deliveryQuantities, returnQuantities]
  );

  const returnProductCount = useMemo(
    () => products.filter((p) => (returnQuantities[p.id] || 0) > 0 || Boolean(expandedReturnIds[p.id])).length,
    [products, returnQuantities, expandedReturnIds]
  );

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (productFilter === "selected") {
        return (deliveryQuantities[p.id] || 0) > 0 || (returnQuantities[p.id] || 0) > 0;
      }
      if (productFilter === "returns") {
        return (returnQuantities[p.id] || 0) > 0 || Boolean(expandedReturnIds[p.id]);
      }
      return true;
    });
  }, [products, productSearch, productFilter, deliveryQuantities, returnQuantities, expandedReturnIds]);

  const selectedStorePendingDue = useMemo(() => {
    if (!selectedStore || isWalkinSelected) return 0;
    return storeBalances[selectedStore.name.toLowerCase().trim()] || 0;
  }, [selectedStore, isWalkinSelected, storeBalances]);

  // Most recent delivery slip for the selected partner store (powers 1-click Repeat Last Slip)
  const lastStoreSlipMatch = useMemo(() => {
    if (!selectedStore || isWalkinSelected) return null;
    const targetId = selectedStore.id;
    const targetName = selectedStore.name.toLowerCase().trim();
    for (const inv of savedInvoices) {
      const invClientId = inv.clientId || inv.client_id;
      const invName = String(inv.customerName || inv.client_name || "").toLowerCase().trim();
      if (invClientId !== targetId && invName !== targetName) continue;
      const summary = summarizeB2BSlip(inv);
      if (summary.deliveredItems.length > 0) {
        return { slip: inv, summary };
      }
    }
    return null;
  }, [selectedStore, isWalkinSelected, savedInvoices]);

  const lastStoreSlipSummary = useMemo(() => {
    if (!lastStoreSlipMatch) return null;
    return {
      deliveredCount: lastStoreSlipMatch.summary.deliveredItems.length,
      deliveredQty: lastStoreSlipMatch.summary.deliveredQty,
      grossTotal: lastStoreSlipMatch.summary.grossDelivered,
      date: lastStoreSlipMatch.slip.date || "",
    };
  }, [lastStoreSlipMatch]);

  const handleRepeatLastSlip = () => {
    if (!lastStoreSlipMatch || !selectedStore) return;
    const nextDelivery: Record<string, number> = {};
    let matchedItems = 0;

    for (const it of lastStoreSlipMatch.summary.deliveredItems) {
      const rawIt = it as any;
      const byId = rawIt.productId ? products.find((p) => p.id === rawIt.productId) : undefined;
      const byName =
        byId ||
        products.find((p) => p.name.toLowerCase().trim() === String(it.name || "").toLowerCase().trim());
      if (byName && it.qty > 0) {
        nextDelivery[byName.id] = (nextDelivery[byName.id] || 0) + it.qty;
        matchedItems += 1;
      }
    }

    if (matchedItems === 0) {
      toast({
        title: "No Matching Products Found",
        description: "Items from the previous dispatch are no longer in your active catalog.",
        variant: "error",
      });
      return;
    }

    setDeliveryQuantities(nextDelivery);
    setReturnQuantities({});
    setExpandedReturnIds({});
    setProductFilter("all");
    toast({
      title: "Loaded Last Order",
      description: `Pre-filled ${lastStoreSlipMatch.summary.deliveredQty} pcs for ${formatCafeName(selectedStore.name)}.`,
      variant: "success",
    });
  };

  const handleOpenStorePicker = () => {
    setIsStorePickerOpen(true);
    setStoreSearch("");
    const step1El = document.getElementById("dispatch-step-1");
    if (step1El) {
      step1El.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  // Stepper handlers (order-independent: users can tap items before or after picking a store)
  const handleDeliveryQtyChange = (productId: string, delta: number) => {
    setDeliveryQuantities((prev) => {
      const current = prev[productId] || 0;
      const next = Math.max(0, current + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const handleSetExactDeliveryQty = (productId: string, val: string) => {
    const num = Math.max(0, parseInt(val) || 0);
    setDeliveryQuantities((prev) => {
      if (num === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: num };
    });
  };

  const handleClearDeliveryItem = (productId: string) => {
    setDeliveryQuantities((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  const handleReturnQtyChange = (productId: string, delta: number) => {
    setExpandedReturnIds((prev) => ({ ...prev, [productId]: true }));
    setReturnQuantities((prev) => {
      const current = prev[productId] || 0;
      const next = Math.max(0, current + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const handleSetExactReturnQty = (productId: string, val: string) => {
    const num = Math.max(0, parseInt(val) || 0);
    setExpandedReturnIds((prev) => ({ ...prev, [productId]: true }));
    setReturnQuantities((prev) => {
      if (num === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: num };
    });
  };

  const handleClearReturnItem = (productId: string) => {
    setReturnQuantities((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
    setExpandedReturnIds((prev) => ({ ...prev, [productId]: false }));
  };

  const handleToggleReturnRow = (productId: string) => {
    const isCurrentlyOpen = Boolean(expandedReturnIds[productId] || (returnQuantities[productId] || 0) > 0);
    if (isCurrentlyOpen) {
      handleClearReturnItem(productId);
    } else {
      setExpandedReturnIds((prev) => ({ ...prev, [productId]: true }));
    }
  };

  const productMetricsMap = useMemo(() => {
    const map = new Map<string, ProductInventoryMetrics>();
    if (!isInventoryOn) return map;
    const materials = b2bInv?.materials || [];
    const recipes = b2bInv?.recipes || [];
    for (const p of products) {
      map.set(
        p.id,
        resolveProductInventoryMetrics({
          inventoryEnabled: true,
          product: p,
          materials,
          recipes,
        })
      );
    }
    return map;
  }, [isInventoryOn, b2bInv?.materials, b2bInv?.recipes, products]);

  // Calculations (Delivered + Returned unified on same bill)
  const { deliveredLineItems, returnedLineItems } = useMemo(() => {
    const delivered: Array<{ product: BakerProduct; qty: number; total: number; profit: number; isReturn: false }> = [];
    const returned: Array<{ product: BakerProduct; qty: number; total: number; profit: number; isReturn: true }> = [];

    for (const p of products) {
      const dQty = deliveryQuantities[p.id] || 0;
      const rQty = returnQuantities[p.id] || 0;
      if (dQty <= 0 && rQty <= 0) continue;

      const rawPrice = Number(p.selling_price !== undefined && p.selling_price !== null ? p.selling_price : (p.rate ?? p.price ?? 0));
      const validPrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
      const invMetrics = productMetricsMap.get(p.id);
      const hasLiveInvCost = Boolean(invMetrics && invMetrics.source !== "manual");
      const rawCost = hasLiveInvCost
        ? invMetrics!.effectiveCost
        : Number(p.making_cost !== undefined && p.making_cost !== null ? p.making_cost : (validPrice > 0 ? Math.round(validPrice * 0.42) : 0));
      const validCost = Number.isFinite(rawCost) ? Math.max(0, rawCost) : 0;
      const rawProfit = hasLiveInvCost
        ? validPrice - validCost
        : Number(p.unit_profit !== undefined && p.unit_profit !== null ? p.unit_profit : (validPrice - validCost));
      const validProfit = Number.isFinite(rawProfit) ? rawProfit : validPrice - validCost;

      const normalizedProd: BakerProduct = {
        ...p,
        selling_price: validPrice,
        rate: validPrice,
        making_cost: validCost,
        unit_profit: validProfit,
        name: capitalizeWords(p.name),
      };

      if (dQty > 0) {
        const total = Math.round(dQty * validPrice * 100) / 100;
        const profit = Math.round(dQty * validProfit * 100) / 100;
        delivered.push({
          product: normalizedProd,
          qty: dQty,
          total: Number.isFinite(total) ? total : 0,
          profit: Number.isFinite(profit) ? profit : 0,
          isReturn: false,
        });
      }

      if (rQty > 0) {
        const total = Math.round(rQty * validPrice * 100) / 100;
        returned.push({
          product: normalizedProd,
          qty: rQty,
          total: Number.isFinite(total) ? total : 0,
          profit: -total,
          isReturn: true,
        });
      }
    }

    return { deliveredLineItems: delivered, returnedLineItems: returned };
  }, [products, deliveryQuantities, returnQuantities, productMetricsMap]);

  const hasDeliveredItems = deliveredLineItems.length > 0;
  const hasReturnedItems = returnedLineItems.length > 0;
  const hasAnyItems = hasDeliveredItems || hasReturnedItems;
  const isMixedDraft = hasDeliveredItems && hasReturnedItems;
  const isPureReturnDraft = !hasDeliveredItems && hasReturnedItems;

  const grossDeliveredTotal = Math.round(deliveredLineItems.reduce((acc, it) => acc + it.total, 0) * 100) / 100;
  const returnDeductionTotal = Math.round(returnedLineItems.reduce((acc, it) => acc + it.total, 0) * 100) / 100;
  const netBillTotal = Math.round((grossDeliveredTotal - returnDeductionTotal) * 100) / 100;
  const isZeroReplacementDraft = isMixedDraft && netBillTotal === 0;
  const isNetCreditDraft = netBillTotal < 0;

  const totalUnitsDelivered = deliveredLineItems.reduce((acc, it) => acc + it.qty, 0);
  const totalUnitsReturned = returnedLineItems.reduce((acc, it) => acc + it.qty, 0);

  const deliveredProfitTotal = deliveredLineItems.reduce((acc, it) => acc + it.profit, 0);
  const estimatedProfit = Math.round((deliveredProfitTotal - returnDeductionTotal) * 100) / 100;
  const overallMargin = netBillTotal > 0 ? ((estimatedProfit / netBillTotal) * 100).toFixed(1) : "0";

  // Phone input handler enforcing max 10 digits for India (+91)
  const handleStorePhoneChange = (val: string) => {
    setNewStorePhone(sanitizeIndiaPhone(val));
  };

  // Quick Store Add
  const handleSaveNewStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStoreName.trim()) return;

    if (newStorePhone.trim() && newStorePhone.length !== 10) {
      toast({
        title: "Invalid Phone Number",
        description: "Indian phone number must be exactly 10 digits.",
        variant: "error",
      });
      return;
    }

    const normalizedNewName = newStoreName.trim().replace(/\s+/g, " ").toLowerCase();
    const existingDup = stores.find(
      (s) => (s.name || "").trim().replace(/\s+/g, " ").toLowerCase() === normalizedNewName
    );
    if (existingDup) {
      setSelectedStoreId(existingDup.id);
      setIsAddStoreOpen(false);
      setNewStoreName("");
      setNewStorePhone("");
      setNewStoreAddress("");
      toast({
        title: "Store Already Exists",
        description: `Selected existing store "${formatCafeName(existingDup.name)}". Edit it from Client Ledgers if you need to update its phone.`,
      });
      return;
    }

    const formattedPhone = newStorePhone.trim() ? `+91 ${newStorePhone.trim()}` : "";

    const newSt: BakerStore = {
      id: `store-${Date.now()}`,
      name: capitalizeWords(newStoreName),
      phone: formattedPhone,
      address: newStoreAddress.trim(),
    };

    const updated = [newSt, ...stores.filter((s) => s.id !== newSt.id)];
    setStores(updated);
    setSelectedStoreId(newSt.id);
    setIsAddStoreOpen(false);
    setNewStoreName("");
    setNewStorePhone("");
    setNewStoreAddress("");
    toast({ title: "Café Added! 🏬", description: `${newSt.name} added to your store list.` });

    const persisted = await saveB2BClient(bizId, {
      id: newSt.id,
      name: newSt.name,
      phone: newSt.phone,
      address: newSt.address,
    });
    if (persisted?.id && persisted.id !== newSt.id) {
      setStores((prev) => prev.map((s) => (s.id === newSt.id ? { ...s, id: persisted.id } : s)));
      setSelectedStoreId((curr) => (curr === newSt.id ? persisted.id : curr));
    }
  };

  // Create & Save Unified Delivery / Return Slip
  const createDeliverySlip = async (options?: { openModal?: boolean }): Promise<any | null> => {
    const openModal = options?.openModal !== false;
    if (!selectedStore) {
      toast({
        title: "Select a Store First",
        description: "Pick a partner café or tap Walk-in before submitting the dispatch.",
        variant: "error",
      });
      handleOpenStorePicker();
      return null;
    }

    if (isWalkinSelected && walkinPhone.trim() && walkinPhone.trim().length !== 10) {
      toast({
        title: "Invalid Phone Number",
        description: "Enter a 10-digit Indian phone number or leave it blank for walk-in.",
        variant: "error",
      });
      return null;
    }

    if (!hasAnyItems) {
      toast({
        title: "No Items Selected",
        description: "Please add at least one delivered or returned item in Step 2.",
        variant: "error",
      });
      return null;
    }

    const slipDateObj = (() => {
      try {
        const parsed = parseISO(slipDateIso);
        return isNaN(parsed.getTime()) ? new Date() : parsed;
      } catch {
        return new Date();
      }
    })();
    const dateStr = format(slipDateObj, "MMM dd, yyyy");
    const isoDateStr = format(slipDateObj, "yyyy-MM-dd");

    const slipTotal = netBillTotal;
    const slipSubtotal = netBillTotal;
    const slipIsReturn = isPureReturnDraft || slipTotal < 0;

    if (slipTotal > 0 && settlementMode === "partial") {
      const rawPartial = Number(partialPaidInput);
      if (!Number.isFinite(rawPartial) || rawPartial <= 0) {
        toast({
          title: "Enter Partial Amount",
          description: "Enter the rupee amount paid now, or switch to Credit Due / Paid Now.",
          variant: "error",
        });
        return null;
      }
    }

    setIsSaving(true);
    const invNumber = isPureReturnDraft
      ? `RET-${Date.now().toString().slice(-6)}`
      : `DSP-${Date.now().toString().slice(-6)}`;

    let slipPaidAmount = 0;
    let slipBalanceDue = 0;
    let slipStatus: "paid" | "unpaid" = "unpaid";
    let slipPaymentMode = "UPI";

    if (slipTotal > 0) {
      if (settlementMode === "paid") {
        slipPaidAmount = slipTotal;
        slipBalanceDue = 0;
        slipStatus = "paid";
        slipPaymentMode = paymentMethod;
      } else if (settlementMode === "partial") {
        const rawPartial = Math.round(Math.max(0, Number(partialPaidInput) || 0) * 100) / 100;
        slipPaidAmount = Math.min(rawPartial, slipTotal);
        slipBalanceDue = Math.round(Math.max(0, slipTotal - slipPaidAmount) * 100) / 100;
        slipStatus = slipBalanceDue <= 0 ? "paid" : "unpaid";
        slipPaymentMode = slipBalanceDue <= 0 ? paymentMethod : `${paymentMethod} (Partial)`;
      } else {
        slipPaidAmount = 0;
        slipBalanceDue = slipTotal;
        slipStatus = "unpaid";
        slipPaymentMode = "Credit (Ledger)";
      }
    } else if (slipTotal === 0) {
      slipPaidAmount = 0;
      slipBalanceDue = 0;
      slipStatus = "paid";
      slipPaymentMode = "1-for-1 Replacement";
    } else {
      const absCredit = Math.abs(slipTotal);
      const isRefundedWalkin = isWalkinSelected && settlementMode === "paid";
      slipPaidAmount = isRefundedWalkin ? absCredit : 0;
      slipBalanceDue = isRefundedWalkin ? 0 : -absCredit;
      slipStatus = isRefundedWalkin ? "paid" : "unpaid";
      slipPaymentMode = isRefundedWalkin ? `${paymentMethod} Refund` : "Account Credit";
    }

    const slipTitle = isMixedDraft
      ? isZeroReplacementDraft
        ? "DISPATCH & REPLACEMENT NOTE"
        : isNetCreditDraft
          ? "DISPATCH & RETURN CREDIT"
          : "DISPATCH & RETURN NOTE"
      : isPureReturnDraft
        ? "RETURN CREDIT NOTE"
        : "DISPATCH NOTE";

    const combinedItems = [
      ...deliveredLineItems.map((it, idx) => {
        const itemRate = Number(it.product.selling_price ?? it.product.rate ?? 0);
        const validItemRate = Number.isFinite(itemRate) ? itemRate : 0;
        const validItemTotal = Number.isFinite(it.total) ? it.total : 0;
        return {
          id: `del-${idx}`,
          productId: it.product.id,
          name: capitalizeWords(it.product.name),
          qty: it.qty,
          unit: it.product.unit || "Unit",
          rate: validItemRate,
          amount: validItemTotal,
          isReturn: false,
        };
      }),
      ...returnedLineItems.map((it, idx) => {
        const itemRate = Number(it.product.selling_price ?? it.product.rate ?? 0);
        const validItemRate = Number.isFinite(itemRate) ? itemRate : 0;
        const validItemTotal = Number.isFinite(it.total) ? it.total : 0;
        return {
          id: `ret-${idx}`,
          productId: it.product.id,
          name: capitalizeWords(it.product.name),
          qty: it.qty,
          unit: it.product.unit || "Unit",
          rate: validItemRate,
          amount: -validItemTotal,
          isReturn: true,
        };
      }),
    ];

    // Snapshot prior unsettled due for carry-forward statement display ONLY
    // (totalAmount / balanceDue stay strictly equal to today's slip so the Client Ledger never double-counts)
    const carryForwardDue =
      !isWalkinSelected && includePreviousDue && selectedStorePendingDue > 0
        ? Math.round(selectedStorePendingDue * 100) / 100
        : 0;

    const newInvoice = {
      id: `inv-${Date.now()}`,
      invoiceNumber: invNumber,
      title: slipTitle,
      isReturn: slipIsReturn,
      isMixed: isMixedDraft,
      hasReturns: hasReturnedItems,
      hasDeliveries: hasDeliveredItems,
      grossDelivered: grossDeliveredTotal,
      returnDeduction: returnDeductionTotal,
      date: dateStr,
      dateIso: isoDateStr,
      dueDate: dateStr,
      clientId: isWalkinSelected ? "walkin" : selectedStore.id,
      customerName: selectedStore.name,
      customerPhone: selectedStore.phone || "",
      customerAddress: selectedStore.address || "",
      items: combinedItems,
      subtotal: Number.isFinite(slipSubtotal) ? slipSubtotal : 0,
      totalAmount: Number.isFinite(slipTotal) ? slipTotal : 0,
      balanceDue: Number.isFinite(slipBalanceDue) ? slipBalanceDue : 0,
      paidAmount: Number.isFinite(slipPaidAmount) ? slipPaidAmount : 0,
      previousDue: carryForwardDue,
      status: slipStatus,
      paymentMode: slipPaymentMode,
      createdAt: new Date().toISOString(),
    };

    // Update in-memory & LocalStorage
    const updatedList = [newInvoice, ...savedInvoices];
    setSavedInvoices(updatedList);
    try {
      localStorage.setItem(`bftone_b2b_dispatches_${bizId}`, JSON.stringify(updatedList));
      localStorage.setItem(`bftone_invoices_${bizId}`, JSON.stringify(updatedList));
    } catch { }

    // Optimistic instant persistence: UI, localStorage, and IndexedDB update immediately (< 20ms),
    // while Supabase cloud sync + payment receipt run cleanly in the background.
    const pendingPayRec =
      slipPaidAmount > 0 && !isWalkinSelected && slipTotal > 0
        ? {
            id: `pay-${Date.now()}`,
            storeName: selectedStore.name,
            clientId: selectedStore.id,
            slipId: newInvoice.id,
            alreadyAppliedOnSlip: true,
            amount: slipPaidAmount,
            paymentMode: paymentMethod === "UPI" ? "UPI (GPay / PhonePe)" : "Cash",
            date: dateStr,
            dateIso: isoDateStr,
            invoiceNumber: invNumber,
            notes:
              slipBalanceDue > 0
                ? `Partial payment on dispatch ${invNumber} (Balance ₹${slipBalanceDue.toLocaleString("en-IN")})`
                : `Paid on delivery for dispatch ${invNumber}`,
          }
        : null;

    if (pendingPayRec) {
      try {
        const prevRaw = localStorage.getItem(`bftone_baker_payments_${bizId}`);
        const prevList = prevRaw ? JSON.parse(prevRaw) : [];
        const nextPays = [pendingPayRec, ...(Array.isArray(prevList) ? prevList : [])];
        localStorage.setItem(`bftone_baker_payments_${bizId}`, JSON.stringify(nextPays));
      } catch { }
    }

    createDispatchMutation.mutate(newInvoice, {
      onSuccess: () => {
        if (pendingPayRec) {
          recordPaymentMutation.mutate({ payment: pendingPayRec, updatedInvoices: updatedList });
        }
      },
      onError: (e: any) => {
        console.warn("Cloud dispatch persistence note:", e);
        toast({
          title: "Saved Locally (Cloud Sync Pending)",
          description: e?.message || "Could not reach server; dispatch is stored locally.",
          variant: "error",
        });
      },
    });

    // Save to IDB
    putItem<LocalInvoice>(STORES.invoices, {
      id: newInvoice.id,
      business_id: bizId,
      invoice_number: newInvoice.invoiceNumber,
      title: newInvoice.title,
      invoice_date: isoDateStr,
      due_date: isoDateStr,
      customer_name: newInvoice.customerName,
      customer_phone: newInvoice.customerPhone,
      items: newInvoice.items,
      subtotal_cents: Math.round(newInvoice.subtotal * 100),
      tax_rate: 0,
      tax_cents: 0,
      tds_cents: 0,
      discount_cents: 0,
      additional_cents: 0,
      total_cents: Math.round(newInvoice.totalAmount * 100),
      status: slipStatus,
      payment_mode: slipPaymentMode,
      created_at: newInvoice.createdAt,
    }).catch(() => { });

    // Save to Supabase if connected
    if (business?.id) {
      supabaseClient.from("invoices").insert({
        business_id: business.id,
        invoice_number: newInvoice.invoiceNumber,
        title: newInvoice.title,
        customer_name: newInvoice.customerName,
        customer_phone: newInvoice.customerPhone,
        items: newInvoice.items,
        subtotal_cents: Math.round(newInvoice.subtotal * 100),
        total_cents: Math.round(newInvoice.totalAmount * 100),
        status: slipStatus,
        payment_mode: slipPaymentMode,
      }).then(() => { });
    }

    setIsSaving(false);
    if (openModal) {
      setCreatedSlipModal(newInvoice);
      setLastExpressSlip(null);
    } else {
      setLastExpressSlip(newInvoice);
    }
    return newInvoice;
  };

  const resetSlipDraft = () => {
    setDeliveryQuantities({});
    setReturnQuantities({});
    setExpandedReturnIds({});
    setProductFilter("all");
    setPartialPaidInput("");
    setSettlementMode(isWalkinSelected ? "paid" : "credit");
    if (isWalkinSelected) {
      setWalkinName("");
      setWalkinPhone("");
    }
    try {
      sessionStorage.removeItem(`bftone_b2b_dispatch_draft_${bizId}`);
    } catch { }
  };

  // WhatsApp Action (popup-blocker safe + per-store preview/missing-phone fallback)
  const handleSendWhatsApp = async (customSlip?: any, options?: { openModal?: boolean }) => {
    const waConfig = resolveStoreWhatsAppConfig(business);
    const candidatePhone = customSlip
      ? (customSlip.customerPhone || selectedStore?.phone || "")
      : (selectedStore?.phone || "");
    const hasCandidatePhone = Boolean(String(candidatePhone).replace(/[^0-9]/g, ""));
    const shouldInstantOpen = waConfig.launch_mode === "instant" && hasCandidatePhone;

    // Only pre-open a blank tab when an async slip save happens first (without `noopener`,
    // otherwise browsers return `null` and leave the blank tab orphaned).
    let preOpenedWindow: Window | null = null;
    if (shouldInstantOpen && !customSlip && typeof window !== "undefined") {
      preOpenedWindow = window.open("about:blank", WHATSAPP_WINDOW_NAME);
    }

    const slip = customSlip || (await createDeliverySlip({ openModal: options?.openModal ?? true }));
    if (!slip) {
      if (preOpenedWindow && !preOpenedWindow.closed) {
        try { preOpenedWindow.close(); } catch {}
      }
      return;
    }

    const summary = summarizeB2BSlip(slip);
    const items = summary.allItems.map((it) => ({
      name: capitalizeWords(it.name),
      qty: it.qty,
      rate: it.rate,
      amount: it.amount,
      isReturn: it.isReturn,
    }));

    const recipientPhone = slip.customerPhone || selectedStore?.phone || "";
    const { message } = generateWhatsAppSlipMessage({
      slip: {
        invoiceNumber: slip.invoiceNumber,
        date: formatSlipDateWithTime(slip) || slip.date,
        customerName: slip.customerName,
        customerPhone: recipientPhone,
        totalAmount: slip.totalAmount,
        paidAmount: slip.paidAmount,
        balanceDue: slip.balanceDue,
        previousDue: Number(slip.previousDue ?? 0),
        status: slip.status,
        isReturn: summary.isPureReturn,
        title: slip.title,
        items,
      },
      business,
      isReturn: summary.isPureReturn,
    });

    const hasPhone = Boolean(String(recipientPhone).replace(/[^0-9]/g, ""));
    if (!hasPhone || waConfig.launch_mode === "preview") {
      if (preOpenedWindow && !preOpenedWindow.closed) {
        try { preOpenedWindow.close(); } catch {}
      }
      setWaModalState({
        open: true,
        title: summary.isMixed
          ? "Preview Dispatch & Return Note"
          : summary.isPureReturn
            ? "Preview Return Credit Note"
            : "Preview Dispatch Note",
        recipientName: formatCafeName(slip.customerName),
        phone: recipientPhone,
        message,
        reasonHint: !hasPhone
          ? "No WhatsApp number is saved for this partner store. Enter a number below before opening WhatsApp."
          : undefined,
      });
      if (!customSlip) resetSlipDraft();
      return;
    }

    const result = await openWhatsAppDeepLink({
      phone: recipientPhone,
      message,
      defaultCountryCode: waConfig.default_country_code,
      preOpenedWindow,
    });

    if (!result.opened) {
      setWaModalState({
        open: true,
        title: "Open WhatsApp Dispatch",
        recipientName: formatCafeName(slip.customerName),
        phone: recipientPhone,
        message,
        reasonHint: "Your browser blocked the WhatsApp popup. Tap 'Open WhatsApp' below (message is already copied).",
      });
      if (!customSlip) resetSlipDraft();
      return;
    }

    toast({
      title: summary.isMixed
        ? "Dispatch & Return Note Shared on WhatsApp! 📱"
        : summary.isPureReturn
          ? "Return Credit Note Shared on WhatsApp! 📱"
          : "WhatsApp Dispatch Note Generated! 📱",
      description: `Opened chat for ${formatCafeName(slip.customerName)}`,
    });
    if (!customSlip) resetSlipDraft();
  };

  // Download PDF Action
  const handleDownloadPdf = async (customSlip?: any, options?: { openModal?: boolean }) => {
    const slip = customSlip || (await createDeliverySlip({ openModal: options?.openModal ?? true }));
    if (!slip) return;

    const summary = summarizeB2BSlip(slip);
    const isPureRet = summary.isPureReturn;
    const isMixed = summary.isMixed;

    const paidAmt = Math.max(0, Number(slip.paidAmount ?? slip.paid_amount ?? 0));
    const balDue = Math.max(0, Number(slip.balanceDue ?? slip.balance_due ?? 0));
    const isPartiallyPaid = !isPureRet && summary.netTotal > 0 && paidAmt > 0 && balDue > 0;
    const pdfAdjustments: Array<{ label: string; amount: number; type: "deduction" | "addition" }> = [];
    if (isMixed && summary.returnDeduction > 0) {
      pdfAdjustments.push({ label: "Less: Returned / Expired", amount: summary.returnDeduction, type: "deduction" });
    }
    if (isPartiallyPaid) {
      pdfAdjustments.push({ label: "Less: Paid on Delivery", amount: paidAmt, type: "deduction" });
    }

    const paymentContact = resolveBusinessPaymentContact(business);
    const slipPreviousDue = Math.max(0, Number(slip.previousDue ?? slip.previous_due ?? 0));

    const pdfData: BillPdfData = {
      orderId: formatDispatchNumber(slip.invoiceNumber),
      invoiceTitle: isMixed
        ? summary.isZeroReplacement
          ? "DISPATCH & REPLACEMENT NOTE"
          : "DISPATCH & RETURN NOTE"
        : isPureRet
          ? "RETURN CREDIT NOTE"
          : (slip.title || "DISPATCH NOTE"),
      businessName: business?.name || "",
      businessPhone: paymentContact.businessPhone || undefined,
      businessAddress: paymentContact.businessAddress || undefined,
      businessGstin: business?.gstin || undefined,
      upiDetails:
        paymentContact.upiId || paymentContact.gpayNumber || paymentContact.upiQrUrl
          ? {
              upiId: paymentContact.upiId || undefined,
              gpayNumber: paymentContact.gpayNumber || undefined,
              payeeName: business?.name || undefined,
              qrUrl: paymentContact.upiQrUrl || undefined,
            }
          : undefined,
      previousDue: slipPreviousDue > 0 ? slipPreviousDue : undefined,
      logoUrl: business?.logo_url || undefined,
      signatureUrl: business?.signature_url || undefined,
      customerName: slip.customerName,
      customerPhone: slip.customerPhone,
      customerAddress: slip.customerAddress,
      date: formatSlipDateWithTime(slip) || slip.date,
      items: summary.allItems.map((it) => ({
        name: capitalizeWords(it.name),
        qty: it.qty,
        unit: it.unit,
        rate: it.rate,
        amount: isMixed ? it.amount : Math.abs(it.amount),
        isReturn: it.isReturn,
      })),
      subtotal: isMixed ? summary.grossDelivered : Math.abs(slip.subtotal ?? slip.totalAmount ?? summary.netTotal),
      customAdjustments: pdfAdjustments.length > 0 ? pdfAdjustments : undefined,
      totalAmount: isPartiallyPaid
        ? balDue
        : isMixed
          ? summary.netTotal
          : (isPureRet ? -Math.abs(slip.totalAmount || summary.returnDeduction) : Math.abs(slip.totalAmount || summary.grossDelivered)),
      paymentMode: isPureRet
        ? "Adjusted / Deducted from Balance"
        : summary.isZeroReplacement
          ? "Settled (1-for-1 Replacement)"
          : summary.netTotal < 0
            ? "Net Credit Adjusted to Ledger"
            : isPartiallyPaid
              ? `Partial Paid ₹${paidAmt.toLocaleString("en-IN")} (${slip.paymentMode || "UPI"}) • Balance Due ₹${balDue.toLocaleString("en-IN")}`
              : slip.status === "paid"
                ? `Settled (Paid · ${slip.paymentMode || "UPI"})`
                : "Pending Settlement (Credit Ledger)",
    };

    generateBillPdf(pdfData);
    toast({
      title: isMixed
        ? "Combined Dispatch PDF Downloaded! 📥"
        : isPureRet
          ? "Return Credit Note PDF Downloaded! 📥"
          : "Dispatch PDF Downloaded! 📥",
      description: `Saved dispatch ${formatDispatchNumber(slip.invoiceNumber)}`,
    });
    if (!customSlip) resetSlipDraft();
  };

  // Print Slip using selected paper size (58mm / 80mm / A5 / A4, remembered per device)
  const handlePrintSlip = (slip: any, sizeOverride?: PrintPaperSize) => {
    if (!slip) return;
    const size = sizeOverride || printPaperSize;
    const paymentContact = resolveBusinessPaymentContact(business);
    const slipPreviousDue = Math.max(0, Number(slip.previousDue ?? slip.previous_due ?? 0));

    printB2BSlip({
      slip,
      paperSize: size,
      businessName: business?.name || "",
      businessPhone: paymentContact.businessPhone || undefined,
      businessAddress: paymentContact.businessAddress || undefined,
      businessGstin: business?.gstin || undefined,
      upiId: paymentContact.upiId || undefined,
      gpayNumber: paymentContact.gpayNumber || undefined,
      previousDue: slipPreviousDue > 0 ? slipPreviousDue : undefined,
      logoUrl: business?.logo_url || undefined,
      signatureUrl: business?.signature_url || undefined,
    });
  };

  // Submit & Record Unified Slip (Opens Decision Modal)
  const handleRecordAndDispatch = async () => {
    setSavingIntent("record");
    try {
      const slip = await createDeliverySlip({ openModal: true });
      if (!slip) return;
      resetSlipDraft();
    } finally {
      setSavingIntent(null);
    }
  };

  // Express 1-Click Save & WhatsApp (no redundant modal)
  const handleExpressWhatsApp = async () => {
    setSavingIntent("whatsapp");
    try {
      await handleSendWhatsApp(undefined, { openModal: false });
    } finally {
      setSavingIntent(null);
    }
  };

  // Express 1-Click Save & PDF (no redundant modal)
  const handleExpressPdf = async () => {
    setSavingIntent("pdf");
    try {
      await handleDownloadPdf(undefined, { openModal: false });
    } finally {
      setSavingIntent(null);
    }
  };

  // Desktop keyboard shortcuts: '/' focuses product search, Ctrl/Cmd+Enter dispatches
  const recordAndDispatchRef = useRef(handleRecordAndDispatch);
  recordAndDispatchRef.current = handleRecordAndDispatch;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== "entry") return;
      if (createdSlipModal || viewingSlipDetails || isAddStoreOpen) return;

      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.key === "/" && !inInput) {
        e.preventDefault();
        productSearchInputRef.current?.focus();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.key === "Enter" &&
        selectedStore &&
        hasAnyItems &&
        !isSaving
      ) {
        e.preventDefault();
        void recordAndDispatchRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTab, createdSlipModal, viewingSlipDetails, isAddStoreOpen, selectedStore, hasAnyItems, isSaving]);

  // Filtered History — always sorted newest-first by exact creation timestamp (then slip date)
  const filteredHistory = useMemo(() => {
    const getSortMs = (inv: any): number => {
      const ts = inv?.createdAt || inv?.created_at || inv?.updated_at;
      if (ts && typeof ts === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(ts.trim())) {
        const ms = new Date(ts).getTime();
        if (Number.isFinite(ms)) return ms;
      }
      if (inv?.date) {
        const ms = new Date(inv.date).getTime();
        if (Number.isFinite(ms)) return ms;
      }
      return 0;
    };

    const q = historySearch.trim().toLowerCase();
    const list = q
      ? savedInvoices.filter(
          (inv) =>
            (inv.invoiceNumber && inv.invoiceNumber.toLowerCase().includes(q)) ||
            (inv.invoiceNumber && formatDispatchNumber(inv.invoiceNumber).toLowerCase().includes(q)) ||
            (inv.customerName && inv.customerName.toLowerCase().includes(q))
        )
      : savedInvoices;

    return [...list].sort((a, b) => getSortMs(b) - getSortMs(a));
  }, [savedInvoices, historySearch]);

  return (
    <div
      className={cn(
        "w-full max-w-7xl 2xl:max-w-[1520px] group-data-[sidebar-collapsed=true]:max-w-none mx-auto space-y-3.5",
        activeTab === "entry" && "lg:h-[calc(100dvh-2.5rem)] lg:flex lg:flex-col lg:space-y-3"
      )}
    >
      {/* Slim Top Header - sticky on mobile, fixed flex row on desktop entry view */}
      <div
        className={cn(
          "sticky top-14 md:top-0 z-20 w-full px-1 sm:px-2 md:px-0 bg-[#F8FAFC]/95 backdrop-blur-xs pt-1 md:pt-0 pb-1.5 md:pb-0 transition-all shrink-0",
          activeTab === "entry" && "lg:static"
        )}
      >
        <div className="w-full px-3.5 sm:px-4 py-2 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 bg-white rounded-2xl border border-[#E2E8F0] shadow-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-slate-100 border border-slate-200/80 text-slate-700">
              <Package size={16} aria-hidden="true" />
            </div>
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold text-[#0F172A] tracking-tight leading-tight">
                Quick Dispatch
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 whitespace-nowrap bg-slate-50 text-slate-600 border-slate-200 tabular-nums">
                {savedInvoices.length} Recorded
              </span>
            </div>
          </div>

          {/* Segmented Tab Switcher: Elevated White Pill on Neutral Track */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-1 p-1 bg-slate-100/90 rounded-xl border border-slate-200/80 w-full md:w-auto shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab("entry");
              }}
              className={cn(
                "px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap min-w-0 leading-tight",
                activeTab === "entry"
                  ? "bg-white text-[#0F172A] shadow-xs font-extrabold border border-slate-200/60"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Send size={12} className={cn("shrink-0", activeTab === "entry" ? "text-[#2563EB]" : "text-slate-400")} aria-hidden="true" />
              <span className="sm:hidden">New Dispatch</span>
              <span className="hidden sm:inline">New Dispatch</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap min-w-0 leading-tight",
                activeTab === "history"
                  ? "bg-white text-[#0F172A] shadow-xs font-extrabold border border-slate-200/60"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <History size={12} className={cn("shrink-0", activeTab === "history" ? "text-[#2563EB]" : "text-slate-400")} aria-hidden="true" />
              <span className="sm:hidden">Saved ({savedInvoices.length})</span>
              <span className="hidden sm:inline">Saved Dispatches ({savedInvoices.length})</span>
            </button>
          </div>
        </div>
      </div>

      <div
        className={cn(
          "w-full px-1 sm:px-2 md:px-0 space-y-4",
          activeTab === "entry"
            ? hasAnyItems
              ? "pb-24 lg:pb-0 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col"
              : "pb-6 lg:pb-0 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col"
            : "pb-6"
        )}
      >

        {/* ======================================================== */}
        {/* TAB 1: TWO-SURFACE POS DISPATCH WORKSPACE (lg+)          */}
        {/* ======================================================== */}
        {activeTab === "entry" ? (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_400px] lg:items-stretch lg:flex-1 lg:min-h-0 gap-4 sm:gap-5">
            {/* LEFT SURFACE: Viewport-Fitted Store Bar + Independently Scrollable Product List */}
            <div className="min-w-0 bg-white rounded-3xl border border-[#E2E8F0] shadow-xs flex flex-col lg:h-full lg:min-h-0">
              {/* ==================================================== */}
              {/* BAND 1: CLEAN STORE SELECTOR & UTILITY BAR           */}
              {/* ==================================================== */}
              <div
                id="dispatch-step-1"
                className={cn(
                  "rounded-t-3xl shrink-0 px-3.5 sm:px-4 py-3 border-b border-slate-100 scroll-mt-28 relative space-y-2.5",
                  isStorePickerOpen && "z-30"
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[210px]" ref={storePickerRef}>
                      <button
                        type="button"
                        id="store-picker-trigger"
                        aria-haspopup="listbox"
                        aria-expanded={isStorePickerOpen}
                        onClick={() => {
                          setIsStorePickerOpen((open) => !open);
                          if (!isStorePickerOpen) setStoreSearch("");
                        }}
                        className={cn(
                          "relative w-full pl-8 h-9.5 rounded-xl border text-xs font-bold bg-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 flex items-center justify-between gap-2 text-left transition-colors",
                          selectedStore
                            ? "pr-12 border-slate-300 text-[#0F172A] hover:border-slate-400"
                            : "pr-8 border-slate-200 text-slate-500 font-semibold hover:border-slate-300"
                        )}
                      >
                        {isWalkinSelected ? (
                          <UserRound size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-indigo-600 pointer-events-none shrink-0" />
                        ) : (
                          <Store size={14} className={cn("absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none shrink-0", selectedStore ? "text-slate-700" : "text-slate-400")} />
                        )}
                        <span className="truncate flex items-center gap-2 min-w-0">
                          <span className="truncate">
                            {selectedStore
                              ? isWalkinSelected
                                ? selectedStore.name
                                : formatCafeName(selectedStore.name)
                              : "Select delivery store / café or walk-in…"}
                          </span>
                          {selectedStore && !isWalkinSelected && (
                            selectedStorePendingDue > 0 ? (
                              <span className="hidden sm:inline-flex px-1.5 py-0.2 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 whitespace-nowrap shrink-0 tabular-nums">
                                ₹{selectedStorePendingDue.toLocaleString("en-IN")} due
                              </span>
                            ) : (
                              <span className="hidden sm:inline-flex px-1.5 py-0.2 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 whitespace-nowrap shrink-0">
                                ✓ Clear
                              </span>
                            )
                          )}
                        </span>
                        {selectedStore && (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectRecipientStore("");
                              setIsStorePickerOpen(false);
                            }}
                            title="Deselect store"
                            className="absolute right-7 top-1/2 -translate-y-1/2 p-0.5 hover:bg-slate-100 rounded-md text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0 z-10"
                          >
                            <X size={12} />
                          </span>
                        )}
                        <ChevronDown
                          size={14}
                          className={cn(
                            "absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none transition-transform shrink-0",
                            isStorePickerOpen && "rotate-180"
                          )}
                        />
                      </button>

                      {isStorePickerOpen && (
                        <div className="absolute left-0 right-0 w-full mt-1.5 z-50 rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                          <div className="relative p-2 border-b border-slate-100">
                            <Search size={13} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                            <input
                              type="text"
                              autoFocus
                              placeholder="Search store or walk-in…"
                              value={storeSearch}
                              onChange={(e) => setStoreSearch(e.target.value)}
                              className="w-full pl-7 pr-7 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            {storeSearch && (
                              <button
                                type="button"
                                onClick={() => setStoreSearch("")}
                                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                                title="Clear search"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>
                          <div role="listbox" className="max-h-[45vh] sm:max-h-64 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200">
                            {showWalkinOption && (
                              <button
                                type="button"
                                role="option"
                                aria-selected={isWalkinSelected}
                                onClick={() => {
                                  selectRecipientStore(WALKIN_STORE_ID);
                                  setIsStorePickerOpen(false);
                                }}
                                className={cn(
                                  "w-full px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors border-b border-slate-100 cursor-pointer",
                                  isWalkinSelected
                                    ? "bg-indigo-50/70"
                                    : "bg-slate-50/60 hover:bg-indigo-50/40"
                                )}
                              >
                                <span className="flex items-center gap-2.5 min-w-0">
                                  <span className={cn(
                                    "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
                                    isWalkinSelected
                                      ? "bg-indigo-600 text-white"
                                      : "bg-indigo-50 text-indigo-600 border border-indigo-200/80"
                                  )}>
                                    <UserRound size={13} />
                                  </span>
                                  <span className="min-w-0">
                                    <span className="block text-xs font-extrabold text-[#0F172A] truncate">
                                      Walk-in / Random Supply
                                    </span>
                                    <span className="block text-[10px] text-[#64748B] font-semibold truncate">
                                      Cash or one-time buyer (no store profile needed)
                                    </span>
                                  </span>
                                </span>
                                <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap">
                                  Quick Supply
                                </span>
                              </button>
                            )}

                            {showWalkinOption && filteredStores.length > 0 && (
                              <div className="px-3.5 py-1 bg-slate-50/70 border-b border-slate-100 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
                                Partner Stores
                              </div>
                            )}

                            {filteredStores.map((st) => {
                              const dueAmt = storeBalances[st.name.toLowerCase().trim()] || 0;
                              const isSelected = selectedStoreId === st.id;
                              return (
                                <button
                                  key={st.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    selectRecipientStore(st.id);
                                    setIsStorePickerOpen(false);
                                  }}
                                  className={cn(
                                    "w-full px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors border-b border-slate-50 last:border-0 cursor-pointer",
                                    isSelected ? "bg-blue-50/70" : "hover:bg-slate-50"
                                  )}
                                >
                                  <span className="min-w-0">
                                    <span className="block text-xs font-extrabold text-[#0F172A] truncate">
                                      {formatCafeName(st.name)}
                                    </span>
                                    <span className="block text-[10px] text-[#64748B] font-semibold truncate">
                                      {st.phone ? st.phone : "No phone"}
                                    </span>
                                  </span>
                                  {dueAmt > 0 ? (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap tabular-nums">
                                      ₹{dueAmt.toLocaleString("en-IN")} Due
                                    </span>
                                  ) : (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                      ✓ Clear
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                            {!showWalkinOption && filteredStores.length === 0 && (
                              <p className="px-3.5 py-6 text-center text-[11px] font-semibold text-slate-400">
                                No store matches &ldquo;{storeSearch}&rdquo;
                              </p>
                            )}
                          </div>
                          <div className="px-3.5 py-2 border-t border-slate-100 text-[10px] font-bold text-[#64748B] bg-slate-50/60">
                            {filteredStores.length} of {stores.length} partner stores{showWalkinOption ? " + Walk-in" : ""}
                          </div>
                        </div>
                      )}
                  </div>

                  {/* Restrained Neutral Utility Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        selectRecipientStore(isWalkinSelected ? "" : WALKIN_STORE_ID);
                        setIsStorePickerOpen(false);
                      }}
                      aria-pressed={isWalkinSelected}
                      className={cn(
                        "h-9.5 px-3 rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                        isWalkinSelected
                          ? "bg-indigo-50 text-indigo-700 border-indigo-300"
                          : "bg-slate-50/80 hover:bg-slate-100 text-slate-700 border-slate-200"
                      )}
                      title="Toggle Walk-in / Cash Supply"
                    >
                      <UserRound size={13} aria-hidden="true" />
                      <span>Walk-in</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsAddStoreOpen(true)}
                      className="h-9.5 px-3 rounded-xl text-xs font-bold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Plus size={13.5} className="shrink-0 text-slate-600" aria-hidden="true" />
                      <span className="hidden sm:inline">New Store</span>
                      <span className="sm:hidden">Add</span>
                    </button>
                  </div>
                </div>

                {/* Compact Inline Walk-in Buyer Inputs (only shown when Walk-in is selected) */}
                {isWalkinSelected && (
                  <div className="p-2.5 rounded-2xl bg-indigo-50/50 border border-indigo-200/80">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Walk-in buyer name / note (optional)"
                        value={walkinName}
                        onChange={(e) => setWalkinName(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <div className="flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500">
                        <span className="px-2.5 py-1.5 bg-slate-50 border-r border-slate-200 text-[11px] font-bold text-slate-600 shrink-0">
                          +91
                        </span>
                        <input
                          type="tel"
                          maxLength={10}
                          inputMode="numeric"
                          placeholder="WhatsApp phone (optional)"
                          value={walkinPhone}
                          onChange={(e) => setWalkinPhone(sanitizeIndiaPhone(e.target.value))}
                          className="w-full px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* ==================================================== */}
              {/* BAND 2: SEARCH & FILTER SUB-BAR                      */}
              {/* ==================================================== */}
              <div className="shrink-0 px-3.5 sm:px-4 py-2.5 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[150px]">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    ref={productSearchInputRef}
                    type="text"
                    placeholder="Search products…"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    className="w-full pl-8 pr-10 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
                  />
                  {productSearch ? (
                    <button
                      type="button"
                      onClick={() => setProductSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                      title="Clear search"
                    >
                      <X size={12} />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-400 pointer-events-none">
                      /
                    </kbd>
                  )}
                </div>

                {/* Quick Filter Pills + Contextual Actions */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 border border-slate-200/90">
                    <button
                      type="button"
                      onClick={() => setProductFilter("all")}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap",
                        productFilter === "all"
                          ? "bg-white text-[#0F172A] shadow-2xs font-extrabold"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      All ({products.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductFilter("selected")}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap",
                        productFilter === "selected"
                          ? "bg-white text-[#2563EB] shadow-2xs font-extrabold"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      In Slip ({selectedProductCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductFilter("returns")}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap",
                        productFilter === "returns"
                          ? "bg-white text-amber-700 shadow-2xs font-extrabold"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      Returns ({returnProductCount})
                    </button>
                  </div>

                  {hasAnyItems && selectedStore && !isWalkinSelected && lastStoreSlipSummary && (
                    <button
                      type="button"
                      onClick={handleRepeatLastSlip}
                      className="text-[11px] font-bold text-slate-500 hover:text-[#2563EB] px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors cursor-pointer inline-flex items-center gap-1"
                      title="Replace draft with this store's last delivered order"
                    >
                      <History size={11.5} aria-hidden="true" />
                      <span>Repeat Last</span>
                    </button>
                  )}

                  {hasAnyItems && (
                    <button
                      type="button"
                      onClick={resetSlipDraft}
                      className="text-[11px] font-bold text-slate-500 hover:text-rose-600 px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                      title="Clear all quantities"
                    >
                      Reset
                    </button>
                  )}

                  {/* Product Layout Switcher: Card Grid | Compact List */}
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 border border-slate-200/90 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSelectProductViewMode("grid")}
                      aria-pressed={productViewMode === "grid"}
                      title="Card grid view"
                      aria-label="Product card grid view"
                      className={cn(
                        "w-7 h-7 rounded-lg transition-all flex items-center justify-center cursor-pointer",
                        productViewMode === "grid"
                          ? "bg-white text-[#0F172A] shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      )}
                    >
                      <LayoutGrid size={13.5} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectProductViewMode("list")}
                      aria-pressed={productViewMode === "list"}
                      title="Compact list view (fast keyboard entry)"
                      aria-label="Product compact list view"
                      className={cn(
                        "w-7 h-7 rounded-lg transition-all flex items-center justify-center cursor-pointer",
                        productViewMode === "list"
                          ? "bg-white text-[#0F172A] shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      )}
                    >
                      <List size={13.5} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {/* ==================================================== */}
              {/* BAND 3: SCROLLABLE PRODUCT CATALOG (GRID / LIST)     */}
              {/* ==================================================== */}
              <div className="rounded-b-3xl p-3.5 sm:p-4 flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain scrollbar-thin scrollbar-thumb-slate-200 hover:scrollbar-thumb-slate-300">
                {products.length === 0 ? (
                  <div className="py-8 px-4 rounded-2xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1] flex flex-col items-center justify-center text-center gap-2.5">
                    <div className="w-11 h-11 rounded-2xl bg-white border border-[#E2E8F0] text-[#2563EB] flex items-center justify-center shadow-2xs">
                      <Package size={20} aria-hidden="true" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-sm font-extrabold text-[#0F172A]">
                        No products in your catalog yet
                      </p>
                      <p className="text-xs text-[#64748B] max-w-sm">
                        Add your wholesale items first so you can tap quantities and generate dispatches.
                      </p>
                    </div>
                    <Link
                      href="/b2b/products"
                      className="mt-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-xs font-extrabold shadow-xs shadow-blue-600/20 transition-all"
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Add Product</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                ) : filteredProducts.length === 0 ? (
                  <div className="py-8 text-center space-y-2">
                    <p className="text-xs font-semibold text-slate-400">
                      {productSearch
                        ? `No products match "${productSearch}".`
                        : productFilter === "selected"
                          ? "No items added to this dispatch yet."
                          : "No returned items marked yet."}
                    </p>
                    {(productSearch || productFilter !== "all") && (
                      <button
                        type="button"
                        onClick={() => {
                          setProductSearch("");
                          setProductFilter("all");
                        }}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold cursor-pointer transition-colors"
                      >
                        Show All Products
                      </button>
                    )}
                  </div>
                ) : productViewMode === "list" ? (
                  /* COMPACT LIST VIEW: Single-column aligned rows for rapid Tab/keyboard entry & readability */
                  <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden divide-y divide-slate-100">
                    {filteredProducts.map((p) => {
                      const delQty = deliveryQuantities[p.id] || 0;
                      const retQty = returnQuantities[p.id] || 0;
                      const isReturnOpen = Boolean(expandedReturnIds[p.id] || retQty > 0);
                      const capName = capitalizeWords(p.name);
                      const rawPrice = Number(p.selling_price !== undefined && p.selling_price !== null ? p.selling_price : (p.rate ?? p.price ?? 0));
                      const safePrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
                      const invMetrics = productMetricsMap.get(p.id);
                      const hasLiveInvCost = Boolean(invMetrics && invMetrics.source !== "manual");
                      const rawCost = hasLiveInvCost
                        ? invMetrics!.effectiveCost
                        : Number(p.making_cost !== undefined && p.making_cost !== null ? p.making_cost : (safePrice > 0 ? Math.round(safePrice * 0.42) : 0));
                      const safeCost = Number.isFinite(rawCost) ? Math.max(0, rawCost) : 0;
                      const rawProfit = hasLiveInvCost
                        ? safePrice - safeCost
                        : Number(p.unit_profit !== undefined && p.unit_profit !== null ? p.unit_profit : (safePrice - safeCost));
                      const safeProfit = Number.isFinite(rawProfit) ? rawProfit : safePrice - safeCost;
                      const delItemTotal = Number.isFinite(delQty * safePrice) ? delQty * safePrice : 0;
                      const retItemTotal = Number.isFinite(retQty * safePrice) ? retQty * safePrice : 0;

                      return (
                        <div
                          key={`list-${p.id}`}
                          className={cn(
                            "px-3 sm:px-3.5 py-2.5 transition-colors flex flex-col gap-2 select-none",
                            delQty > 0 && retQty > 0
                              ? "bg-gradient-to-r from-blue-50/40 to-amber-50/30"
                              : delQty > 0
                                ? "bg-blue-50/35"
                                : retQty > 0
                                  ? "bg-amber-50/35"
                                  : "hover:bg-slate-50/70"
                          )}
                        >
                          <div className="flex items-center justify-between gap-3 min-w-0">
                            {/* Left: Full Product Name + Rate & Margin */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <h3 className="text-[13.5px] font-extrabold text-[#0F172A] tracking-tight truncate" title={capName}>
                                  {capName}
                                </h3>
                                {isInventoryOn && invMetrics && (invMetrics.stockStatus === "low" || invMetrics.stockStatus === "out") && (
                                  <span className={cn(
                                    "text-[9.5px] font-bold px-1.5 py-0.2 rounded-md border shrink-0",
                                    invMetrics.stockStatus === "out"
                                      ? "bg-rose-50 text-rose-700 border-rose-200"
                                      : "bg-amber-50 text-amber-700 border-amber-200"
                                  )}>
                                    {formatProductStockBadge(invMetrics, { compact: true })}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] mt-0.5">
                                <span className="font-bold text-slate-700 tabular-nums">₹{safePrice}</span>
                                <span className="text-slate-400 font-medium">/{p.unit || "pc"}</span>
                                {isAdmin && (
                                  <span className={cn("text-[10.5px] font-semibold tabular-nums", safeProfit >= 0 ? "text-emerald-600" : "text-rose-600")}>
                                    · {safeProfit >= 0 ? `+₹${safeProfit}` : `-₹${Math.abs(safeProfit)}`}
                                  </span>
                                )}
                                {delQty > 0 && (
                                  <span className="sm:hidden text-[11px] font-black text-[#2563EB] tabular-nums ml-1">
                                    = ₹{delItemTotal.toLocaleString("en-IN")}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Right: Aligned Subtotal + Return Trigger + Stepper + +5 */}
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={cn(
                                  "hidden sm:inline-block w-16 text-right text-xs font-black tabular-nums",
                                  delQty > 0 ? "text-[#2563EB]" : "text-transparent"
                                )}
                              >
                                {delQty > 0 ? `₹${delItemTotal.toLocaleString("en-IN")}` : "₹0"}
                              </span>

                              {!isReturnOpen ? (
                                <button
                                  type="button"
                                  onClick={() => handleToggleReturnRow(p.id)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-amber-700 hover:bg-amber-50 px-2 py-1 rounded-lg transition-colors cursor-pointer shrink-0"
                                  title={`Add returned / expired ${capName} on this bill`}
                                >
                                  <RotateCcw size={11} className="shrink-0" aria-hidden="true" />
                                  <span className="hidden sm:inline">Return</span>
                                </button>
                              ) : (
                                <span className="text-[10.5px] font-bold text-amber-700 px-1.5 shrink-0">
                                  {retQty > 0 ? `↺ ${retQty}` : "Return"}
                                </span>
                              )}

                              <div
                                className={cn(
                                  "inline-flex items-center rounded-xl border p-0.5 transition-colors",
                                  delQty > 0
                                    ? "border-blue-300 bg-blue-50/70"
                                    : "border-slate-200 bg-slate-50/80"
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleDeliveryQtyChange(p.id, -1)}
                                  disabled={delQty === 0}
                                  aria-label={`Decrease ${capName} delivered quantity`}
                                  className={cn(
                                    "w-7 h-7 rounded-lg flex items-center justify-center font-black transition-all active:scale-95",
                                    delQty === 0
                                      ? "text-slate-300 cursor-not-allowed"
                                      : "bg-white text-slate-700 shadow-2xs hover:bg-slate-100 cursor-pointer"
                                  )}
                                >
                                  <Minus size={12.5} aria-hidden="true" />
                                </button>
                                <input
                                  type="number"
                                  min="0"
                                  inputMode="numeric"
                                  value={delQty || ""}
                                  placeholder="0"
                                  onChange={(e) => handleSetExactDeliveryQty(p.id, e.target.value)}
                                  aria-label={`${capName} delivered quantity`}
                                  className="w-9 h-7 bg-transparent text-center text-[13px] font-black tabular-nums text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleDeliveryQtyChange(p.id, 1)}
                                  aria-label={`Increase ${capName} delivered quantity`}
                                  className={cn(
                                    "w-7 h-7 rounded-lg flex items-center justify-center font-black cursor-pointer transition-all active:scale-95",
                                    delQty > 0
                                      ? "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-2xs"
                                      : "bg-white hover:bg-[#2563EB] text-slate-700 hover:text-white border border-slate-200/80 hover:border-[#2563EB]"
                                  )}
                                >
                                  <Plus size={12.5} aria-hidden="true" />
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleDeliveryQtyChange(p.id, 5)}
                                className={cn(
                                  "h-8 px-2 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer active:scale-95 flex items-center justify-center",
                                  delQty > 0
                                    ? "bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200"
                                    : "bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border-slate-200 hover:border-blue-200"
                                )}
                                title="Add 5 delivered pieces"
                              >
                                +5
                              </button>
                            </div>
                          </div>

                          {/* Expandable Inline Return Row */}
                          {isReturnOpen && (
                            <div className="pt-2 border-t border-amber-200/80 flex items-center justify-between gap-2 animate-in fade-in slide-in-from-top-1 duration-150">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100/90 text-amber-900 border border-amber-300/80 text-[10px] font-black uppercase tracking-wider shrink-0">
                                  <RotateCcw size={10} className="shrink-0" />
                                  <span>Returned</span>
                                </span>
                                {retQty > 0 ? (
                                  <span className="text-[11px] font-black text-amber-800 tabular-nums truncate">
                                    -₹{retItemTotal.toLocaleString("en-IN")}
                                  </span>
                                ) : (
                                  <span className="text-[10.5px] font-semibold text-amber-700/80 truncate">
                                    Expired / credit
                                  </span>
                                )}
                              </div>

                              <div className="shrink-0 flex items-center gap-1.5">
                                <div className="inline-flex items-center rounded-xl border border-amber-300 bg-amber-50/90 p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleReturnQtyChange(p.id, -1)}
                                    disabled={retQty === 0}
                                    aria-label={`Decrease ${capName} returned quantity`}
                                    className={cn(
                                      "w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center font-black transition-all active:scale-95",
                                      retQty === 0
                                        ? "text-amber-300 cursor-not-allowed"
                                        : "bg-white text-amber-800 shadow-2xs hover:bg-amber-100 cursor-pointer"
                                    )}
                                  >
                                    <Minus size={12} />
                                  </button>
                                  <input
                                    type="number"
                                    min="0"
                                    inputMode="numeric"
                                    value={retQty || ""}
                                    placeholder="0"
                                    onChange={(e) => handleSetExactReturnQty(p.id, e.target.value)}
                                    aria-label={`${capName} returned quantity`}
                                    className="w-8 sm:w-9 h-6 sm:h-7 bg-transparent text-center text-xs font-black tabular-nums text-amber-900 placeholder:text-amber-400 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleReturnQtyChange(p.id, 1)}
                                    aria-label={`Increase ${capName} returned quantity`}
                                    className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg text-white flex items-center justify-center font-black cursor-pointer transition-all active:scale-95 shadow-2xs bg-amber-600 hover:bg-amber-700"
                                  >
                                    <Plus size={12} />
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleToggleReturnRow(p.id)}
                                  className="w-7 h-7 rounded-lg text-amber-600 hover:text-amber-900 hover:bg-amber-100 flex items-center justify-center transition-colors cursor-pointer"
                                  title="Clear and hide return row"
                                  aria-label="Clear returned quantity"
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {isAdmin && (
                      <Link
                        href="/b2b/products"
                        className="group px-3.5 py-2.5 bg-slate-50/50 hover:bg-slate-50 transition-colors flex items-center justify-between gap-2"
                      >
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 group-hover:text-[#0F172A]">
                          <Plus size={14} className="text-slate-500 group-hover:text-[#2563EB]" aria-hidden="true" />
                          <span>Add Product</span>
                          <span className="text-[11px] font-medium text-slate-400 hidden sm:inline">· Open Product Catalog</span>
                        </span>
                        <ArrowRight size={13.5} className="text-slate-300 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-2.5 sm:gap-3">
                {filteredProducts.map((p) => {
                  const delQty = deliveryQuantities[p.id] || 0;
                  const retQty = returnQuantities[p.id] || 0;
                  const isReturnOpen = Boolean(expandedReturnIds[p.id] || retQty > 0);
                  const capName = capitalizeWords(p.name);
                  const rawPrice = Number(p.selling_price !== undefined && p.selling_price !== null ? p.selling_price : (p.rate ?? p.price ?? 0));
                  const safePrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
                  const invMetrics = productMetricsMap.get(p.id);
                  const hasLiveInvCost = Boolean(invMetrics && invMetrics.source !== "manual");
                  const rawCost = hasLiveInvCost
                    ? invMetrics!.effectiveCost
                    : Number(p.making_cost !== undefined && p.making_cost !== null ? p.making_cost : (safePrice > 0 ? Math.round(safePrice * 0.42) : 0));
                  const safeCost = Number.isFinite(rawCost) ? Math.max(0, rawCost) : 0;
                  const rawProfit = hasLiveInvCost
                    ? safePrice - safeCost
                    : Number(p.unit_profit !== undefined && p.unit_profit !== null ? p.unit_profit : (safePrice - safeCost));
                  const safeProfit = Number.isFinite(rawProfit) ? rawProfit : safePrice - safeCost;
                  const delItemTotal = Number.isFinite(delQty * safePrice) ? delQty * safePrice : 0;
                  const retItemTotal = Number.isFinite(retQty * safePrice) ? retQty * safePrice : 0;

                  return (
                    <div
                      key={p.id}
                      className={cn(
                        "p-3 sm:p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2.5 min-w-0 select-none",
                        delQty > 0 && retQty > 0
                          ? "bg-gradient-to-b from-blue-50/35 to-amber-50/30 border-blue-500/80 ring-2 ring-blue-500/10 shadow-2xs"
                          : delQty > 0
                            ? "bg-blue-50/30 border-blue-500/80 ring-2 ring-blue-500/10 shadow-2xs"
                            : retQty > 0
                              ? "bg-amber-50/35 border-amber-400/90 ring-2 ring-amber-400/10 shadow-2xs"
                              : "bg-white border-slate-200/90 hover:border-slate-300 hover:shadow-2xs"
                      )}
                    >
                      {/* ROW 1: Full-Width Product Title + Price/Margin + Active Subtotal */}
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <h3 className="text-[13.5px] sm:text-sm font-extrabold text-[#0F172A] tracking-tight truncate font-sans leading-snug" title={capName}>
                            {capName}
                          </h3>
                          {delQty > 0 && (
                            <span className="text-xs font-black shrink-0 tabular-nums text-[#2563EB] leading-snug">
                              ₹{delItemTotal.toLocaleString("en-IN")}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                          <span className="font-bold text-slate-700 tabular-nums">₹{safePrice}</span>
                          <span className="text-slate-400 font-medium">/{p.unit || "pc"}</span>
                          {isAdmin ? (
                            <span
                              className={cn(
                                "text-[10.5px] font-semibold tabular-nums",
                                safeProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                              )}
                            >
                              · {safeProfit >= 0 ? `+₹${safeProfit}` : `-₹${Math.abs(safeProfit)}`}
                            </span>
                          ) : null}
                          {isInventoryOn && invMetrics && (invMetrics.stockStatus === "low" || invMetrics.stockStatus === "out") && (
                            <span className={cn(
                              "text-[9.5px] font-bold px-1.5 py-0.2 rounded-md border shrink-0",
                              invMetrics.stockStatus === "out"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-amber-50 text-amber-700 border-amber-200"
                            )}>
                              {formatProductStockBadge(invMetrics, { compact: true })}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* ROW 2: Quiet Return Trigger (left) + Tactile Stepper & +5 (right) */}
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                        {!isReturnOpen ? (
                          <button
                            type="button"
                            onClick={() => handleToggleReturnRow(p.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-amber-700 hover:bg-amber-50 px-1.5 py-1 rounded-lg transition-colors cursor-pointer shrink-0"
                            title={`Add returned / expired ${capName} on this bill`}
                          >
                            <RotateCcw size={11} className="shrink-0" aria-hidden="true" />
                            <span>Return</span>
                          </button>
                        ) : (
                          <span className="text-[10.5px] font-bold text-amber-700 px-1">
                            {retQty > 0 ? `↺ ${retQty} ret` : "Return open"}
                          </span>
                        )}

                        <div className="shrink-0 flex items-center gap-1 ml-auto">
                          <div
                            className={cn(
                              "inline-flex items-center rounded-xl border p-0.5 transition-colors",
                              delQty > 0
                                ? "border-blue-300 bg-blue-50/70"
                                : "border-slate-200 bg-slate-50/80"
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => handleDeliveryQtyChange(p.id, -1)}
                              disabled={delQty === 0}
                              aria-label={`Decrease ${capName} delivered quantity`}
                              className={cn(
                                "w-6 h-6 xl:w-7 xl:h-7 rounded-lg flex items-center justify-center font-black transition-all active:scale-95",
                                delQty === 0
                                  ? "text-slate-300 cursor-not-allowed"
                                  : "bg-white text-slate-700 shadow-2xs hover:bg-slate-100 cursor-pointer"
                              )}
                            >
                              <Minus size={12} aria-hidden="true" />
                            </button>
                            <input
                              type="number"
                              min="0"
                              inputMode="numeric"
                              value={delQty || ""}
                              placeholder="0"
                              onChange={(e) => handleSetExactDeliveryQty(p.id, e.target.value)}
                              className="w-7 xl:w-8 h-6 xl:h-7 bg-transparent text-center text-xs font-black tabular-nums text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleDeliveryQtyChange(p.id, 1)}
                              aria-label={`Increase ${capName} delivered quantity`}
                              className={cn(
                                "w-6 h-6 xl:w-7 xl:h-7 rounded-lg flex items-center justify-center font-black cursor-pointer transition-all active:scale-95",
                                delQty > 0
                                  ? "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-2xs"
                                  : "bg-white hover:bg-[#2563EB] text-slate-700 hover:text-white border border-slate-200/80 hover:border-[#2563EB]"
                              )}
                            >
                              <Plus size={12} aria-hidden="true" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeliveryQtyChange(p.id, 5)}
                            className={cn(
                              "h-7 xl:h-8 px-1.5 xl:px-2 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer active:scale-95 flex items-center justify-center shrink-0",
                              delQty > 0
                                ? "bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200"
                                : "bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border-slate-200 hover:border-blue-200"
                            )}
                            title="Add 5 delivered pieces"
                          >
                            +5
                          </button>
                        </div>
                      </div>

                      {/* Inline Returned / Expired Sub-Row (expands on demand or when returnQty > 0) */}
                      {isReturnOpen && (
                        <div className="pt-2 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100/90 text-amber-900 border border-amber-300/80 text-[10px] font-black uppercase tracking-wider shrink-0">
                              <RotateCcw size={10} className="shrink-0" />
                              <span>Returned</span>
                            </span>
                            {retQty > 0 ? (
                              <span className="text-[11px] font-black text-amber-800 tabular-nums truncate">
                                -₹{retItemTotal.toLocaleString("en-IN")}
                              </span>
                            ) : (
                              <span className="text-[10.5px] font-semibold text-amber-700/80 truncate">
                                Expired / credit
                              </span>
                            )}
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5">
                            <div className="inline-flex items-center rounded-xl border border-amber-300 bg-amber-50/90 p-0.5">
                              <button
                                type="button"
                                onClick={() => handleReturnQtyChange(p.id, -1)}
                                disabled={retQty === 0}
                                aria-label="Decrease returned quantity by 1"
                                className={cn(
                                  "w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center font-black transition-all active:scale-95",
                                  retQty === 0
                                    ? "text-amber-300 cursor-not-allowed"
                                    : "bg-white text-amber-800 shadow-2xs hover:bg-amber-100 cursor-pointer"
                                )}
                              >
                                <Minus size={12} />
                              </button>
                              <input
                                type="number"
                                min="0"
                                inputMode="numeric"
                                value={retQty || ""}
                                placeholder="0"
                                onChange={(e) => handleSetExactReturnQty(p.id, e.target.value)}
                                className="w-8 sm:w-9 h-6 sm:h-7 bg-transparent text-center text-xs font-black tabular-nums text-amber-900 placeholder:text-amber-400 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleReturnQtyChange(p.id, 1)}
                                aria-label="Increase returned quantity by 1"
                                className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg text-white flex items-center justify-center font-black cursor-pointer transition-all active:scale-95 shadow-2xs bg-amber-600 hover:bg-amber-700"
                              >
                                <Plus size={12} />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleReturnRow(p.id)}
                              className="w-7 h-7 rounded-lg text-amber-600 hover:text-amber-900 hover:bg-amber-100 flex items-center justify-center transition-colors cursor-pointer"
                              title="Clear and hide return row"
                              aria-label="Clear returned quantity"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {products.length > 0 && isAdmin && (
                  <Link
                    href="/b2b/products"
                    className="group p-3.5 rounded-2xl border border-dashed border-slate-200 hover:border-slate-300 bg-slate-50/40 hover:bg-slate-50 transition-all flex items-center justify-between gap-2.5 min-h-[104px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-white border border-slate-200 group-hover:border-slate-300 text-slate-600 group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                        <Plus size={15} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-slate-700 group-hover:text-[#0F172A] tracking-tight leading-snug transition-colors">
                          Add Product
                        </p>
                        <p className="text-[11px] text-slate-400 leading-snug">
                          Open Product Catalog
                        </p>
                      </div>
                    </div>
                    <ArrowRight size={14} className="text-slate-300 group-hover:text-slate-600 group-hover:translate-x-0.5 shrink-0 transition-all" aria-hidden="true" />
                  </Link>
                )}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: VIEWPORT-FITTED LIVE DISPATCH SLIP RAIL (lg+) / INLINE SUMMARY (< lg) */}
            <div className="min-w-0 lg:h-full lg:min-h-0">
              <LiveDispatchSlipRail
                selectedStore={selectedStore}
                isWalkinSelected={isWalkinSelected}
                storePendingDue={selectedStorePendingDue}
                includePreviousDue={includePreviousDue}
                onToggleIncludePreviousDue={setIncludePreviousDue}
                onOpenStorePicker={handleOpenStorePicker}
                onSelectWalkin={() => {
                  selectRecipientStore(WALKIN_STORE_ID);
                  setIsStorePickerOpen(false);
                }}
                slipDateIso={slipDateIso}
                onChangeSlipDateIso={setSlipDateIso}
                settlementMode={settlementMode}
                onChangeSettlementMode={setSettlementMode}
                partialPaidInput={partialPaidInput}
                onChangePartialPaidInput={setPartialPaidInput}
                paymentMethod={paymentMethod}
                onChangePaymentMethod={setPaymentMethod}
                lastExpressSlip={lastExpressSlip}
                onDismissLastExpressSlip={() => setLastExpressSlip(null)}
                onResendWhatsApp={(slip) => void handleSendWhatsApp(slip)}
                onRedownloadPdf={(slip) => void handleDownloadPdf(slip)}
                onReprintSlip={(slip) => handlePrintSlip(slip)}
                lastStoreSlipSummary={lastStoreSlipSummary}
                onRepeatLastSlip={handleRepeatLastSlip}
                deliveredLineItems={deliveredLineItems}
                returnedLineItems={returnedLineItems}
                grossDeliveredTotal={grossDeliveredTotal}
                returnDeductionTotal={returnDeductionTotal}
                netBillTotal={netBillTotal}
                totalUnitsDelivered={totalUnitsDelivered}
                totalUnitsReturned={totalUnitsReturned}
                estimatedProfit={estimatedProfit}
                overallMargin={overallMargin}
                isAdmin={isAdmin}
                isSaving={isSaving}
                savingIntent={savingIntent}
                onChangeDeliveryQty={handleDeliveryQtyChange}
                onClearDeliveryItem={handleClearDeliveryItem}
                onChangeReturnQty={handleReturnQtyChange}
                onClearReturnItem={handleClearReturnItem}
                onResetDraft={resetSlipDraft}
                onRecordAndDispatch={() => void handleRecordAndDispatch()}
                onExpressWhatsApp={() => void handleExpressWhatsApp()}
                onExpressPdf={() => void handleExpressPdf()}
              />
            </div>

            {/* MOBILE FLOATING QUICK-DISPATCH BAR (< lg) */}
            {hasAnyItems && !createdSlipModal && !viewingSlipDetails && !isAddStoreOpen && (
              <div className="lg:hidden fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] inset-x-3 z-30 animate-in fade-in slide-in-from-bottom-2 duration-150">
                <div className="bg-[#0F172A] text-white rounded-2xl px-3.5 py-2.5 shadow-xl border border-slate-700/80 flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const reviewEl = document.getElementById("dispatch-review-section");
                      if (reviewEl) reviewEl.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className="min-w-0 text-left cursor-pointer"
                  >
                    <p className="text-[10.5px] font-bold text-slate-300 leading-tight truncate tabular-nums">
                      {totalUnitsDelivered > 0 ? `${totalUnitsDelivered} del` : ""}
                      {totalUnitsDelivered > 0 && totalUnitsReturned > 0 ? " · " : ""}
                      {totalUnitsReturned > 0 ? `↺ ${totalUnitsReturned} ret` : ""}
                      {selectedStore ? ` · ${isWalkinSelected ? "Walk-in" : formatCafeName(selectedStore.name)}` : " · Pick Store"}
                    </p>
                    <p className="text-sm font-black tracking-tight tabular-nums leading-snug">
                      {netBillTotal < 0
                        ? `-₹${Math.abs(netBillTotal).toLocaleString("en-IN")}`
                        : `₹${netBillTotal.toLocaleString("en-IN")}`}
                    </p>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const reviewEl = document.getElementById("dispatch-review-section");
                        if (reviewEl) reviewEl.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold transition cursor-pointer"
                    >
                      Review
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => {
                        if (!selectedStore) {
                          handleOpenStorePicker();
                          return;
                        }
                        void handleRecordAndDispatch();
                      }}
                      className={cn(
                        "px-3.5 py-2 rounded-xl text-[11.5px] font-extrabold text-white flex items-center gap-1.5 transition active:scale-95 cursor-pointer shadow-xs disabled:opacity-50",
                        !selectedStore
                          ? "bg-amber-500 hover:bg-amber-600"
                          : isNetCreditDraft
                            ? "bg-amber-600 hover:bg-amber-700"
                            : "bg-[#2563EB] hover:bg-blue-700"
                      )}
                    >
                      {!selectedStore ? (
                        <>
                          <Store size={13} aria-hidden="true" />
                          <span>Pick Store</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={13} aria-hidden="true" />
                          <span>{isSaving ? "Saving..." : "Dispatch"}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* ======================================================== */
          /* TAB 2: SAVED DELIVERY SLIPS HISTORY (WHERE USER CAN SEE) */
          /* ======================================================== */
          <div className="space-y-4 animate-in fade-in">
            {/* History Search & Stats Bar */}
            <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search by Dispatch Number or Client Name..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2 rounded-xl text-xs bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
                />
              </div>

              <div className="flex items-center gap-2 text-xs text-[#64748B]">
                <span>Showing <strong>{filteredHistory.length}</strong> saved dispatches</span>
              </div>
            </div>

            {/* MOBILE & TABLET VIEW: Vertical Card Feed */}
            <div className="lg:hidden space-y-3">
              {filteredHistory.map((slip) => {
                const summary = summarizeB2BSlip(slip);
                const formattedCustomer = formatCafeName(slip.customerName);
                const isRet = summary.isPureReturn || (slip.totalAmount || 0) < 0;
                const isMixed = summary.isMixed;

                return (
                  <div
                    key={slip.id}
                    className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs space-y-3 transition-all"
                  >
                    {/* Header: Store Icon, Store Name, Slip #, Date, and Actions */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={cn(
                          "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                          isRet
                            ? "bg-amber-50 border-amber-200/80 text-amber-700"
                            : "bg-blue-50 border-blue-200/80 text-blue-700"
                        )}>
                          {isRet ? <RotateCcw size={16} /> : <Store size={16} />}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-extrabold text-sm text-[#0F172A] leading-snug truncate" title={formattedCustomer}>
                            {formattedCustomer}
                          </h4>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] flex-wrap">
                            <span className={cn("font-mono font-bold", isRet ? "text-amber-700" : "text-blue-600")}>
                              {formatDispatchNumber(slip.invoiceNumber)}
                            </span>
                            {isMixed ? (
                              <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                                ↺ Incl. Return
                              </span>
                            ) : isRet ? (
                              <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                                Return
                              </span>
                            ) : null}
                            <span className="text-slate-300">•</span>
                            <span className="text-[#64748B] font-medium">
                              {formatSlipDisplayDate(slip.date) || slip.date}
                              {formatSlipTime(slip) ? (
                                <span className="text-slate-400 font-semibold ml-1">· {formatSlipTime(slip)}</span>
                              ) : null}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Top Action Icons */}
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePrintSlip(slip)}
                          className="p-1.5 rounded-lg border border-slate-200/60 text-slate-600 hover:text-[#0F172A] hover:bg-slate-100 transition cursor-pointer"
                          title="Print Dispatch"
                        >
                          <Printer size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(slip)}
                          className={cn(
                            "p-1.5 rounded-lg border border-slate-200/60 transition cursor-pointer",
                            isRet ? "text-amber-700 hover:bg-amber-50" : "text-slate-600 hover:text-blue-600 hover:bg-blue-50"
                          )}
                          title="Download Dispatch PDF"
                        >
                          <Download size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSendWhatsApp(slip)}
                          className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 border border-emerald-200/60 transition cursor-pointer"
                          title="Share on WhatsApp"
                        >
                          <Send size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewingSlipDetails(slip)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-slate-200/60 transition cursor-pointer"
                          title="View Details"
                        >
                          <Eye size={14} />
                        </button>
                      </div>
                    </div>

                    {/* Delivered / Returned Items Summary Bar */}
                    <div className="text-xs bg-slate-50/80 p-2 rounded-xl border border-slate-100 text-[#0F172A] flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-600 text-[11px] truncate">
                        {summary.allItems.slice(0, 3).map((it) => `${it.isReturn ? "↺ " : ""}${it.qty}x ${capitalizeWords(it.name)}`).join(", ")}
                        {summary.allItems.length > 3 ? ` +${summary.allItems.length - 3} more` : ""}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {summary.deliveredQty > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md font-extrabold text-[10px] border bg-blue-50 text-blue-700 border-blue-200/60">
                            {summary.deliveredQty} pcs
                          </span>
                        )}
                        {summary.returnedQty > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md font-extrabold text-[10px] border bg-amber-50 text-amber-800 border-amber-200/60">
                            ↺ {summary.returnedQty} ret
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 3-Stat Financial Grid */}
                    <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/60 text-center">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                          {isRet ? "Net Credit" : isMixed ? "Net Bill" : "Total Bill"}
                        </span>
                        <span className={cn(
                          "text-xs font-black mt-0.5 block truncate tabular-nums",
                          isRet ? "text-amber-700" : "text-[#0F172A]"
                        )}>
                          {(slip.totalAmount || 0) < 0 ? `-₹${Math.abs(slip.totalAmount || 0).toLocaleString("en-IN")}` : `₹${(slip.totalAmount || 0).toLocaleString("en-IN")}`}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-slate-200">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                          {isMixed ? "Returns" : "Total Qty"}
                        </span>
                        <span className={cn(
                          "text-xs font-semibold mt-0.5 block truncate",
                          isMixed ? "text-amber-700 font-bold" : "text-slate-700"
                        )}>
                          {isMixed
                            ? `-₹${summary.returnDeduction.toLocaleString("en-IN")}`
                            : summary.deliveredQty > 0
                              ? `${summary.deliveredQty} units`
                              : `${summary.returnedQty} returned`}
                        </span>
                      </div>
                      <div className="min-w-0 border-l border-slate-200">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Payment</span>
                        <span
                          className={cn(
                            "text-xs font-black mt-0.5 block truncate",
                            isRet ? "text-amber-700" : slip.status === "paid" ? "text-emerald-700" : "text-rose-600"
                          )}
                        >
                          {isRet ? "Credited" : slip.status === "paid" ? "Settled" : "Due"}
                        </span>
                      </div>
                    </div>

                    {/* Status Bar */}
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
                      <span className="text-[11px] text-slate-400 font-medium">Dispatch Status</span>
                      {isRet ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
                          🔄 Deducted from Balance
                        </span>
                      ) : slip.status === "paid" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          ✓ {summary.isZeroReplacement ? "Replacement Settled" : "Settled (Paid)"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
                          Pending Dues
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredHistory.length === 0 && (
                <div className="bg-white p-8 rounded-2xl border border-[#E2E8F0] text-center text-[#64748B]">
                  <p className="font-bold text-sm">No dispatches found.</p>
                  <p className="text-xs text-slate-400 mt-1">Try another search or record a new dispatch or return note.</p>
                </div>
              )}
            </div>

            {/* DESKTOP VIEW: Responsive Slips Table (No Horizontal Scroll) */}
            <div className="hidden lg:block bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
              {filteredHistory.length > 0 ? (
                <div className="w-full">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] xl:text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">
                        <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Dispatch #</th>
                        <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Date &amp; Time</th>
                        <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Store / Client</th>
                        <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Items Summary</th>
                        <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Total Amount</th>
                        <th className="py-3 px-2 xl:px-3.5 2xl:px-4">Status</th>
                        <th className="py-3 px-2 xl:px-3.5 2xl:px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9] text-[11.5px] xl:text-xs font-semibold text-[#0F172A]">
                      {filteredHistory.map((slip) => {
                        const summary = summarizeB2BSlip(slip);
                        const isRet = summary.isPureReturn || (slip.totalAmount || 0) < 0;
                        const isMixed = summary.isMixed;
                        const formattedCustomer = formatCafeName(slip.customerName);
                        const fullItemsText = summary.allItems
                          .map((it) => `${it.isReturn ? "↺ " : ""}${it.qty}x ${capitalizeWords(it.name)}`)
                          .join(", ");
                        const previewItemsText = `${summary.allItems
                          .slice(0, 2)
                          .map((it) => `${it.isReturn ? "↺ " : ""}${it.qty}x ${capitalizeWords(it.name)}`)
                          .join(", ")}${summary.allItems.length > 2 ? "..." : ""}`;

                        return (
                          <tr key={slip.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
                              <div className="flex flex-col items-start gap-1 font-mono font-bold">
                                <span className={cn("whitespace-nowrap", isRet ? "text-amber-700" : "text-blue-600")}>
                                  {formatDispatchNumber(slip.invoiceNumber)}
                                </span>
                                {isMixed ? (
                                  <span className="px-1.5 py-0.5 rounded text-[8.5px] leading-none font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
                                    ↺ Incl. Return
                                  </span>
                                ) : isRet ? (
                                  <span className="px-1.5 py-0.5 rounded text-[8.5px] leading-none font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
                                    Return
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="py-3 px-2 xl:px-3.5 2xl:px-4 text-slate-600 align-middle">
                              <div className="flex flex-col leading-tight">
                                <span className="font-semibold text-slate-700 whitespace-nowrap">
                                  {formatSlipDisplayDate(slip.date) || slip.date}
                                </span>
                                {formatSlipTime(slip) && (
                                  <span className="text-[10.5px] font-medium text-slate-400 mt-0.5 tabular-nums whitespace-nowrap">
                                    {formatSlipTime(slip)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
                              <div className="flex items-start gap-1.5 font-extrabold text-xs xl:text-sm text-[#0F172A] tracking-tight font-sans min-w-0">
                                {isRet ? (
                                  <RotateCcw size={13} className="text-amber-600 shrink-0 mt-0.5" />
                                ) : (
                                  <Store size={13} className="text-blue-500 shrink-0 mt-0.5" />
                                )}
                                <span className="break-words whitespace-normal leading-snug">{formattedCustomer}</span>
                              </div>
                            </td>
                            <td className="py-3 px-2 xl:px-3.5 2xl:px-4 text-slate-600 align-middle">
                              <div className="flex flex-col gap-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  {summary.deliveredQty > 0 && (
                                    <span className="font-bold text-[#0F172A] whitespace-nowrap">
                                      {summary.deliveredQty} pcs
                                    </span>
                                  )}
                                  {summary.returnedQty > 0 && (
                                    <span className="font-bold text-amber-700 whitespace-nowrap">
                                      {summary.deliveredQty > 0 ? "· " : ""}↺ {summary.returnedQty} ret
                                    </span>
                                  )}
                                </div>
                                <span className="text-slate-400 text-[11px] break-words whitespace-normal leading-snug">
                                  {previewItemsText}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
                              <div className="flex flex-col leading-tight">
                                <span className={cn(
                                  "text-xs xl:text-sm font-black whitespace-nowrap tabular-nums",
                                  isRet ? "text-amber-700" : "text-[#0F172A]"
                                )}>
                                  {(slip.totalAmount || 0) < 0 ? `-₹${Math.abs(slip.totalAmount || 0).toLocaleString("en-IN")}` : `₹${(slip.totalAmount || 0).toLocaleString("en-IN")}`}
                                </span>
                                {isMixed && (
                                  <span className="text-[10px] font-bold text-amber-700 mt-0.5 leading-snug">
                                    Gross ₹{summary.grossDelivered.toLocaleString("en-IN")} · Ret -₹{summary.returnDeduction.toLocaleString("en-IN")}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-2 xl:px-3.5 2xl:px-4 align-middle">
                              {isRet ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                  🔄 Credit Deducted
                                </span>
                              ) : slip.status === "paid" ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                  ✓ {summary.isZeroReplacement ? "Replacement" : "Settled"}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                                  Pending Dues
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-2 xl:px-3.5 2xl:px-4 text-right align-middle whitespace-nowrap">
                              <div className="inline-flex items-center gap-0.5 xl:gap-1">
                                <button
                                  type="button"
                                  onClick={() => handlePrintSlip(slip)}
                                  className="p-1 xl:p-1.5 rounded-lg text-slate-600 hover:text-[#0F172A] hover:bg-slate-100 transition cursor-pointer"
                                  title="Print Dispatch"
                                >
                                  <Printer size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadPdf(slip)}
                                  className="p-1 xl:p-1.5 rounded-lg text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                                  title="Download / Print Dispatch PDF"
                                >
                                  <Download size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(slip)}
                                  className="p-1 xl:p-1.5 rounded-lg text-[#16A34A] hover:bg-[#16A34A]/10 transition cursor-pointer"
                                  title="Resend on WhatsApp"
                                >
                                  <Send size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setViewingSlipDetails(slip)}
                                  className="p-1 xl:p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
                                  title="View Dispatch Details"
                                >
                                  <Eye size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-12 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <FileText size={24} />
                  </div>
                  <h3 className="font-extrabold text-sm text-[#0F172A]">No Dispatches Found</h3>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Any dispatch created from the Quick Dispatch tab will be saved and visible here.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("entry")}
                    className="mt-2 px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white"
                  >
                    Create First Dispatch
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ==================================================== */}
      {/* INSTANT SLIP CREATED MODAL (ANSWERS "WHERE CAN I SEE")*/}
      {/* ==================================================== */}
      {isMounted && createdSlipModal && createPortal((() => {
        const summary = summarizeB2BSlip(createdSlipModal);
        const isRet = summary.isPureReturn || (createdSlipModal.totalAmount || 0) < 0;
        const isMixed = summary.isMixed;
        const absTotal = Math.abs(createdSlipModal.totalAmount || 0);

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setCreatedSlipModal(null);
            }}
            className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 backdrop-blur-xs animate-in fade-in"
          >
            <div className="flex min-h-screen items-center justify-center p-4 text-center sm:p-6">
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-md transform rounded-3xl bg-white p-5 sm:p-6 text-left shadow-2xl transition-all border border-slate-200 space-y-4 my-8 animate-in zoom-in-95"
              >
                {/* Top-Right Close Button */}
                <button
                  type="button"
                  onClick={() => setCreatedSlipModal(null)}
                  className="absolute top-4 right-4 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 flex items-center justify-center transition-all cursor-pointer z-10"
                  title="Close"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>

                <div className="text-center space-y-1">
                  <div className={cn(
                    "w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto shadow-2xs",
                    isRet
                      ? "bg-amber-50 border-amber-200 text-amber-700"
                      : "bg-emerald-50 border-emerald-100 text-emerald-600"
                  )}>
                    {isRet ? <RotateCcw size={24} /> : <CheckCircle2 size={24} />}
                  </div>
                  <h3 className="font-black text-lg text-[#0F172A]">
                    {isMixed
                      ? "Dispatch & Return Note Recorded! 📦🔄"
                      : isRet
                        ? "Return Credit Note Recorded! 🔄"
                        : "Dispatch Recorded! 📦"}
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    {isRet && !isMixed ? "Return Credit Note " : "Dispatch "}
                    <strong className={cn("font-mono", isRet ? "text-amber-700" : "text-blue-600")}>
                      {formatDispatchNumber(createdSlipModal.invoiceNumber)}
                    </strong>{" "}
                    saved for <strong className="text-[#0F172A]">{formatCafeName(createdSlipModal.customerName)}</strong>.
                  </p>
                </div>

                {/* Itemized Delivered & Returned List */}
                {summary.allItems.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      <span>Items ({summary.deliveredQty + summary.returnedQty} pcs)</span>
                      <span>Amount</span>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200">
                      {summary.allItems.map((it, idx) => (
                        <div
                          key={`${it.productId || it.name}-${idx}`}
                          className={cn(
                            "px-3 py-2 flex items-center justify-between gap-2 text-xs",
                            it.isReturn && "bg-amber-50/40"
                          )}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={cn(
                                "font-bold truncate",
                                it.isReturn ? "text-amber-900" : "text-[#0F172A]"
                              )}
                            >
                              {it.qty}× {capitalizeWords(it.name)}
                            </span>
                            <span className="text-[10.5px] text-slate-400 tabular-nums shrink-0">
                              @ ₹{it.rate}
                            </span>
                            {it.isReturn && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
                                Return
                              </span>
                            )}
                          </div>
                          <span
                            className={cn(
                              "font-extrabold tabular-nums shrink-0",
                              it.isReturn ? "text-amber-700" : "text-[#0F172A]"
                            )}
                          >
                            {it.isReturn ? "-" : ""}₹{Math.abs(it.amount || it.qty * it.rate || 0).toLocaleString("en-IN")}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Date &amp; Time:</span>
                    <span className="font-semibold text-slate-800">
                      {formatSlipDateWithTime(createdSlipModal) || createdSlipModal.date}
                    </span>
                  </div>
                  {isMixed && (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>Gross Delivered ({summary.deliveredQty} pcs):</span>
                        <span className="font-bold text-slate-800 tabular-nums">₹{summary.grossDelivered.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="flex justify-between text-amber-700">
                        <span>Less Returns ({summary.returnedQty} pcs):</span>
                        <span className="font-bold tabular-nums">-₹{summary.returnDeduction.toLocaleString("en-IN")}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between text-slate-600 pt-1.5 border-t border-slate-200/70">
                    <span>{isRet ? "Net Credit Deducted:" : isMixed ? "Net Payable:" : "Billed Amount:"}</span>
                    <span className={cn(
                      "font-black text-sm tabular-nums",
                      isRet ? "text-amber-700" : "text-[#0F172A]"
                    )}>
                      {(createdSlipModal.totalAmount || 0) < 0 ? `-₹${absTotal.toLocaleString("en-IN")}` : `₹${absTotal.toLocaleString("en-IN")}`}
                    </span>
                  </div>

                  {!isRet && summary.netTotal > 0 && (() => {
                    const paidAmt = Math.max(0, Number(createdSlipModal.paidAmount ?? 0));
                    const balDue = Math.max(0, Number(createdSlipModal.balanceDue ?? 0));
                    if (paidAmt > 0 && balDue > 0) {
                      return (
                        <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-emerald-700 tabular-nums">
                            Paid: ₹{paidAmt.toLocaleString("en-IN")} ({createdSlipModal.paymentMode})
                          </span>
                          <span className="font-bold text-rose-700 tabular-nums">
                            Due: ₹{balDue.toLocaleString("en-IN")}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Payment:</span>
                        <span
                          className={cn(
                            "font-bold",
                            createdSlipModal.status === "paid" ? "text-emerald-700" : "text-rose-700"
                          )}
                        >
                          {createdSlipModal.status === "paid"
                            ? `✓ Paid (${createdSlipModal.paymentMode || "Settled"})`
                            : "Credit Due (Pending)"}
                        </span>
                      </div>
                    );
                  })()}

                  {Number(createdSlipModal.previousDue || 0) > 0 && (() => {
                    const prevDue = Math.round(Number(createdSlipModal.previousDue || 0) * 100) / 100;
                    const currDue = isRet
                      ? -absTotal
                      : createdSlipModal.status === "paid"
                        ? 0
                        : Math.max(0, Number(createdSlipModal.balanceDue ?? absTotal));
                    const combinedDue = Math.max(0, Math.round((prevDue + currDue) * 100) / 100);
                    return (
                      <div className="pt-1.5 border-t border-slate-200/70 space-y-1">
                        <div className="flex justify-between text-[11px] text-rose-700 font-semibold">
                          <span>Previous Unsettled Due:</span>
                          <span className="tabular-nums">
                            +₹{prevDue.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div className="flex justify-between text-xs font-black text-rose-800">
                          <span>{isRet ? "Updated Balance Due:" : "Total Payable Due:"}</span>
                          <span className="tabular-nums">
                            ₹{combinedDue.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {isRet && (
                    <div className="mt-2 pt-2 border-t border-slate-200/60 text-[11px] text-amber-800 font-semibold flex items-center gap-1.5">
                      <RotateCcw size={13} className="shrink-0 text-amber-700" />
                      <span>₹{absTotal.toLocaleString("en-IN")} credited &amp; deducted from client ledger.</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {/* Compact Thermal Roll & Sheet Size Dropdown (remembers last used per device) + Print Button */}
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <select
                        value={printPaperSize}
                        onChange={(e) => handleSelectPaperSize(e.target.value as PrintPaperSize)}
                        aria-label="Select print paper or thermal roll size"
                        className="w-full h-10 pl-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100/80 text-xs font-bold text-[#0F172A] focus:outline-none cursor-pointer transition-colors"
                      >
                        {(["Sheet Printers", "80mm Thermal Rolls", "57mm Thermal Rolls"] as PrintPaperGroup[]).map((group) => (
                          <optgroup key={group} label={group}>
                            {PRINT_PAPER_SIZES.filter((p) => p.group === group).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePrintSlip(createdSlipModal)}
                      className="h-10 px-4 rounded-xl text-xs font-extrabold bg-[#0F172A] hover:bg-slate-800 text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors shrink-0 whitespace-nowrap"
                    >
                      <Printer size={14} />
                      <span>Print</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      handleSendWhatsApp(createdSlipModal);
                      setCreatedSlipModal(null);
                    }}
                    className="w-full py-2.5 rounded-xl text-xs font-extrabold bg-[#16A34A] hover:bg-[#15803D] text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                  >
                    <Send size={13.5} />
                    <span>Share on WhatsApp</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCreatedSlipModal(null);
                      setActiveTab("history");
                    }}
                    className="w-full py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <History size={13.5} />
                    <span>View All Saved Dispatches</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setCreatedSlipModal(null)}
                  className="w-full text-center text-xs font-semibold text-slate-400 hover:text-slate-600 pt-1 cursor-pointer"
                >
                  {isRet ? "Close & Record Another Return" : "Close & Create Another Dispatch"}
                </button>
              </div>
            </div>
          </div>
        );
      })(), document.body)}

      {/* ==================================================== */}
      {/* VIEW SLIP DETAILS MODAL                              */}
      {/* ==================================================== */}
      {isMounted && viewingSlipDetails && createPortal((() => {
        const summary = summarizeB2BSlip(viewingSlipDetails);
        const isRet = summary.isPureReturn || (viewingSlipDetails.totalAmount || 0) < 0;
        const isMixed = summary.isMixed;
        const absTotal = Math.abs(viewingSlipDetails.totalAmount || 0);

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingSlipDetails(null);
            }}
            className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 backdrop-blur-xs animate-in fade-in"
          >
            <div className="flex min-h-screen items-center justify-center p-4 text-center sm:p-6">
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-lg transform rounded-3xl bg-white p-5 sm:p-6 text-left shadow-2xl transition-all border border-slate-200 space-y-4 my-8 animate-in zoom-in-95"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                        {isMixed ? "Dispatch & Return Note" : isRet ? "Return Credit Note" : "Dispatch Details"}
                      </span>
                      {(isRet || isMixed) && (
                        <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                          {isMixed ? "Incl. Returns" : "Return Note"}
                        </span>
                      )}
                    </div>
                    <h3 className={cn("font-black text-base", isRet ? "text-amber-800" : "text-[#0F172A]")}>
                      {formatDispatchNumber(viewingSlipDetails.invoiceNumber)}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingSlipDetails(null)}
                    className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 flex items-center justify-center transition-all cursor-pointer"
                    title="Close"
                    aria-label="Close"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 space-y-1 text-xs">
                  <p><strong className="text-slate-700">{isRet && !isMixed ? "Client / Café:" : "Delivered To:"}</strong> {viewingSlipDetails.customerName}</p>
                  <p>
                    <strong className="text-slate-700">Date &amp; Time:</strong>{" "}
                    {formatSlipDateWithTime(viewingSlipDetails) || viewingSlipDetails.date}
                  </p>
                  <p><strong className="text-slate-700">Phone:</strong> {viewingSlipDetails.customerPhone || "N/A"}</p>
                  <p><strong className="text-slate-700">Status:</strong> {isRet ? "Deducted from Outstanding Balance" : viewingSlipDetails.status === "paid" ? "Settled (Paid)" : "Pending Dues"}</p>
                </div>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 max-h-56 overflow-y-auto">
                  {summary.allItems.map((it, idx) => (
                    <div key={idx} className={cn("p-2.5 flex items-center justify-between text-xs", it.isReturn && "bg-amber-50/50")}>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={cn("font-semibold truncate", it.isReturn ? "text-amber-900" : "text-[#0F172A]")}>
                          {it.qty}x {capitalizeWords(it.name)}
                        </span>
                        {it.isReturn && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
                            Returned
                          </span>
                        )}
                      </div>
                      <span className={cn("font-bold tabular-nums shrink-0", it.isReturn ? "text-amber-700" : "text-[#0F172A]")}>
                        {it.isReturn ? "-" : ""}₹{Math.abs(it.amount || it.qty * it.rate || 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                  ))}
                </div>

                {isMixed && (
                  <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Gross Delivered</span>
                      <span className="font-bold text-slate-800 tabular-nums">₹{summary.grossDelivered.toLocaleString("en-IN")}</span>
                    </div>
                    <div className="flex justify-between text-amber-700">
                      <span>Less Returns</span>
                      <span className="font-bold tabular-nums">-₹{summary.returnDeduction.toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                )}

                <div className="flex justify-between items-center text-sm font-black pt-1">
                  <span>{isRet ? "Net Credit Deducted:" : isMixed ? "Net Payable Amount:" : "Total Amount:"}</span>
                  <span className={cn("text-base tabular-nums", isRet ? "text-amber-700" : "text-blue-600")}>
                    {(viewingSlipDetails.totalAmount || 0) < 0 ? `-₹${absTotal.toLocaleString("en-IN")}` : `₹${absTotal.toLocaleString("en-IN")}`}
                  </span>
                </div>

                <div className="space-y-2 pt-2">
                  <div>
                    <select
                      value={printPaperSize}
                      onChange={(e) => handleSelectPaperSize(e.target.value as PrintPaperSize)}
                      aria-label="Select print paper or thermal roll size"
                      className="w-full h-9 pl-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100/80 text-xs font-bold text-[#0F172A] focus:outline-none cursor-pointer transition-colors"
                    >
                      {(["Sheet Printers", "80mm Thermal Rolls", "57mm Thermal Rolls"] as PrintPaperGroup[]).map((group) => (
                        <optgroup key={group} label={group}>
                          {PRINT_PAPER_SIZES.filter((p) => p.group === group).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => handlePrintSlip(viewingSlipDetails)}
                      className="py-2.5 rounded-xl text-xs font-extrabold bg-[#0F172A] hover:bg-slate-800 text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Printer size={13.5} />
                      <span>Print</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(viewingSlipDetails)}
                      className={cn(
                        "py-2.5 rounded-xl text-xs font-extrabold text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-xs",
                        isRet ? "bg-amber-600 hover:bg-amber-700" : "bg-blue-600 hover:bg-blue-700"
                      )}
                    >
                      <Download size={13.5} />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendWhatsApp(viewingSlipDetails)}
                      className="py-2.5 rounded-xl text-xs font-extrabold bg-[#16A34A] hover:bg-[#15803D] text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Send size={13.5} />
                      <span>WhatsApp</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })(), document.body)}

      {/* ==================================================== */}
      {/* ADD CAFÉ MODAL (WITH 10-DIGIT INDIA PHONE VALIDATION) */}
      {/* ==================================================== */}
      {isMounted && isAddStoreOpen && createPortal((
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddStoreOpen(false);
          }}
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 backdrop-blur-xs animate-in fade-in"
        >
          <div className="flex min-h-screen items-center justify-center p-4 text-center sm:p-6">
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-sm transform rounded-3xl bg-white p-5 sm:p-6 text-left shadow-2xl transition-all border border-slate-200 space-y-4 my-8 animate-in zoom-in-95"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="font-extrabold text-base text-[#0F172A]">New Client / Store</h3>
                <button
                  type="button"
                  onClick={() => setIsAddStoreOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 flex items-center justify-center transition-all cursor-pointer"
                  title="Close"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveNewStore} className="space-y-3.5">
                <div>
                  <label className="text-xs font-bold text-[#0F172A] block mb-1">Client / Store Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Metro Retail or Corner Hub"
                    value={newStoreName}
                    onChange={(e) => setNewStoreName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 capitalize"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A]">WhatsApp Mobile Number *</label>
                    <span className={cn(
                      "text-[10px] font-bold font-mono px-1.5 py-0.5 rounded",
                      newStorePhone.length === 10 ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"
                    )}>
                      {newStorePhone.length}/10 digits
                    </span>
                  </div>
                  <div className="flex items-center rounded-xl border border-slate-200 overflow-hidden focus-within:ring-2 focus-within:ring-blue-500 bg-white">
                    <div className="px-2.5 py-2 bg-slate-50 border-r border-slate-200 flex items-center gap-1 text-xs font-bold text-slate-700 shrink-0">
                      <span>🇮🇳</span>
                      <span>+91</span>
                    </div>
                    <input
                      type="tel"
                      required
                      maxLength={10}
                      inputMode="numeric"
                      placeholder="98765 43210"
                      value={newStorePhone}
                      onChange={(e) => handleStorePhoneChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-semibold text-[#0F172A] focus:outline-none"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    {newStorePhone.length === 10
                      ? "✓ Valid 10-digit Indian phone number"
                      : "Strictly 10 digits required for India (+91)"}
                  </p>
                </div>

                <div>
                  <label className="text-xs font-bold text-[#0F172A] block mb-1">Delivery Address</label>
                  <input
                    type="text"
                    placeholder="Shop address, area, city"
                    value={newStoreAddress}
                    onChange={(e) => setNewStoreAddress(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsAddStoreOpen(false)}
                    className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 transition cursor-pointer shadow-xs"
                  >
                    Save Client / Store
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ), document.body)}

      <WhatsAppSlipModal
        open={waModalState.open}
        onClose={() => setWaModalState((prev) => ({ ...prev, open: false }))}
        title={waModalState.title}
        recipientName={waModalState.recipientName}
        initialPhone={waModalState.phone}
        initialMessage={waModalState.message}
        defaultCountryCode={resolveStoreWhatsAppConfig(business).default_country_code}
        reasonHint={waModalState.reasonHint}
      />
    </div>
  );
}
