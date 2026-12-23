"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { supabaseClient } from "@/lib/supabaseClient";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import { SmartImportTriggerButton } from "@/components/smart-import/SmartImportTriggerButton";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/utils/cn";
import { generateBillPdf, BillPdfData } from "@/lib/utils/billPdf";
import { numberToIndianRupeesWords } from "@/lib/utils/numberToWords";
import { ImageCropperModal } from "@/components/ui/ImageCropperModal";
import { useUser } from "@/lib/hooks/useUser";
import { useProfile } from "@/lib/hooks/useProfile";
import { DatePicker, parseFlexibleDate } from "@/components/ui/DatePicker";
import { format, addDays, startOfMonth, endOfMonth } from "date-fns";
import {
  FileText, Plus, Search, Download, Edit2, Copy, CheckCircle2,
  Trash2, ArrowLeft, Building2, Store, Phone,
  Percent, ShieldCheck, Check, X, Save, Upload, Crop,
  CreditCard, ChevronUp, ChevronDown, ShieldAlert, Loader2, UserCheck, Users,
  Tag, Receipt, PlusCircle, Sparkles, ArrowRightLeft, TrendingUp, BarChart3,
  PieChart, Coins, Award, ExternalLink, Calendar, HelpCircle, PackageCheck, Boxes, QrCode
} from "lucide-react";
import { SyncStatusBadge } from "@/components/offline/SyncStatusBadge";
import {
  STORES,
  getItemsByTenant,
  putItem,
  deleteItem as idbDeleteItem,
  LocalInvoice,
  LocalCustomer,
} from "@/lib/offline/db";
import { enqueueSyncOperation } from "@/lib/offline/syncEngine";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import { extractQrFromImage } from "@/lib/utils/qrExtractor";

export type InvoiceRow = {
  id: string;
  name: string;
  qty: number;
  unit: string;
  rate: number;
  amount: number;
};

export type SavedCustomer = {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  gstin?: string;
};

export type CustomAdjustment = {
  id: string;
  key?: "discount" | "tds" | "custom";
  label: string;
  amount: number;
  type: "deduction" | "addition";
};

export type SavedInvoice = {
  id: string;
  invoiceNumber: string;
  title: string;
  date: string;
  dueDate: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerGstin: string;
  items: InvoiceRow[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  tdsAmount: number;
  discountAmount: number;
  additionalCharges: number;
  adjustments?: CustomAdjustment[];
  totalAmount: number;
  status: "paid" | "unpaid";
  paymentMode: string;
  source?: string;
  notes?: string;
  bankDetails?: { bankName: string; accountNo: string; ifsc: string; branch: string };
  upiDetails?: { upiId: string; payeeName: string; qrUrl?: string };
  createdAt: string;
};

const DEFAULT_UNITS = ["Unit", "Cups", "Pcs", "Kg", "Grams", "Boxes", "Litre", "Plate", "Sets"];

const DEFAULT_INVOICE_CATALOG: { id: string; name: string; price: number }[] = [
  { id: "c1", name: "Plain Tea", price: 13 },
  { id: "c2", name: "Coffee", price: 18 },
  { id: "c3", name: "Milk", price: 15 },
  { id: "c4", name: "Black coffee", price: 10 },
  { id: "c5", name: "Lemon tea", price: 15 },
  { id: "c6", name: "Green tea bag", price: 7 },
  { id: "c7", name: "BFT Plain (Small)", price: 10 },
  { id: "c8", name: "Lemon", price: 3 },
  { id: "c9", name: "B Sugar", price: 5 },
  { id: "c10", name: "Special Dum Chai", price: 25 },
  { id: "c11", name: "Masala Ginger Tea", price: 30 },
];

const INITIAL_DEFAULT_CUSTOMERS: SavedCustomer[] = [
  {
    id: "cust-1",
    name: "Protechsoft Technologies Pvt Ltd",
    address: "PACIFICA TECH PARK, Survey No.76, No.23, 2nd Floor, Block-1, Module No.2E, Core-3, Rajiv Gandhi Salai (OMR), Navalur, Chennai, Tamil Nadu, India - 600130",
    phone: "+91 98765 43210",
    gstin: "33AAAAA0000A1Z5",
  },
  {
    id: "cust-2",
    name: "TCS Siruseri Campus",
    address: "SIPCOT IT Park, Siruseri, Chennai, Tamil Nadu - 603103",
    phone: "+91 98400 12345",
    gstin: "33AAACT1234F1Z8",
  },
  {
    id: "cust-3",
    name: "Cognizant Technology Solutions",
    address: "DLF Cybercity, Manapakkam, Chennai, Tamil Nadu - 600089",
    phone: "+91 98401 98765",
    gstin: "33AAACC5678K1Z2",
  }
];

export default function InvoicesPage() {
  const { user, loading: userLoading } = useUser();
  const { flags, loading: profileLoading } = useProfile();
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const { confirm } = useConfirm();

  // Mode: "list" (history view) or "builder" (editor view)
  const [view, setView] = useState<"list" | "builder">("list");
  // Sub-tabs in List View: "invoices" | "analytics" | "profit"
  const [listTab, setListTab] = useState<"invoices" | "analytics" | "profit">("invoices");
  const [expandedStoreKey, setExpandedStoreKey] = useState<string | null>(null);
  const [profitPeriod, setProfitPeriod] = useState<"month" | "all">("month");
  const [expensesTotal, setExpensesTotal] = useState<number>(0);
  const [salariesTotal, setSalariesTotal] = useState<number>(0);
  const [loadingProfitData, setLoadingProfitData] = useState<boolean>(false);

  // Invoices list state
  const [invoices, setInvoices] = useState<SavedInvoice[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "unpaid">("all");
  const [loading, setLoading] = useState(true);

  // Saved Customers Directory
  const [savedCustomers, setSavedCustomers] = useState<SavedCustomer[]>(INITIAL_DEFAULT_CUSTOMERS);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");

  // Shop Products catalog for dropdown autocomplete
  const [catalog, setCatalog] = useState<{ id: string; name: string; price: number }[]>([]);
  const [openCatalogRowId, setOpenCatalogRowId] = useState<string | null>(null);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [newCatalogName, setNewCatalogName] = useState("");
  const [newCatalogPrice, setNewCatalogPrice] = useState("");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [openUnitRowId, setOpenUnitRowId] = useState<string | null>(null);
  const [openCustomerDropdown, setOpenCustomerDropdown] = useState(false);
  const [openStatusDropdown, setOpenStatusDropdown] = useState(false);
  const [openGstDropdown, setOpenGstDropdown] = useState(false);

  // Builder Form State
  const [currentInvoiceId, setCurrentInvoiceId] = useState<string | null>(null);
  const [invoiceTitle, setInvoiceTitle] = useState("INVOICE AUG 2026");
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState("A00018");
  const [invoiceDate, setInvoiceDate] = useState(() => format(new Date(), "MMM dd, yyyy"));
  const [dueDate, setDueDate] = useState(() => format(addDays(new Date(), 15), "MMM dd, yyyy"));

  // Billed By & Billed To
  const [billedByName, setBilledByName] = useState("");
  const [billedByAddress, setBilledByAddress] = useState("");
  const [billedByPhone, setBilledByPhone] = useState("");
  const [billedByGstin, setBilledByGstin] = useState("");
  const [isEditingBilledBy, setIsEditingBilledBy] = useState(false);

  const [billedToName, setBilledToName] = useState("Protechsoft Technologies Pvt Ltd");
  const [billedToAddress, setBilledToAddress] = useState("PACIFICA TECH PARK, Survey No.76, No.23, 2nd Floor, Block-1, Module No.2E, Core-3, Rajiv Gandhi Salai (OMR), Navalur, Chennai, Tamil Nadu, India - 600130");
  const [billedToPhone, setBilledToPhone] = useState("+91 98765 43210");
  const [billedToGstin, setBilledToGstin] = useState("33AAAAA0000A1Z5");
  const [isEditingBilledTo, setIsEditingBilledTo] = useState(false);

  // Logo & Signature
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [signatureUrl, setSignatureUrl] = useState("/default-signature.svg");

  // Items
  const [items, setItems] = useState<InvoiceRow[]>([
    { id: "row-1", name: "Plain Tea", qty: 1920, unit: "Unit", rate: 13, amount: 24960 },
    { id: "row-2", name: "Coffee", qty: 1250, unit: "Unit", rate: 18, amount: 22500 },
    { id: "row-3", name: "Milk", qty: 458, unit: "Unit", rate: 15, amount: 6870 },
    { id: "row-4", name: "Black coffee", qty: 245, unit: "Unit", rate: 10, amount: 2450 },
    { id: "row-5", name: "Lemon tea", qty: 195, unit: "Unit", rate: 15, amount: 2925 },
    { id: "row-6", name: "Green tea bag", qty: 100, unit: "Unit", rate: 7, amount: 700 },
    { id: "row-7", name: "BFT Plain (Small)", qty: 1, unit: "Unit", rate: 10, amount: 10 },
    { id: "row-8", name: "Lemon", qty: 14, unit: "Unit", rate: 3, amount: 42 },
    { id: "row-9", name: "B Sugar", qty: 14, unit: "Unit", rate: 5, amount: 70 },
  ]);

  // Tax & Custom Adjustments (TDS, Discount, Custom text additions/deductions)
  const [enableGst, setEnableGst] = useState(false);
  const [taxRate, setTaxRate] = useState(5);

  const [adjustments, setAdjustments] = useState<CustomAdjustment[]>([]);

  const [invoiceStatus, setInvoiceStatus] = useState<"paid" | "unpaid">("paid");
  const [isSaving, setIsSaving] = useState(false);

  // Bank & UPI details
  const [bankDetails, setBankDetails] = useState({ bankName: "", accountNo: "", ifsc: "", branch: "" });
  const [showBankDetails, setShowBankDetails] = useState(false);
  const [upiDetails, setUpiDetails] = useState<{ upiId: string; payeeName: string; qrUrl?: string }>({ upiId: "", payeeName: "", qrUrl: "" });
  const [showUpiDetails, setShowUpiDetails] = useState(false);

  // Cropper Modal
  const [cropperState, setCropperState] = useState<{
    isOpen: boolean;
    imageSrc: string;
    cropType: "logo" | "signature" | "upi_qr";
    aspectRatio: number;
    title: string;
    minSize: number;
  }>({
    isOpen: false,
    imageSrc: "",
    cropType: "logo",
    aspectRatio: 1,
    title: "Crop Shop Logo",
    minSize: 60,
  });

  // 1. Initial Load: Invoices from Supabase & Cloud API + Catalog + Customers
  useEffect(() => {
    if (!business?.id || business.id === "default") {
      setLoading(false);
      return;
    }
    const bizId = business.id;

    // Load saved customers from local cache first
    let localCachedCustomers: SavedCustomer[] = INITIAL_DEFAULT_CUSTOMERS;
    try {
      const storedCusts = localStorage.getItem(`bftone_customers_${bizId}`);
      if (storedCusts) {
        const parsed = JSON.parse(storedCusts);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localCachedCustomers = parsed;
          setSavedCustomers(parsed);
        }
      }
    } catch {}

    // Helper: merge customers by lowercase trimmed name, preferring non-empty details
    const mergeCustomers = (lists: SavedCustomer[][]): SavedCustomer[] => {
      const byName = new Map<string, SavedCustomer>();
      for (const list of lists) {
        for (const c of list) {
          const name = (c.name || "").trim();
          if (!name) continue;
          const key = name.toLowerCase();
          const prev = byName.get(key);
          if (!prev) {
            byName.set(key, {
              id: c.id || crypto.randomUUID(),
              name,
              address: (c.address || "").trim(),
              phone: (c.phone || "").trim(),
              gstin: (c.gstin || "").trim(),
            });
          } else {
            byName.set(key, {
              id: prev.id || c.id || crypto.randomUUID(),
              name: prev.name,
              address: prev.address || (c.address || "").trim(),
              phone: prev.phone || (c.phone || "").trim(),
              gstin: prev.gstin || (c.gstin || "").trim(),
            });
          }
        }
      }
      return Array.from(byName.values());
    };

    // Helper to normalize invoices strictly for corporate tax invoices
    const normalizeInvoiceItem = (inv: any): SavedInvoice => {
      const rawTotal = Number(inv.total_amount ?? inv.totalAmount ?? 0);
      const rawPaid = Number(inv.paid_amount ?? inv.paidAmount ?? 0);
      const rawDue = Number(inv.balance_due ?? inv.balanceDue ?? (rawTotal - rawPaid));
      const s = String(inv.status || "").toLowerCase();
      const isPaid = s === "paid" || (rawTotal > 0 && rawDue <= 0);

      return {
        id: inv.id || `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        invoiceNumber: inv.invoice_number || inv.invoiceNumber || inv.slip_number || "INV-001",
        title: inv.title || "TAX INVOICE",
        date: inv.date || inv.invoice_date || (inv.created_at ? inv.created_at.split("T")[0] : new Date().toISOString().split("T")[0]),
        dueDate: inv.due_date || inv.dueDate || "",
        customerName: inv.customer_name || inv.customerName || "Corporate Client",
        customerPhone: inv.customer_phone || inv.customerPhone || "",
        customerAddress: inv.customer_address || inv.customerAddress || "",
        customerGstin: inv.customer_gstin || inv.customerGstin || "",
        items: Array.isArray(inv.items) ? inv.items : [],
        subtotal: Number(inv.subtotal ?? inv.total_amount ?? inv.totalAmount ?? 0),
        taxRate: Number(inv.tax_rate || inv.taxRate || 0),
        taxAmount: Number(inv.tax_amount || inv.taxAmount || 0),
        tdsAmount: Number(inv.tds_amount || inv.tdsAmount || 0),
        discountAmount: Number(inv.discount_amount || inv.discountAmount || 0),
        additionalCharges: Number(inv.additional_charges || inv.additionalCharges || 0),
        adjustments: inv.adjustments || [],
        totalAmount: rawTotal,
        status: isPaid ? "paid" : "unpaid",
        paymentMode: inv.payment_mode || inv.paymentMode || "UPI",
        source: inv.source || "corporate",
        bankDetails: inv.bank_details || inv.bankDetails,
        upiDetails: inv.upi_details || inv.upiDetails,
        createdAt: inv.created_at || inv.createdAt || new Date().toISOString(),
      };
    };

    // Load from local storage cache immediately (strictly isolated for corporate invoices)
    let localCachedInvoices: SavedInvoice[] = [];
    try {
      const rawPos = localStorage.getItem(`bftone_pos_invoices_${bizId}`);
      if (rawPos) {
        const list = JSON.parse(rawPos);
        if (Array.isArray(list)) {
          localCachedInvoices = list.map(normalizeInvoiceItem);
          setInvoices(localCachedInvoices);
        }
      }
    } catch {}

    // Asynchronously fetch authoritative cloud corporate invoices from Supabase
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/invoices?business_id=${bizId}&source=corporate`, { headers });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.invoices)) {
            const mappedCloud = data.invoices.map(normalizeInvoiceItem);
            
            // Intelligent Cache Merge: Never wipe out locally created invoices that haven't synced yet
            const cloudIds = new Set(mappedCloud.map((inv: SavedInvoice) => inv.id));
            const unsyncedLocal = localCachedInvoices.filter((loc: SavedInvoice) => !cloudIds.has(loc.id));
            const finalMerged = [...unsyncedLocal, ...mappedCloud];

            setInvoices(finalMerged);
            localStorage.setItem(`bftone_pos_invoices_${bizId}`, JSON.stringify(finalMerged));

            // Derive clients from billed invoices + cloud external_contacts so the directory never misses clients
            const invoiceDerivedCustomers: SavedCustomer[] = finalMerged
              .filter(inv => inv.customerName && inv.customerName.trim().toLowerCase() !== "corporate client")
              .map(inv => ({
                id: crypto.randomUUID(),
                name: inv.customerName.trim(),
                address: inv.customerAddress || "",
                phone: inv.customerPhone || "",
                gstin: inv.customerGstin || "",
              }));

            let cloudCustomers: SavedCustomer[] = [];
            try {
              const { data: extContacts } = await supabaseClient
                .from("external_contacts")
                .select("*")
                .eq("business_id", bizId);
              if (Array.isArray(extContacts)) {
                cloudCustomers = extContacts
                  .filter((c: any) => {
                    const r = (c.role || "").trim().toLowerCase();
                    return r === "customer" || r === "client" || r === "";
                  })
                  .map((c: any) => ({
                    id: c.id,
                    name: c.name || "",
                    address: c.address || "",
                    phone: c.phone || "",
                    gstin: c.gstin || "",
                  }));
              }
            } catch {}

            const mergedCustomers = mergeCustomers([
              localCachedCustomers,
              cloudCustomers,
              invoiceDerivedCustomers,
            ]);
            setSavedCustomers(mergedCustomers);
            try {
              localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(mergedCustomers));
            } catch {}

            // If there were unsynced local invoices, eagerly push them to cloud
            if (unsyncedLocal.length > 0) {
              for (const pending of unsyncedLocal) {
                fetch("/api/invoices", {
                  method: "POST",
                  headers: { ...headers, "Content-Type": "application/json" },
                  body: JSON.stringify({ ...pending, source: "corporate", business_id: bizId }),
                }).catch(() => {});
              }
            }
          }
        }
      } catch (e) {
        console.warn("Failed to fetch cloud invoices, using cache:", e);
      }
    })();

    // Load Store Profile Branding
    if (business) {
      setBilledByName(business.name || "");
      setLogoUrl(business.logo_url || null);
      setSignatureUrl((business as any)?.signature_url || "/default-signature.svg");
      setBilledByAddress((business as any)?.address || "");
      setBilledByPhone((business as any)?.phone || "");
      setBilledByGstin((business as any)?.gstin || "");
    }

    // Fetch Invoice Generator product catalog (localStorage override -> Supabase products -> default list)
    (async () => {
      try {
        const storedCatalog = localStorage.getItem(`bftone_invoice_catalog_${bizId}`);
        if (storedCatalog) {
          const parsed = JSON.parse(storedCatalog);
          if (Array.isArray(parsed)) {
            setCatalog(parsed);
            setLoading(false);
            return;
          }
        }
      } catch {}

      try {
        let query = supabaseClient.from("products").select("id, name, price_cents").eq("active", true).eq("business_id", bizId).order("name");
        const { data: prods } = await query;
        if (prods && prods.length > 0) {
          setCatalog(prods.map(p => ({ id: p.id, name: p.name, price: p.price_cents / 100 })));
        } else {
          setCatalog(DEFAULT_INVOICE_CATALOG);
        }
      } catch {
        setCatalog(DEFAULT_INVOICE_CATALOG);
      }
      setLoading(false);
    })();
  }, [business?.id]);

  function persistCatalog(next: { id: string; name: string; price: number }[]) {
    setCatalog(next);
    const bizId = business?.id || "default";
    try {
      localStorage.setItem(`bftone_invoice_catalog_${bizId}`, JSON.stringify(next));
    } catch {}
  }

  function handleAddCatalogItem(rawName: string, rawPrice: number) {
    const trimmed = rawName.trim();
    if (!trimmed) {
      toast({ title: "Item Name Required", description: "Please enter a product name.", variant: "error" });
      return false;
    }
    const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
    const existingIdx = catalog.findIndex(c => c.name.toLowerCase() === trimmed.toLowerCase());
    if (existingIdx >= 0) {
      const updated = catalog.map((c, i) => (i === existingIdx ? { ...c, price } : c));
      persistCatalog(updated);
      toast({ title: "Catalog Item Updated", description: `${trimmed} rate updated to ₹${price}`, variant: "success" });
      return true;
    }
    const next = [
      { id: `inv_cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: trimmed, price },
      ...catalog,
    ];
    persistCatalog(next);
    toast({ title: "Added to Invoice Catalog", description: `${trimmed} (₹${price}) is now in your dropdown.`, variant: "success" });
    return true;
  }

  function handleRemoveCatalogItem(id: string) {
    const target = catalog.find(c => c.id === id);
    const next = catalog.filter(c => c.id !== id);
    persistCatalog(next);
    if (target) {
      toast({ title: "Removed from Catalog", description: `${target.name} removed from Invoice Generator dropdown.`, variant: "info" });
    }
  }

  async function handleResetCatalog() {
    const bizId = business?.id || "default";
    try {
      localStorage.removeItem(`bftone_invoice_catalog_${bizId}`);
    } catch {}
    try {
      const { data: prods } = await supabaseClient
        .from("products")
        .select("id, name, price_cents")
        .eq("active", true)
        .eq("business_id", bizId)
        .order("name");
      if (prods && prods.length > 0) {
        setCatalog(prods.map(p => ({ id: p.id, name: p.name, price: p.price_cents / 100 })));
      } else {
        setCatalog(DEFAULT_INVOICE_CATALOG);
      }
    } catch {
      setCatalog(DEFAULT_INVOICE_CATALOG);
    }
    toast({ title: "Catalog Reset", description: "Restored default Invoice Generator items.", variant: "info" });
  }

  // Persist Invoices (Offline-First IndexedDB + Sync Queue + Cloud API)
  async function persistInvoices(updated: SavedInvoice[]) {
    setInvoices(updated);
    const bizId = business?.id || "default";
    try {
      localStorage.setItem(`bftone_pos_invoices_${bizId}`, JSON.stringify(updated));
    } catch {}

    // Push to authoritative Supabase cloud API only when online
    if (typeof navigator === "undefined" || navigator.onLine) {
      try {
        const headers = await getAuthHeaders({ "Content-Type": "application/json" });
        for (const inv of updated) {
          await fetch("/api/invoices", {
            method: "POST",
            headers,
            body: JSON.stringify({
              ...inv,
              source: "corporate",
              business_id: bizId,
            }),
          }).catch((err) => {
            console.warn("Direct invoice cloud push warning:", err);
          });
        }
      } catch (apiErr) {
        console.warn("Direct cloud persist failed, queued for background sync:", apiErr);
      }
    }

    // Save to IndexedDB & queue sync mutations
    updated.forEach((inv) => {
      const dbInv: LocalInvoice = {
        id: inv.id,
        business_id: bizId,
        invoice_number: inv.invoiceNumber,
        title: inv.title,
        invoice_date: inv.date,
        due_date: inv.dueDate,
        customer_name: inv.customerName,
        customer_phone: inv.customerPhone,
        customer_address: inv.customerAddress,
        customer_gstin: inv.customerGstin,
        items: inv.items,
        subtotal_cents: Math.round(inv.subtotal * 100),
        tax_rate: inv.taxRate,
        tax_cents: Math.round(inv.taxAmount * 100),
        tds_cents: Math.round(inv.tdsAmount * 100),
        discount_cents: Math.round(inv.discountAmount * 100),
        additional_cents: Math.round(inv.additionalCharges * 100),
        total_cents: Math.round(inv.totalAmount * 100),
        status: inv.status,
        payment_mode: inv.paymentMode,
        notes: inv.notes,
        bank_details: inv.bankDetails,
        upi_details: inv.upiDetails,
        created_at: inv.createdAt,
      };

      putItem<LocalInvoice>(STORES.invoices, dbInv).catch(() => {});

      enqueueSyncOperation({
        businessId: bizId,
        tableName: "invoices",
        action: "INSERT",
        payload: {
          id: dbInv.id,
          business_id: dbInv.business_id,
          invoice_number: dbInv.invoice_number,
          title: dbInv.title,
          invoice_date: dbInv.invoice_date,
          due_date: dbInv.due_date,
          customer_name: dbInv.customer_name,
          customer_phone: dbInv.customer_phone,
          customer_address: dbInv.customer_address,
          customer_gstin: dbInv.customer_gstin,
          items: dbInv.items,
          subtotal_cents: dbInv.subtotal_cents,
          tax_rate: dbInv.tax_rate,
          tax_cents: dbInv.tax_cents,
          tds_cents: dbInv.tds_cents,
          discount_cents: dbInv.discount_cents,
          additional_cents: dbInv.additional_cents,
          total_cents: dbInv.total_cents,
          status: dbInv.status,
          payment_mode: dbInv.payment_mode,
          notes: dbInv.notes,
          bank_details: dbInv.bank_details,
          upi_details: dbInv.upi_details,
          created_at: dbInv.created_at,
        },
        customId: dbInv.id,
      }).catch(() => {});
    });
  }

  // Persist & Save Customer (Direct Supabase upsert + Offline-First IndexedDB & Sync Queue)
  async function saveCustomerToDirectory(name: string, address: string, phone: string, gstin: string, editId?: string) {
    if (!name.trim()) return;
    const bizId = business?.id || "default";
    const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    const matchById = editId && editId !== "__new__" && editId !== "__custom__"
      ? savedCustomers.findIndex(c => c.id === editId)
      : -1;
    const existingIndex = matchById >= 0
      ? matchById
      : savedCustomers.findIndex(c => c.name.toLowerCase().trim() === name.toLowerCase().trim());

    let nextList: SavedCustomer[];
    let targetCust: SavedCustomer;

    if (existingIndex >= 0) {
      const existing = savedCustomers[existingIndex];
      targetCust = {
        ...existing,
        id: isUuid(existing.id) ? existing.id : crypto.randomUUID(),
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        gstin: gstin.trim(),
      };
      nextList = savedCustomers.map((c, i) => i === existingIndex ? targetCust : c);
    } else {
      targetCust = {
        id: crypto.randomUUID(),
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        gstin: gstin.trim(),
      };
      nextList = [targetCust, ...savedCustomers];
    }

    setSavedCustomers(nextList);
    setSelectedCustomerId(targetCust.id);
    try {
      localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(nextList));
    } catch {}

    const localCust: LocalCustomer = {
      id: targetCust.id,
      business_id: bizId,
      name: targetCust.name,
      address: targetCust.address,
      phone: targetCust.phone,
      gstin: targetCust.gstin,
      role: "Customer",
      updated_at: new Date().toISOString(),
    };
    putItem<LocalCustomer>(STORES.customers, localCust).catch(() => {});

    const coreSupaPayload = {
      id: localCust.id,
      business_id: localCust.business_id,
      name: localCust.name,
      phone: localCust.phone,
      role: localCust.role,
    };

    const fullSupaPayload = {
      ...coreSupaPayload,
      address: localCust.address,
      gstin: localCust.gstin,
    };

    const isRealBiz = bizId !== "default" && isUuid(bizId);
    if (isRealBiz && (typeof navigator === "undefined" || navigator.onLine)) {
      const { error } = await supabaseClient
        .from("external_contacts")
        .upsert(fullSupaPayload, { onConflict: "id" });
      if (!error) return;

      // Fallback when external_contacts doesn't have address/gstin columns yet
      if (error.code === "PGRST204" || error.code === "42703" || /column.*schema cache/i.test(error.message)) {
        const { error: coreErr } = await supabaseClient
          .from("external_contacts")
          .upsert(coreSupaPayload, { onConflict: "id" });
        if (!coreErr) return;
        console.warn("Direct Supabase core client upsert failed, queueing offline:", coreErr.message);
      } else {
        console.warn("Direct Supabase client upsert failed, queueing offline:", error.message);
      }
    }

    enqueueSyncOperation({
      businessId: bizId,
      tableName: "external_contacts",
      action: existingIndex >= 0 ? "UPDATE" : "INSERT",
      payload: coreSupaPayload,
      customId: localCust.id,
    }).catch(() => {});
  }

  // Delete Customer from Supabase, IndexedDB, and Local Directory
  async function deleteCustomerFromDirectory(cust: SavedCustomer) {
    const ok = await confirm({
      title: "Delete Client",
      description: `Remove "${cust.name}" from your saved client directory? Existing invoices will not be deleted.`,
      confirmLabel: "Delete Client",
      variant: "danger",
    });
    if (!ok) return;

    const bizId = business?.id || "default";
    const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const nextList = savedCustomers.filter(c => c.id !== cust.id);
    setSavedCustomers(nextList);
    try {
      localStorage.setItem(`bftone_customers_${bizId}`, JSON.stringify(nextList));
    } catch {}
    idbDeleteItem(STORES.customers, cust.id).catch(() => {});

    if (selectedCustomerId === cust.id) {
      setSelectedCustomerId("");
      setBilledToName("");
      setBilledToAddress("");
      setBilledToPhone("");
      setBilledToGstin("");
      setIsEditingBilledTo(false);
    }

    const isRealBiz = bizId !== "default" && isUuid(bizId);
    if (isRealBiz && isUuid(cust.id)) {
      if (typeof navigator === "undefined" || navigator.onLine) {
        const { error } = await supabaseClient
          .from("external_contacts")
          .delete()
          .eq("id", cust.id)
          .eq("business_id", bizId);
        if (!error) {
          toast({ title: "Client Deleted", description: `${cust.name} removed from Supabase.`, variant: "success" });
          return;
        }
        console.warn("Direct Supabase client delete failed, queueing offline:", error.message);
      }
      enqueueSyncOperation({
        businessId: bizId,
        tableName: "external_contacts",
        action: "DELETE",
        payload: { id: cust.id, business_id: bizId },
        customId: cust.id,
      }).catch(() => {});
    }

    toast({ title: "Client Deleted", description: `${cust.name} removed from directory.`, variant: "success" });
  }

  // Live Subtotal & Total Calculations
  const totalDeductions = useMemo(() => {
    return adjustments.filter(a => a.type === "deduction").reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
  }, [adjustments]);

  const totalAdditions = useMemo(() => {
    return adjustments.filter(a => a.type === "addition").reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
  }, [adjustments]);

  const calculatedSubtotal = useMemo(() => {
    return items.reduce((sum, it) => sum + (it.qty * it.rate), 0);
  }, [items]);

  const calculatedTax = useMemo(() => {
    return enableGst ? (calculatedSubtotal * (taxRate / 100)) : 0;
  }, [calculatedSubtotal, enableGst, taxRate]);

  const calculatedGrandTotal = useMemo(() => {
    return Math.max(0, calculatedSubtotal + calculatedTax - totalDeductions + totalAdditions);
  }, [calculatedSubtotal, calculatedTax, totalDeductions, totalAdditions]);

  const totalInWords = useMemo(() => {
    return numberToIndianRupeesWords(calculatedGrandTotal);
  }, [calculatedGrandTotal]);

  // Adjustments Helpers
  function addAdjustment(label: string, amount: number, key: "discount" | "tds" | "custom" = "custom", type: "deduction" | "addition" = "deduction") {
    const newAdj: CustomAdjustment = {
      id: `adj-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      key,
      label,
      amount,
      type,
    };
    setAdjustments(prev => [...prev, newAdj]);
  }

  function updateAdjustment(id: string, field: "label" | "amount" | "type", value: any) {
    setAdjustments(prev => prev.map(a => a.id === id ? { ...a, [field]: value } : a));
  }

  function removeAdjustment(id: string) {
    setAdjustments(prev => prev.filter(a => a.id !== id));
  }

  // Handle Item Row Updates with Auto-Rate Population
  function updateRow(id: string, field: keyof InvoiceRow, value: any) {
    setItems(prev => prev.map(row => {
      if (row.id !== id) return row;
      const updated = { ...row, [field]: value };
      
      // If user typed product name, check if price exists in catalog
      if (field === "name") {
        const match = catalog.find(c => c.name.toLowerCase() === String(value).toLowerCase());
        if (match) {
          updated.rate = match.price;
          updated.amount = updated.qty * match.price;
          return updated;
        }
      }

      if (field === "qty" || field === "rate") {
        const q = field === "qty" ? (value === "" || value === null || value === undefined ? 0 : Math.max(0, Number(value) || 0)) : row.qty;
        const r = field === "rate" ? Math.max(0, Number(value) || 0) : row.rate;
        updated.amount = q * r;
      }
      return updated;
    }));
  }

  // Select Item from Autocomplete / Catalog (instantly sets Name and Rate)
  function handleSelectCatalogItem(rowId: string, itemName: string, customPrice?: number) {
    const match = catalog.find(c => c.name.toLowerCase() === itemName.toLowerCase());
    const price = customPrice !== undefined ? customPrice : (match ? match.price : 0);
    setItems(prev => prev.map(row => {
      if (row.id !== rowId) return row;
      const finalRate = price > 0 ? price : row.rate;
      return {
        ...row,
        name: itemName,
        rate: finalRate,
        amount: row.qty * finalRate
      };
    }));
  }

  // Add Row
  function addNewRow() {
    const newId = `row-${Date.now()}`;
    setItems(prev => [
      ...prev,
      { id: newId, name: "", qty: 1, unit: "Unit", rate: 0, amount: 0 }
    ]);
  }

  // Move Row
  function moveRow(idx: number, direction: "up" | "down") {
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= items.length) return;
    const next = [...items];
    const temp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = temp;
    setItems(next);
  }

  // Remove Row
  function removeRow(id: string) {
    if (items.length <= 1) {
      toast({ title: "Cannot delete", description: "Invoice must have at least 1 item", variant: "error" });
      return;
    }
    setItems(prev => prev.filter(r => r.id !== id));
  }

  // Open New Invoice Builder
  function handleCreateNewInvoice() {
    const now = new Date();
    const monthYear = `INVOICE ${now.toLocaleDateString("en-US", { month: "short", year: "numeric" }).toUpperCase()}`;
    const nextNum = `A${String(invoices.length + 18).padStart(5, "0")}`;

    setCurrentInvoiceId(null);
    setInvoiceTitle(monthYear);
    setInvoiceNumber(nextNum);
    setInvoiceDate(format(now, "MMM dd, yyyy"));
    setDueDate(format(addDays(now, 15), "MMM dd, yyyy"));
    
    // Auto-fill from first saved customer if available
    if (savedCustomers.length > 0) {
      const first = savedCustomers[0];
      setSelectedCustomerId(first.id);
      setBilledToName(first.name);
      setBilledToAddress(first.address || "");
      setBilledToPhone(first.phone || "");
      setBilledToGstin(first.gstin || "");
    } else {
      setSelectedCustomerId("");
      setBilledToName("");
      setBilledToAddress("");
      setBilledToPhone("");
      setBilledToGstin("");
    }

    setItems([
      { id: "row-1", name: "", qty: 1, unit: "Unit", rate: 0, amount: 0 }
    ]);
    setAdjustments([]);
    setEnableGst(false);
    setInvoiceStatus("unpaid");
    setShowUpiDetails(false);
    setUpiDetails({
      upiId: business?.upi_id || "",
      payeeName: billedByName || business?.name || "",
      qrUrl: business?.upi_qr_url || "",
    });
    setView("builder");
  }

  // Open Existing Invoice for Edit
  function handleEditInvoice(inv: SavedInvoice) {
    setCurrentInvoiceId(inv.id);
    setInvoiceTitle(inv.title);
    setInvoiceNumber(inv.invoiceNumber);
    setInvoiceDate(inv.date);
    setDueDate(inv.dueDate);
    setBilledToName(inv.customerName);
    setBilledToAddress(inv.customerAddress);
    setBilledToPhone(inv.customerPhone);
    setBilledToGstin(inv.customerGstin);
    
    // Match customer ID
    const match = savedCustomers.find(c => c.name.toLowerCase() === inv.customerName.toLowerCase());
    setSelectedCustomerId(match ? match.id : "__custom__");

    setItems(inv.items.map(it => ({ ...it })));
    
    // Adjustments
    if (inv.adjustments && inv.adjustments.length > 0) {
      setAdjustments(inv.adjustments);
    } else {
      const parsedAdjs: CustomAdjustment[] = [];
      if (inv.tdsAmount && inv.tdsAmount > 0) {
        parsedAdjs.push({ id: "adj-tds", label: "TDS Deduction", amount: inv.tdsAmount, type: "deduction" });
      }
      if (inv.discountAmount && inv.discountAmount > 0) {
        parsedAdjs.push({ id: "adj-disc", label: "Discount", amount: inv.discountAmount, type: "deduction" });
      }
      if (inv.additionalCharges && inv.additionalCharges > 0) {
        parsedAdjs.push({ id: "adj-extra", label: "Additional Charges", amount: inv.additionalCharges, type: "addition" });
      }
      setAdjustments(parsedAdjs);
    }

    setEnableGst((inv.taxRate || 0) > 0);
    setTaxRate(inv.taxRate || 5);
    setInvoiceStatus(inv.status);
    if (inv.bankDetails) {
      setBankDetails(inv.bankDetails);
      setShowBankDetails(true);
    }
    if (inv.upiDetails) {
      setUpiDetails({
        upiId: inv.upiDetails.upiId || "",
        payeeName: inv.upiDetails.payeeName || "",
        qrUrl: inv.upiDetails.qrUrl || "",
      });
      setShowUpiDetails(true);
    } else {
      setUpiDetails({
        upiId: business?.upi_id || "",
        payeeName: billedByName || business?.name || "",
        qrUrl: business?.upi_qr_url || "",
      });
      setShowUpiDetails(false);
    }
    setView("builder");
  }

  // Duplicate Existing Invoice
  function handleDuplicateInvoice(inv: SavedInvoice) {
    const nextNum = `A${String(invoices.length + 19).padStart(5, "0")}`;
    const duplicated: SavedInvoice = {
      ...inv,
      id: `inv-${Date.now()}`,
      invoiceNumber: nextNum,
      title: `${inv.title} (Copy)`,
      date: format(new Date(), "MMM dd, yyyy"),
      status: "unpaid",
      createdAt: new Date().toISOString(),
    };
    persistInvoices([duplicated, ...invoices]);
    toast({ title: "Invoice Duplicated! 📋", description: `Created #${nextNum}`, variant: "success" });
  }

  // Toggle Paid Status
  function toggleInvoiceStatus(id: string) {
    const updated = invoices.map(inv => {
      if (inv.id !== id) return inv;
      const nextStatus = inv.status === "paid" ? "unpaid" : "paid";
      return { ...inv, status: nextStatus as "paid" | "unpaid" };
    });
    persistInvoices(updated);
    toast({ title: "Status Updated", description: `Invoice status changed`, variant: "success" });
  }

  // Delete Invoice
  async function deleteInvoice(id: string) {
    const ok = await confirm({
      title: "Delete Invoice",
      description: "Are you sure you want to delete this invoice? This action cannot be undone.",
      confirmLabel: "Delete Invoice",
      variant: "danger",
    });
    if (!ok) return;
    const updated = invoices.filter(i => i.id !== id);
    persistInvoices(updated);
    toast({ title: "Invoice deleted", variant: "info" });
  }

  // Save Current Invoice in Builder
  async function handleSaveInvoice() {
    if (!billedToName.trim()) {
      toast({ title: "Customer Name Required", description: "Please enter or select the Billed To client name", variant: "error" });
      return;
    }

    setIsSaving(true);
    try {
      // Auto-save client to customer directory for future dropdown selection
      saveCustomerToDirectory(billedToName, billedToAddress, billedToPhone, billedToGstin);

      const payload: SavedInvoice = {
        id: currentInvoiceId || `inv-${Date.now()}`,
        invoiceNumber,
        title: invoiceTitle,
        date: invoiceDate,
        dueDate,
        customerName: billedToName.trim(),
        customerPhone: billedToPhone.trim(),
        customerAddress: billedToAddress.trim(),
        customerGstin: billedToGstin.trim(),
        items: [...items],
        subtotal: calculatedSubtotal,
        taxRate: enableGst ? taxRate : 0,
        taxAmount: calculatedTax,
        tdsAmount: totalDeductions,
        discountAmount: 0,
        additionalCharges: totalAdditions,
        adjustments: [...adjustments],
        totalAmount: calculatedGrandTotal,
        status: invoiceStatus,
        paymentMode: "UPI / Bank",
        source: "corporate",
        bankDetails: showBankDetails ? bankDetails : undefined,
        upiDetails: showUpiDetails ? upiDetails : undefined,
        createdAt: new Date().toISOString(),
      };

      let updated: SavedInvoice[];
      if (currentInvoiceId) {
        updated = invoices.map(inv => inv.id === currentInvoiceId ? payload : inv);
      } else {
        updated = [payload, ...invoices];
      }

      await persistInvoices(updated);
      toast({ title: "Invoice Saved! 💾", description: `Invoice #${invoiceNumber} stored successfully in cloud`, variant: "success" });
      setView("list");
    } catch (saveErr: any) {
      console.error("Save invoice error:", saveErr);
      toast({ title: "Save Warning", description: "Saved locally, pending cloud sync", variant: "warning" });
      setView("list");
    } finally {
      setIsSaving(false);
    }
  }

  // Generate & Download PDF
  async function handleDownloadCurrentPdf() {
    try {
      const pdfData: BillPdfData = {
        orderId: invoiceNumber,
        items: items.map(it => ({
          name: it.name,
          qty: it.qty,
          unit: it.unit,
          rate: it.rate,
          amount: it.amount,
        })),
        subtotal: calculatedSubtotal,
        taxAmount: calculatedTax,
        taxRate: enableGst ? taxRate : 0,
        customAdjustments: adjustments.map(a => ({
          label: a.label,
          amount: a.amount,
          type: a.type,
        })),
        totalAmount: calculatedGrandTotal,
        customerName: billedToName.trim() || "Client Name",
        customerPhone: billedToPhone.trim(),
        customerAddress: billedToAddress.trim(),
        customerGstin: billedToGstin.trim(),
        date: invoiceDate,
        dueDate: dueDate,
        invoiceTitle: invoiceTitle,
        businessName: billedByName,
        businessAddress: billedByAddress,
        businessPhone: billedByPhone,
        businessGstin: billedByGstin,
        bankDetails: showBankDetails ? bankDetails : undefined,
        upiDetails: showUpiDetails ? upiDetails : undefined,
        logoUrl: logoUrl || undefined,
        signatureUrl: signatureUrl || "/default-signature.svg",
        currencySymbol: "₹",
      };

      const savedName = await generateBillPdf(pdfData);
      toast({ title: "Invoice PDF Downloaded! 📄", description: `Saved as ${savedName}`, variant: "success" });
    } catch (e: any) {
      toast({ title: "PDF Export Error", description: e?.message, variant: "error" });
    }
  }

  // Filtered invoices for list view
  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      if (statusFilter !== "all" && inv.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesNum = inv.invoiceNumber.toLowerCase().includes(q);
        const matchesClient = inv.customerName.toLowerCase().includes(q);
        const matchesTitle = inv.title.toLowerCase().includes(q);
        if (!matchesNum && !matchesClient && !matchesTitle) return false;
      }
      return true;
    });
  }, [invoices, statusFilter, searchQuery]);

  // Stats
  const totalInvoicedSum = useMemo(() => invoices.reduce((sum, i) => sum + i.totalAmount, 0), [invoices]);
  const totalPaidSum = useMemo(() => invoices.filter(i => i.status === "paid").reduce((sum, i) => sum + i.totalAmount, 0), [invoices]);
  const totalUnpaidSum = useMemo(() => invoices.filter(i => i.status === "unpaid").reduce((sum, i) => sum + i.totalAmount, 0), [invoices]);

  // B2B Bridge Check
  const isBridgeEnabled = isModuleEnabled ? isModuleEnabled("b2b_bridge") : false;

  // Store & Item Analytics Calculations (Derived dynamically from in-memory invoices)
  const storeAnalytics = useMemo(() => {
    const storesMap: Record<string, {
      name: string;
      phone?: string;
      invoiceCount: number;
      totalAmount: number;
      paidAmount: number;
      unpaidAmount: number;
      totalUnits: number;
      itemQuantities: Record<string, number>;
      topItemName: string;
      lastDate: string;
      invoices: SavedInvoice[];
    }> = {};

    const itemsMap: Record<string, {
      name: string;
      totalUnits: number;
      totalRevenue: number;
      storesBreakdown: Record<string, { units: number; amount: number }>;
      topStoreName: string;
    }> = {};

    invoices.forEach(inv => {
      const storeKey = (inv.customerName || "General Store").trim();
      if (!storesMap[storeKey]) {
        storesMap[storeKey] = {
          name: storeKey,
          phone: inv.customerPhone,
          invoiceCount: 0,
          totalAmount: 0,
          paidAmount: 0,
          unpaidAmount: 0,
          totalUnits: 0,
          itemQuantities: {},
          topItemName: "-",
          lastDate: inv.date,
          invoices: [],
        };
      }

      const st = storesMap[storeKey];
      st.invoiceCount += 1;
      st.invoices.push(inv);
      st.totalAmount += inv.totalAmount || 0;
      if (inv.status === "paid") st.paidAmount += inv.totalAmount || 0;
      else st.unpaidAmount += inv.totalAmount || 0;
      st.lastDate = inv.date;

      (inv.items || []).forEach(it => {
        const itName = (it.name || "Product Item").trim();
        const qty = Number(it.qty) || 0;
        const amt = Number(it.amount) || (qty * (Number(it.rate) || 0));

        st.totalUnits += qty;
        st.itemQuantities[itName] = (st.itemQuantities[itName] || 0) + qty;

        if (!itemsMap[itName]) {
          itemsMap[itName] = {
            name: itName,
            totalUnits: 0,
            totalRevenue: 0,
            storesBreakdown: {},
            topStoreName: "-",
          };
        }
        const im = itemsMap[itName];
        im.totalUnits += qty;
        im.totalRevenue += amt;
        if (!im.storesBreakdown[storeKey]) {
          im.storesBreakdown[storeKey] = { units: 0, amount: 0 };
        }
        im.storesBreakdown[storeKey].units += qty;
        im.storesBreakdown[storeKey].amount += amt;
      });
    });

    // Determine top item for each store and sort bills newest first
    Object.values(storesMap).forEach(st => {
      st.invoices.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
      let topName = "-";
      let maxQty = -1;
      Object.entries(st.itemQuantities).forEach(([iName, qty]) => {
        if (qty > maxQty) {
          maxQty = qty;
          topName = `${iName} (${qty} pcs)`;
        }
      });
      st.topItemName = topName;
    });

    // Determine top store for each item
    Object.values(itemsMap).forEach(im => {
      let topStore = "-";
      let maxQty = -1;
      Object.entries(im.storesBreakdown).forEach(([sName, data]) => {
        if (data.units > maxQty) {
          maxQty = data.units;
          topStore = `${sName} (${data.units} pcs)`;
        }
      });
      im.topStoreName = topStore;
    });

    const storesList = Object.values(storesMap).sort((a, b) => b.totalAmount - a.totalAmount);
    const itemsList = Object.values(itemsMap).sort((a, b) => b.totalUnits - a.totalUnits);
    const totalDeliveredPieces = storesList.reduce((sum, s) => sum + s.totalUnits, 0);

    return {
      storesList,
      itemsList,
      totalStores: storesList.length,
      totalDeliveredPieces,
      topProduct: itemsList[0]?.name || "None yet",
      topStorePartner: storesList[0]?.name || "None yet",
    };
  }, [invoices]);

  // Fetch Expenses & Salary data for Profit Tracker
  useEffect(() => {
    if (listTab !== "profit" || !business?.id) return;
    let isCancelled = false;

    async function loadProfitStats() {
      setLoadingProfitData(true);
      try {
        const bizId = business?.id;
        // 1. Fetch Daily Expenses
        const expQuery = supabaseClient
          .from("daily_expenses")
          .select("price_cents, quantity, expense_date")
          .eq("business_id", bizId);

        // 2. Fetch Fixed Monthly Expenses
        const mExpQuery = supabaseClient
          .from("monthly_expenses")
          .select("amount_cents, is_active")
          .eq("business_id", bizId);

        // 3. Fetch Settled Salary Records
        const salQuery = supabaseClient
          .from("salary_settlements")
          .select("settled_amount_cents, is_settled")
          .eq("is_settled", true);

        const [expRes, mExpRes, salRes] = await Promise.all([expQuery, mExpQuery, salQuery]);

        if (isCancelled) return;

        let dailyExpSum = 0;
        if (expRes.data) {
          dailyExpSum = expRes.data.reduce((sum: number, r: any) => {
            const rowTotal = ((r.price_cents || 0) * (r.quantity || 1)) / 100;
            return sum + rowTotal;
          }, 0);
        }

        let monthlyExpSum = 0;
        if (mExpRes.data) {
          monthlyExpSum = mExpRes.data
            .filter((r: any) => r.is_active !== false)
            .reduce((sum: number, r: any) => sum + ((r.amount_cents || 0) / 100), 0);
        }

        let settledSalSum = 0;
        if (salRes.data) {
          settledSalSum = salRes.data.reduce((sum: number, r: any) => sum + ((r.settled_amount_cents || 0) / 100), 0);
        }

        setExpensesTotal(dailyExpSum + monthlyExpSum);
        setSalariesTotal(settledSalSum);
      } catch (e) {
        console.error("Error loading profit data:", e);
      } finally {
        if (!isCancelled) setLoadingProfitData(false);
      }
    }

    loadProfitStats();
    return () => { isCancelled = true; };
  }, [listTab, business?.id]);

  // Strict Phone Validation
  function handlePhoneChange(val: string, setter: (v: string) => void) {
    const cleaned = val.replace(/[^0-9+\s-]/g, "").slice(0, 15);
    setter(cleaned);
  }

  // Admin Access Gate
  if (userLoading || profileLoading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center gap-2 text-[#64748B]">
        <Loader2 className="animate-spin w-5 h-5 text-[#2563EB]" />
        <span className="text-xs font-bold">Verifying Administrator Access...</span>
      </div>
    );
  }

  if (!flags?.isAdmin) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-6 max-w-md mx-auto">
        <div className="w-16 h-16 bg-amber-50 rounded-2xl flex items-center justify-center text-amber-600 mb-4 shadow-xs border border-amber-200">
          <ShieldAlert size={32} />
        </div>
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-500/10 text-amber-700 border border-amber-300/80 mb-3">
          <ShieldAlert size={13} className="text-amber-600" />
          Admin Only Feature
        </div>
        <h2 className="text-2xl font-bold text-[#0F172A] tracking-tight">Restricted Access</h2>
        <p className="text-sm text-[#64748B] mt-2 leading-relaxed">
          Only store administrators have authorization to view, create, and manage official tax invoices.
        </p>
        <Link
          href="/"
          className="mt-6 px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all inline-flex items-center gap-2"
        >
          Return to Command Center
        </Link>
      </div>
    );
  }

  return (
    <div>
      {/* Desktop Max Width Container with subtle left/right padding */}
      <div className="w-full max-w-7xl mx-auto space-y-6">

        {/* ======================================================== */}
        {/* 1. LIST VIEW: INVOICE HISTORY & TRACKER                  */}
        {/* ======================================================== */}
        {view === "list" && (
          <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-xs">
              <div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#2563EB] text-white flex items-center justify-center font-bold shadow-xs">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h1 className="text-2xl font-bold text-[#0F172A] tracking-tight">Invoice Generator &amp; History</h1>
                      <SyncStatusBadge />
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">Manage, create, and track tax invoices for {business?.name || "your store"}</p>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                <SmartImportTriggerButton
                  segment="invoices"
                  channel="pos"
                  label="Import Excel / CSV"
                  className="py-2.5"
                />
                <button
                  onClick={handleCreateNewInvoice}
                  className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold rounded-lg shadow-xs flex items-center gap-2 transition-all cursor-pointer hover:scale-[1.01] active:scale-98"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create New Invoice</span>
                </button>
              </div>
            </div>

            {/* View Navigation Switcher: Invoices | Store & Item Analytics | Profit & Margins */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-2.5 rounded-xl border border-[#E2E8F0] shadow-xs">
              <div className="flex items-center gap-1.5 p-1 bg-[#F1F5F9] rounded-xl overflow-x-auto scrollbar-none w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setListTab("invoices")}
                  className={cn(
                    "px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap",
                    listTab === "invoices"
                      ? "bg-white text-[#0F172A] shadow-xs border border-slate-200"
                      : "text-[#64748B] hover:text-[#0F172A] hover:bg-white/50"
                  )}
                >
                  <FileText className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Invoices &amp; Bills ({invoices.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setListTab("analytics")}
                  className={cn(
                    "px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap",
                    listTab === "analytics"
                      ? "bg-white text-[#0F172A] shadow-xs border border-slate-200"
                      : "text-[#64748B] hover:text-[#0F172A] hover:bg-white/50"
                  )}
                >
                  <Store className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Store &amp; Item Analytics</span>
                  {storeAnalytics.totalStores > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-700">
                      {storeAnalytics.totalStores} stores
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setListTab("profit")}
                  className={cn(
                    "px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap",
                    listTab === "profit"
                      ? "bg-white text-[#0F172A] shadow-xs border border-slate-200"
                      : "text-[#64748B] hover:text-[#0F172A] hover:bg-white/50"
                  )}
                >
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Profit &amp; Margins</span>
                </button>
              </div>

              {isBridgeEnabled && (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 self-start sm:self-auto">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>B2B Supply Bridge Active</span>
                </div>
              )}
            </div>

            {/* TAB 1: ALL INVOICES & BILLS (Original Untouched Experience) */}
            {listTab === "invoices" && (
              <>
                {/* Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs">
                <span className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Total Invoiced</span>
                <div className="text-2xl font-bold text-[#0F172A] mt-1">₹{totalInvoicedSum.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                <p className="text-[11px] text-[#64748B] mt-0.5">{invoices.length} invoices generated</p>
              </div>

              <div className="bg-[#F0FDF4] p-5 rounded-xl border border-[#DCFCE7] shadow-xs">
                <span className="text-xs font-semibold text-[#16A34A] uppercase tracking-wider">Total Received (Paid)</span>
                <div className="text-2xl font-bold text-[#15803D] mt-1">₹{totalPaidSum.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                <p className="text-[11px] text-[#16A34A] mt-0.5">{invoices.filter(i => i.status === "paid").length} settled invoices</p>
              </div>

              <div className="bg-[#FFFBEB] p-5 rounded-xl border border-[#FEF3C7] shadow-xs">
                <span className="text-xs font-semibold text-[#D97706] uppercase tracking-wider">Pending (Unpaid)</span>
                <div className="text-2xl font-bold text-[#B45309] mt-1">₹{totalUnpaidSum.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                <p className="text-[11px] text-[#B45309] mt-0.5">{invoices.filter(i => i.status === "unpaid").length} pending collection</p>
              </div>
            </div>

            {/* Search & Filter Toolbar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-xs">
              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by invoice # or client..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white rounded-lg border border-[#E2E8F0] text-xs focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 outline-none font-medium text-[#0F172A]"
                />
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-auto text-xs font-semibold">
                <button
                  onClick={() => setStatusFilter("all")}
                  className={cn("px-3.5 py-1.5 rounded-lg border transition-all cursor-pointer", statusFilter === "all" ? "bg-[#2563EB] text-white border-[#2563EB] shadow-xs" : "bg-white text-[#64748B] border-[#E2E8F0] hover:bg-slate-50")}
                >
                  All ({invoices.length})
                </button>
                <button
                  onClick={() => setStatusFilter("paid")}
                  className={cn("px-3.5 py-1.5 rounded-lg border transition-all cursor-pointer", statusFilter === "paid" ? "bg-[#16A34A] text-white border-[#16A34A] shadow-xs" : "bg-white text-[#64748B] border-[#E2E8F0] hover:bg-slate-50")}
                >
                  Paid ({invoices.filter(i => i.status === "paid").length})
                </button>
                <button
                  onClick={() => setStatusFilter("unpaid")}
                  className={cn("px-3.5 py-1.5 rounded-lg border transition-all cursor-pointer", statusFilter === "unpaid" ? "bg-[#D97706] text-white border-[#D97706] shadow-xs" : "bg-white text-[#64748B] border-[#E2E8F0] hover:bg-slate-50")}
                >
                  Unpaid ({invoices.filter(i => i.status === "unpaid").length})
                </button>
              </div>
            </div>

            {/* Invoices Table */}
            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
              <div className="table-scroll-container">
                <table className="w-full min-w-[700px] text-left border-collapse">
                  <thead>
                    <tr className="bg-[#EFF6FF] border-b border-[#DBEAFE] text-[11px] font-bold text-[#1E3A8A] uppercase tracking-wider">
                      <th className="py-3.5 px-4">Invoice #</th>
                      <th className="py-3.5 px-4">Date &amp; Due</th>
                      <th className="py-3.5 px-4">Billed To (Client)</th>
                      <th className="py-3.5 px-4">Items</th>
                      <th className="py-3.5 px-4 text-center">Amount</th>
                      <th className="py-3.5 px-4 text-center">Status</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-xs bg-white">
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-[#64748B]">
                          <FileText className="w-10 h-10 mx-auto mb-2 text-[#94A3B8]" />
                          <p className="font-bold text-[#0F172A]">No invoices found</p>
                          <p className="text-[11px] mt-0.5 text-[#64748B]">Click "Create New Invoice" to start</p>
                        </td>
                      </tr>
                    ) : (
                      filteredInvoices.map(inv => (
                        <tr
                          key={inv.id}
                          className="hover:bg-[#F8FAFC] transition-colors border-b border-[#E2E8F0]"
                        >
                          {/* Invoice # - Clicking here opens in same tab */}
                          <td className="py-3.5 px-4 font-bold text-[#2563EB]">
                            <button
                              onClick={() => handleEditInvoice(inv)}
                              title="Click to open and edit invoice"
                              className="font-bold text-[#2563EB] hover:text-[#1D4ED8] hover:underline cursor-pointer text-left transition-colors"
                            >
                              {inv.invoiceNumber}
                            </button>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-[#0F172A]">{inv.date}</div>
                            <div className="text-[10px] text-[#64748B]">Due: {inv.dueDate}</div>
                          </td>
                          <td className="py-3.5 px-4 max-w-[240px]">
                            <div className="font-semibold text-[#0F172A] truncate">{inv.customerName}</div>
                            <div className="text-[10px] text-[#64748B] truncate">{inv.customerAddress}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 font-semibold text-slate-700 text-[10px] border border-slate-200">
                              {inv.items.length} items
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center font-bold text-[#0F172A] text-sm">
                            ₹{inv.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </td>
                          {/* Non-clickable static status badge */}
                          <td className="py-3.5 px-4 text-center">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border select-none",
                                inv.status === "paid"
                                  ? "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]"
                                  : "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]"
                              )}
                            >
                              <span className={cn("w-1.5 h-1.5 rounded-full", inv.status === "paid" ? "bg-[#16A34A]" : "bg-[#F59E0B]")} />
                              <span>{inv.status}</span>
                            </span>
                          </td>
                          {/* Action icons with dedicated Mark as Paid icon */}
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {/* Dedicated Mark as Paid / Unpaid toggle icon */}
                              <button
                                onClick={() => toggleInvoiceStatus(inv.id)}
                                title={inv.status === "paid" ? "Click to Mark as Unpaid" : "Click to Mark as Paid"}
                                className={cn(
                                  "p-1.5 rounded-lg transition-colors cursor-pointer",
                                  inv.status === "paid"
                                    ? "text-[#16A34A] hover:bg-[#F0FDF4]"
                                    : "text-slate-400 hover:text-[#2563EB] hover:bg-[#EFF6FF]"
                                )}
                              >
                                {inv.status === "paid" ? (
                                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                                ) : (
                                  <Check className="w-4 h-4" />
                                )}
                              </button>

                              {/* Edit in same tab */}
                              <button
                                onClick={() => handleEditInvoice(inv)}
                                title="Edit Invoice"
                                className="p-1.5 text-slate-600 hover:text-[#2563EB] hover:bg-[#EFF6FF] rounded-lg transition-colors cursor-pointer"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>

                              {/* Duplicate */}
                              <button
                                onClick={() => handleDuplicateInvoice(inv)}
                                title="Duplicate Invoice"
                                className="p-1.5 text-slate-600 hover:text-[#2563EB] hover:bg-[#EFF6FF] rounded-lg transition-colors cursor-pointer"
                              >
                                <Copy className="w-4 h-4" />
                              </button>

                              {/* Download PDF */}
                              <button
                                onClick={() => {
                                  generateBillPdf({
                                    orderId: inv.invoiceNumber,
                                    items: inv.items,
                                    subtotal: inv.subtotal,
                                    taxAmount: inv.taxAmount,
                                    taxRate: inv.taxRate,
                                    customAdjustments: inv.adjustments || [
                                      ...(inv.tdsAmount ? [{ label: "TDS Deduction", amount: inv.tdsAmount, type: "deduction" as const }] : []),
                                      ...(inv.discountAmount ? [{ label: "Discount", amount: inv.discountAmount, type: "deduction" as const }] : []),
                                      ...(inv.additionalCharges ? [{ label: "Additional Charges", amount: inv.additionalCharges, type: "addition" as const }] : []),
                                    ],
                                    totalAmount: inv.totalAmount,
                                    customerName: inv.customerName,
                                    customerPhone: inv.customerPhone,
                                    customerAddress: inv.customerAddress,
                                    customerGstin: inv.customerGstin,
                                    date: inv.date,
                                    dueDate: inv.dueDate,
                                    invoiceTitle: inv.title,
                                    businessName: billedByName,
                                    businessAddress: billedByAddress,
                                    businessPhone: billedByPhone,
                                    businessGstin: billedByGstin,
                                    bankDetails: inv.bankDetails,
                                    upiDetails: inv.upiDetails,
                                    logoUrl: logoUrl || undefined,
                                    signatureUrl: signatureUrl,
                                    currencySymbol: "₹",
                                  });
                                }}
                                title="Download PDF"
                                className="p-1.5 text-slate-600 hover:text-[#2563EB] hover:bg-[#EFF6FF] rounded-lg transition-colors cursor-pointer"
                              >
                                <Download className="w-4 h-4" />
                              </button>

                              {/* Delete */}
                              <button
                                onClick={() => deleteInvoice(inv.id)}
                                title="Delete Invoice"
                                className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

            {/* TAB 2: STORE & ITEM PERFORMANCE ANALYTICS */}
            {listTab === "analytics" && (
              <div className="space-y-6 animate-in fade-in">
                {/* 4 Summary Metric Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                  <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Stores Supplied</span>
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                        <Store className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-2xl font-bold text-[#0F172A] mt-2">{storeAnalytics.totalStores}</div>
                    <p className="text-[11px] text-[#64748B] mt-0.5">Active retail partner stores</p>
                  </div>

                  <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Total Pieces Sold</span>
                      <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center">
                        <PackageCheck className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-2xl font-bold text-[#0F172A] mt-2">
                      {storeAnalytics.totalDeliveredPieces.toLocaleString()} <span className="text-xs font-semibold text-[#64748B]">pcs</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5">Across all client stores</p>
                  </div>

                  <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Top-Selling Item</span>
                      <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                        <Award className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-lg font-bold text-[#0F172A] mt-2 truncate" title={storeAnalytics.topProduct}>
                      {storeAnalytics.topProduct}
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5">Highest order volume</p>
                  </div>

                  <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">#1 Store Partner</span>
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                        <TrendingUp className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-lg font-bold text-[#0F172A] mt-2 truncate" title={storeAnalytics.topStorePartner}>
                      {storeAnalytics.topStorePartner}
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5">Highest gross revenue</p>
                  </div>
                </div>

                {/* Section 1: Store Breakdown Table */}
                <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
                  <div className="p-4 sm:p-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-[#0F172A]">Store-by-Store Sales &amp; Balance Dues</h2>
                      <p className="text-xs text-[#64748B]">Detailed summary of pieces delivered, amount billed, and pending payments per store</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#EFF6FF] text-[#1E3A8A] w-fit">
                      {storeAnalytics.storesList.length} Stores Tracked
                    </span>
                  </div>

                  {storeAnalytics.storesList.length === 0 ? (
                    <div className="p-10 text-center text-[#64748B] text-xs font-medium">
                      No store sales found yet. Create invoices for your client stores to see analytics.
                    </div>
                  ) : (
                    <div className="table-scroll-container">
                      <table className="w-full min-w-[650px] text-left border-collapse">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                            <th className="py-3 px-4">Store Name</th>
                            <th className="py-3 px-4">Invoices</th>
                            <th className="py-3 px-4">Pieces Supplied</th>
                            <th className="py-3 px-4">Top Item Sold</th>
                            <th className="py-3 px-4">Total Billed</th>
                            <th className="py-3 px-4">Status &amp; Dues</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0] text-xs">
                          {storeAnalytics.storesList.map(st => {
                            const isExpanded = expandedStoreKey === st.name;
                            return (
                              <React.Fragment key={st.name}>
                                <tr
                                  onClick={() => setExpandedStoreKey(prev => prev === st.name ? null : st.name)}
                                  className={cn(
                                    "hover:bg-slate-50/80 transition-colors cursor-pointer",
                                    isExpanded && "bg-indigo-50/40"
                                  )}
                                >
                                  <td className="py-3.5 px-4 font-bold text-[#0F172A]">
                                    <div className="flex items-center gap-2">
                                      <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0">
                                        {st.name.charAt(0).toUpperCase()}
                                      </div>
                                      <div>
                                        <div className="font-bold text-[#0F172A]">{st.name}</div>
                                        {st.phone && <div className="text-[11px] text-[#64748B] font-normal">{st.phone}</div>}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:text-[#1D4ED8]">
                                      <span>{st.invoiceCount} {st.invoiceCount === 1 ? "bill" : "bills"}</span>
                                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className="font-bold text-[#0F172A]">{st.totalUnits.toLocaleString()}</span>
                                    <span className="text-[11px] text-[#64748B] ml-1">pcs</span>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                      {st.topItemName}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 font-bold text-[#0F172A]">
                                    ₹{st.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                                  </td>
                                  <td className="py-3.5 px-4">
                                    {st.unpaidAmount > 0 ? (
                                      <div className="inline-flex flex-col">
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200 w-fit">
                                          ₹{st.unpaidAmount.toLocaleString("en-IN", { minimumFractionDigits: 0 })} Due
                                        </span>
                                        <span className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                                          ₹{st.paidAmount.toLocaleString("en-IN", { minimumFractionDigits: 0 })} Paid
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                        All Paid (₹{st.paidAmount.toLocaleString("en-IN", { minimumFractionDigits: 0 })})
                                      </span>
                                    )}
                                  </td>
                                </tr>
                                {isExpanded && (
                                  <tr className="bg-[#F8FAFC]">
                                    <td colSpan={6} className="px-4 py-3 sm:px-6">
                                      <div className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
                                        <div className="px-3.5 py-2.5 bg-[#F1F5F9]/70 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
                                          <span className="text-[11px] font-bold text-[#0F172A]">
                                            Bills for {st.name} ({st.invoices.length})
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setSearchQuery(st.name);
                                              setStatusFilter("all");
                                              setListTab("invoices");
                                            }}
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                                          >
                                            <span>Open in Invoice History</span>
                                            <ExternalLink className="w-3 h-3" />
                                          </button>
                                        </div>
                                        <div className="divide-y divide-[#E2E8F0]">
                                          {st.invoices.map(inv => (
                                            <div
                                              key={inv.id}
                                              className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                                            >
                                              <div className="flex flex-wrap items-center gap-3 min-w-0">
                                                <button
                                                  type="button"
                                                  onClick={() => handleEditInvoice(inv)}
                                                  className="font-bold text-[#2563EB] hover:text-[#1D4ED8] hover:underline cursor-pointer"
                                                >
                                                  {inv.invoiceNumber}
                                                </button>
                                                <span className="text-[11px] text-[#64748B]">
                                                  {inv.date} {inv.dueDate ? `• Due ${inv.dueDate}` : ""}
                                                </span>
                                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold border border-slate-200">
                                                  {inv.items.length} {inv.items.length === 1 ? "item" : "items"}
                                                </span>
                                              </div>
                                              <div className="flex items-center gap-3">
                                                <span className="font-bold text-[#0F172A]">
                                                  ₹{inv.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                                                </span>
                                                <span
                                                  className={cn(
                                                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border",
                                                    inv.status === "paid"
                                                      ? "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]"
                                                      : "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]"
                                                  )}
                                                >
                                                  {inv.status}
                                                </span>
                                                <div className="flex items-center gap-1">
                                                  <button
                                                    type="button"
                                                    onClick={() => toggleInvoiceStatus(inv.id)}
                                                    title={inv.status === "paid" ? "Mark as Unpaid" : "Mark as Paid"}
                                                    className={cn(
                                                      "p-1 rounded-md transition-colors cursor-pointer",
                                                      inv.status === "paid"
                                                        ? "text-[#16A34A] hover:bg-[#F0FDF4]"
                                                        : "text-slate-400 hover:text-[#2563EB] hover:bg-[#EFF6FF]"
                                                    )}
                                                  >
                                                    {inv.status === "paid" ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => handleEditInvoice(inv)}
                                                    title="Edit Invoice"
                                                    className="p-1 text-slate-600 hover:text-[#2563EB] hover:bg-[#EFF6FF] rounded-md transition-colors cursor-pointer"
                                                  >
                                                    <Edit2 className="w-3.5 h-3.5" />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      generateBillPdf({
                                                        orderId: inv.invoiceNumber,
                                                        items: inv.items,
                                                        subtotal: inv.subtotal,
                                                        taxAmount: inv.taxAmount,
                                                        taxRate: inv.taxRate,
                                                        customAdjustments: inv.adjustments || [
                                                          ...(inv.tdsAmount ? [{ label: "TDS Deduction", amount: inv.tdsAmount, type: "deduction" as const }] : []),
                                                          ...(inv.discountAmount ? [{ label: "Discount", amount: inv.discountAmount, type: "deduction" as const }] : []),
                                                          ...(inv.additionalCharges ? [{ label: "Additional Charges", amount: inv.additionalCharges, type: "addition" as const }] : []),
                                                        ],
                                                        totalAmount: inv.totalAmount,
                                                        customerName: inv.customerName,
                                                        customerPhone: inv.customerPhone,
                                                        customerAddress: inv.customerAddress,
                                                        customerGstin: inv.customerGstin,
                                                        date: inv.date,
                                                        dueDate: inv.dueDate,
                                                        invoiceTitle: inv.title,
                                                        businessName: billedByName,
                                                        businessAddress: billedByAddress,
                                                        businessPhone: billedByPhone,
                                                        businessGstin: billedByGstin,
                                                        bankDetails: inv.bankDetails,
                                                        upiDetails: inv.upiDetails,
                                                        logoUrl: logoUrl || undefined,
                                                        signatureUrl: signatureUrl,
                                                        currencySymbol: "₹",
                                                      });
                                                    }}
                                                    title="Download PDF"
                                                    className="p-1 text-slate-600 hover:text-[#2563EB] hover:bg-[#EFF6FF] rounded-md transition-colors cursor-pointer"
                                                  >
                                                    <Download className="w-3.5 h-3.5" />
                                                  </button>
                                                </div>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Section 2: Item Distribution Cross-Matrix ("Which item sold much in which store") */}
                <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs p-5 space-y-4">
                  <div className="border-b border-[#E2E8F0] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-[#0F172A]">Item Distribution Matrix (Which Item Sold Where)</h2>
                      <p className="text-xs text-[#64748B]">See exactly how many units each store purchased per catalog item</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 w-fit">
                      {storeAnalytics.itemsList.length} Unique Product Items
                    </span>
                  </div>

                  {storeAnalytics.itemsList.length === 0 ? (
                    <div className="p-8 text-center text-[#64748B] text-xs">
                      No items recorded in invoices yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {storeAnalytics.itemsList.map(item => (
                        <div key={item.name} className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-lg">📦</span>
                              <div>
                                <h3 className="font-bold text-sm text-[#0F172A]">{item.name}</h3>
                                <p className="text-[11px] text-[#64748B]">Total: {item.totalUnits} pcs (₹{item.totalRevenue.toLocaleString("en-IN")})</p>
                              </div>
                            </div>
                            <span className="px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                              <Award className="w-3 h-3 text-amber-600" />
                              <span>Top: {item.topStoreName}</span>
                            </span>
                          </div>

                          {/* Store-by-Store breakdown bars */}
                          <div className="space-y-2 pt-1">
                            {Object.entries(item.storesBreakdown)
                              .sort((a, b) => b[1].units - a[1].units)
                              .map(([stName, data]) => {
                                const pct = item.totalUnits > 0 ? Math.round((data.units / item.totalUnits) * 100) : 0;
                                return (
                                  <div key={stName} className="space-y-1">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="font-semibold text-slate-800 truncate pr-2">{stName}</span>
                                      <span className="font-bold text-[#0F172A] whitespace-nowrap">
                                        {data.units} pcs <span className="text-[#64748B] font-normal">({pct}%)</span>
                                      </span>
                                    </div>
                                    <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-[#2563EB] rounded-full transition-all duration-300"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: REAL PROFIT & MARGIN TRACKER */}
            {listTab === "profit" && (
              <div className="space-y-6 animate-in fade-in">
                {/* Header with explanation */}
                <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                      <TrendingUp className="w-5 h-5 text-emerald-600" />
                      <span>Real Profit &amp; Margin Calculator</span>
                    </h2>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Accurate net earnings connecting your Invoice Sales, Raw Material / Utility Expenses, and Helper Staff Salaries
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {loadingProfitData && (
                      <span className="flex items-center gap-1.5 text-xs text-[#64748B] font-semibold">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                        Syncing financials...
                      </span>
                    )}
                  </div>
                </div>

                {/* 4 Financial Hero KPI Cards */}
                {(() => {
                  const grossRevenue = totalInvoicedSum;
                  const cogsAndExpenses = expensesTotal;
                  const staffWages = salariesTotal;
                  const totalCosts = cogsAndExpenses + staffWages;
                  const netProfit = grossRevenue - totalCosts;
                  const netMarginPct = grossRevenue > 0 ? ((netProfit / grossRevenue) * 100).toFixed(1) : "0";
                  const isProfitable = netProfit >= 0;

                  return (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                        {/* 1. Gross Invoiced Revenue */}
                        <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs">
                          <span className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Gross Invoiced Revenue</span>
                          <div className="text-2xl font-bold text-[#0F172A] mt-1">
                            ₹{grossRevenue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </div>
                          <p className="text-[11px] text-[#64748B] mt-0.5">{invoices.length} invoices generated</p>
                        </div>

                        {/* 2. Raw Material & Expenses */}
                        <div className="bg-[#FFFBEB] p-5 rounded-xl border border-[#FEF3C7] shadow-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[#B45309] uppercase tracking-wider">Operating &amp; Daily Costs</span>
                            <Link href="/expenses" className="text-[11px] font-bold text-[#B45309] hover:underline flex items-center gap-1">
                              <span>Log</span> <ExternalLink className="w-3 h-3" />
                            </Link>
                          </div>
                          <div className="text-2xl font-bold text-[#B45309] mt-1">
                            ₹{cogsAndExpenses.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </div>
                          <p className="text-[11px] text-[#B45309] mt-0.5">Supplies, utilities, packaging &amp; bills</p>
                        </div>

                        {/* 3. Helper Staff Wages */}
                        <div className="bg-[#F5F3FF] p-5 rounded-xl border border-[#EDE9FE] shadow-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[#6D28D9] uppercase tracking-wider">Staff &amp; Team Wages</span>
                            <Link href="/admin" className="text-[11px] font-bold text-[#6D28D9] hover:underline flex items-center gap-1">
                              <span>Manage</span> <ExternalLink className="w-3 h-3" />
                            </Link>
                          </div>
                          <div className="text-2xl font-bold text-[#6D28D9] mt-1">
                            ₹{staffWages.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </div>
                          <p className="text-[11px] text-[#6D28D9] mt-0.5">Staff, packaging &amp; delivery operations</p>
                        </div>

                        {/* 4. Real Net Profit */}
                        <div className={cn(
                          "p-5 rounded-xl border shadow-xs transition-all",
                          isProfitable
                            ? "bg-[#F0FDF4] border-[#BBF7D0]"
                            : "bg-[#FEF2F2] border-[#FECACA]"
                        )}>
                          <div className="flex items-center justify-between">
                            <span className={cn(
                              "text-xs font-semibold uppercase tracking-wider",
                              isProfitable ? "text-[#15803D]" : "text-[#B91C1C]"
                            )}>
                              Real Net Take-Home Profit
                            </span>
                            <span className={cn(
                              "px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase",
                              isProfitable ? "bg-emerald-200/70 text-emerald-900" : "bg-rose-200/70 text-rose-900"
                            )}>
                              {netMarginPct}% Margin
                            </span>
                          </div>
                          <div className={cn(
                            "text-2xl font-extrabold mt-1",
                            isProfitable ? "text-[#15803D]" : "text-[#B91C1C]"
                          )}>
                            ₹{netProfit.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </div>
                          <p className={cn(
                            "text-[11px] mt-0.5 font-medium",
                            isProfitable ? "text-[#16A34A]" : "text-[#DC2626]"
                          )}>
                            Revenue minus all expenses &amp; wages
                          </p>
                        </div>
                      </div>

                      {/* Visual Financial Equation & Breakdown */}
                      <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs p-6 space-y-5">
                        <h3 className="text-sm font-bold text-[#0F172A]">Profit Equation Breakdown</h3>
                        
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                            <span className="text-[11px] font-bold text-[#64748B] uppercase">1. Invoiced B2B Sales</span>
                            <div className="text-lg font-bold text-[#0F172A]">₹{grossRevenue.toLocaleString("en-IN")}</div>
                            <p className="text-[11px] text-[#64748B]">100% Topline Revenue</p>
                          </div>

                          <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-1">
                            <span className="text-[11px] font-bold text-amber-800 uppercase">2. Total Direct Costs</span>
                            <div className="text-lg font-bold text-amber-900">
                              - ₹{totalCosts.toLocaleString("en-IN")}
                            </div>
                            <p className="text-[11px] text-amber-700">
                              ₹{cogsAndExpenses.toLocaleString("en-IN")} expenses + ₹{staffWages.toLocaleString("en-IN")} wages
                            </p>
                          </div>

                          <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1">
                            <span className="text-[11px] font-bold text-emerald-800 uppercase">3. Business Net Profit</span>
                            <div className="text-lg font-bold text-emerald-900">
                              = ₹{netProfit.toLocaleString("en-IN")}
                            </div>
                            <p className="text-[11px] text-emerald-700">{netMarginPct}% retained in hand</p>
                          </div>
                        </div>

                        {/* Quick Action Navigation */}
                        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#E2E8F0]">
                          <Link
                            href="/expenses"
                            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                          >
                            <Receipt className="w-3.5 h-3.5 text-amber-600" />
                            <span>Add Expense / Supply Bill in Expenses</span>
                          </Link>

                          <Link
                            href="/admin"
                            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                          >
                            <Users className="w-3.5 h-3.5 text-purple-600" />
                            <span>Manage Staff &amp; Team Wages in Admin</span>
                          </Link>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {/* ======================================================== */}
        {/* 2. LIVE INTERACTIVE INVOICE BUILDER (Screenshots Match)  */}
        {/* ======================================================== */}
        {view === "builder" && (
          <div className="space-y-6 animate-in fade-in">
            {/* Top Navigation */}
            <div className="flex items-center justify-between pb-1">
              <button
                onClick={() => setView("list")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-zinc-700 hover:bg-zinc-100 text-xs font-bold transition-all cursor-pointer border border-zinc-200 bg-white shadow-2xs"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Invoices</span>
              </button>
            </div>

            {/* Main Paper Invoice Card */}
            <div className="bg-white rounded-lg border border-zinc-200/90 shadow-md p-6 sm:p-10 space-y-10">
              {/* Title Section with More Height & Presence */}
              <div className="text-center relative py-8 sm:py-10 border-b border-zinc-100/90 bg-zinc-50/40 rounded-[12px] flex items-center justify-center">
                {isEditingTitle ? (
                  <div className="flex items-center justify-center gap-2 max-w-md mx-auto">
                    <input
                      type="text"
                      value={invoiceTitle}
                      onChange={e => setInvoiceTitle(e.target.value)}
                      className="text-3xl sm:text-4xl font-extrabold text-center text-[#0F172A] border-b-2 border-[#2563EB] bg-transparent outline-none pb-1 uppercase tracking-tight"
                      autoFocus
                      onBlur={() => setIsEditingTitle(false)}
                      onKeyDown={e => e.key === "Enter" && setIsEditingTitle(false)}
                    />
                    <button onClick={() => setIsEditingTitle(false)} className="p-1 text-[#2563EB] cursor-pointer">
                      <Check className="w-5 h-5" />
                    </button>
                  </div>
                ) : (
                  <div
                    onClick={() => setIsEditingTitle(true)}
                    className="inline-flex items-center gap-2.5 text-3xl sm:text-4xl font-extrabold text-[#0F172A] tracking-tight cursor-pointer group hover:text-[#2563EB] transition-colors"
                  >
                    <span className="border-b-2 border-dashed border-slate-300 group-hover:border-[#2563EB] uppercase">
                      {invoiceTitle}
                    </span>
                    <Edit2 className="w-5 h-5 text-slate-400 group-hover:text-[#2563EB]" />
                  </div>
                )}
              </div>

              {/* Top Meta Details & Clean Logo */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-center">
                {/* Left Details: Minimalist Bottom-Border Underline Inputs */}
                <div className="md:col-span-2 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    {/* Invoice No Line Input */}
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider">
                        Invoice No <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={invoiceNumber}
                        onChange={e => setInvoiceNumber(e.target.value)}
                        placeholder="e.g. A00018"
                        className="w-full bg-transparent border-0 border-b border-slate-300 focus:border-[#2563EB] focus:ring-0 rounded-none px-0.5 py-1.5 text-xs font-bold text-[#0F172A] transition-colors outline-none"
                      />
                    </div>

                    {/* Invoice Date Calendar Picker */}
                    <DatePicker
                      label="Invoice Date"
                      required
                      value={invoiceDate}
                      onChange={setInvoiceDate}
                      placeholder="e.g. Aug 31, 2026"
                      align="right"
                      presets={[
                        { label: "Today", getDate: () => new Date() },
                        { label: "Yesterday", getDate: () => addDays(new Date(), -1) },
                        { label: "1st of Month", getDate: () => startOfMonth(new Date()) },
                      ]}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    {/* Due Date Calendar Picker */}
                    <DatePicker
                      label="Due Date"
                      value={dueDate}
                      onChange={setDueDate}
                      placeholder="e.g. Sep 15, 2026"
                      align="left"
                      presets={[
                        { label: "Same Day", getDate: () => parseFlexibleDate(invoiceDate) || new Date() },
                        { label: "+7 Days", getDate: () => addDays(parseFlexibleDate(invoiceDate) || new Date(), 7) },
                        { label: "+15 Days", getDate: () => addDays(parseFlexibleDate(invoiceDate) || new Date(), 15) },
                        { label: "+30 Days", getDate: () => addDays(parseFlexibleDate(invoiceDate) || new Date(), 30) },
                        { label: "End of Month", getDate: () => endOfMonth(parseFlexibleDate(invoiceDate) || new Date()) },
                      ]}
                    />

                    {/* Payment Status Dropdown (Matching Unit & Client Dropdown UI) */}
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        Payment Status
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenStatusDropdown(!openStatusDropdown)}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 bg-white hover:bg-slate-50 rounded-[8px] border border-slate-200 hover:border-slate-300 focus:border-[#2563EB] text-xs font-semibold text-slate-800 transition-all shadow-2xs cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 truncate">
                            <span className={cn("w-2 h-2 rounded-full", invoiceStatus === "paid" ? "bg-[#16A34A]" : "bg-slate-400")} />
                            <span className="truncate">{invoiceStatus === "paid" ? "Paid" : "Unpaid"}</span>
                          </div>
                          <ChevronDown className={cn("w-3.5 h-3.5 text-slate-400 shrink-0 ml-1 transition-transform duration-150", openStatusDropdown && "rotate-180 text-[#2563EB]")} />
                        </button>

                        {openStatusDropdown && (
                          <>
                            <div className="fixed inset-0 z-40" onClick={() => setOpenStatusDropdown(false)} />
                            <div className="absolute left-0 top-full mt-1 w-full bg-white border border-slate-200 shadow-xl rounded-[10px] p-1 z-50 animate-in fade-in zoom-in-95 space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setInvoiceStatus("unpaid");
                                  setOpenStatusDropdown(false);
                                }}
                                className={cn(
                                  "w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer",
                                  invoiceStatus === "unpaid" ? "bg-[#FFFBEB] text-[#B45309] font-bold" : "text-slate-700 hover:bg-slate-50"
                                )}
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-slate-400" />
                                  <span>Unpaid</span>
                                </div>
                                {invoiceStatus === "unpaid" && <Check className="w-3.5 h-3.5 text-[#D97706]" />}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setInvoiceStatus("paid");
                                  setOpenStatusDropdown(false);
                                }}
                                className={cn(
                                  "w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer",
                                  invoiceStatus === "paid" ? "bg-[#F0FDF4] text-[#15803D] font-bold" : "text-slate-700 hover:bg-slate-50"
                                )}
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
                                  <span>Paid</span>
                                </div>
                                {invoiceStatus === "paid" && <Check className="w-3.5 h-3.5 text-[#16A34A]" />}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Logo / Add Logo */}
                <div className="flex flex-col items-center justify-center">
                  {logoUrl ? (
                    <div className="flex flex-col items-center">
                      <div className="w-36 h-24 flex items-center justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={logoUrl}
                          alt="Store Logo"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="flex items-center justify-center gap-3 mt-2 text-[11px] font-bold text-center">
                        <label className="cursor-pointer text-[#2563EB] hover:text-[#1D4ED8] flex items-center gap-1 transition-colors">
                          <Crop className="w-3 h-3" />
                          <span>Change</span>
                          <input
                            type="file"
                            accept="image/png, image/jpeg, image/jpg, image/webp"
                            className="hidden"
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (file) {
                                const reader = new FileReader();
                                reader.onload = ev => {
                                  setCropperState({
                                    isOpen: true,
                                    imageSrc: ev.target?.result as string,
                                    cropType: "logo",
                                    aspectRatio: 1,
                                    title: "Crop Shop Logo (1:1 Square)",
                                    minSize: 60
                                  });
                                };
                                reader.readAsDataURL(file);
                              }
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setLogoUrl(null)}
                          className="text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="group relative flex flex-col items-center justify-center w-36 h-28 border-2 border-dashed border-slate-300 hover:border-[#2563EB] bg-slate-50/70 hover:bg-[#EFF6FF] rounded-[12px] cursor-pointer transition-all duration-200 text-center p-3">
                      <div className="w-8 h-8 rounded-full bg-white shadow-2xs border border-slate-200 group-hover:border-blue-300 flex items-center justify-center text-slate-400 group-hover:text-[#2563EB] transition-colors mb-1.5">
                        <Plus className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-bold text-slate-700 group-hover:text-[#2563EB] transition-colors">
                        Add Logo
                      </span>
                      <span className="text-[10px] text-slate-400 mt-0.5">
                        PNG, JPG or WebP
                      </span>
                      <input
                        type="file"
                        accept="image/png, image/jpeg, image/jpg, image/webp"
                        className="hidden"
                        onChange={e => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = ev => {
                              setCropperState({
                                isOpen: true,
                                imageSrc: ev.target?.result as string,
                                cropType: "logo",
                                aspectRatio: 1,
                                title: "Crop Shop Logo (1:1 Square)",
                                minSize: 60
                              });
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Billed By & Billed To Cards (Styled with Brand Color Code) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Card 1: Billed By (Brand Primary Blue Theme, No Border) */}
                <div className="p-5 rounded-2xl bg-[#EFF6FF] shadow-xs space-y-4 relative transition-all hover:shadow-sm">
                  <div className="absolute -top-10 -right-10 w-28 h-28 bg-blue-500/10 rounded-full blur-2xl pointer-events-none" />

                  {/* Header with Icon and Badge */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shadow-xs">
                        <Store className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-[#0F172A] leading-tight">Billed By</h3>
                        <p className="text-[11px] font-semibold text-[#2563EB]">Your Store Details</p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-100/80 text-[#1E3A8A] border border-blue-200 tracking-wide uppercase">
                      Issuer
                    </span>
                  </div>

                  {/* Separate Store Name Box */}
                  <div className="w-full bg-white/95 border border-blue-100 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#0F172A] flex items-center justify-between shadow-2xs">
                    <span className="truncate">{billedByName || business?.name || "CounterCub"}</span>
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[10px] font-bold text-[#2563EB] border border-blue-100 shrink-0">
                      Store Profile
                    </span>
                  </div>

                  {/* Sub-Card */}
                  {!isEditingBilledBy ? (
                    <div className="rounded-xl border border-blue-100 bg-white/90 p-4 shadow-2xs min-h-[135px] flex flex-col justify-between space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-bold text-[#0F172A]">
                            {billedByName || business?.name || "CounterCub"}
                          </h4>
                          <button
                            type="button"
                            onClick={() => setIsEditingBilledBy(true)}
                            className="text-[#2563EB] hover:text-[#1D4ED8] bg-blue-50 hover:bg-blue-100/80 px-2.5 py-1 rounded-lg font-bold text-xs inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed min-h-[44px] max-w-xl">
                          {billedByAddress || "255, Rajiv Gandhi Salai (OMR), Navalur, Chennai, Tamil Nadu, India - 600130"}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 text-[11px] border-t border-slate-100">
                        {billedByPhone && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50/70 border border-blue-100 text-[#1E3A8A] font-semibold">
                            <Phone className="w-3 h-3 text-[#2563EB]" />
                            <span>{billedByPhone}</span>
                          </span>
                        )}
                        {billedByGstin && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-slate-700 font-semibold">
                            <Receipt className="w-3 h-3 text-slate-400" />
                            <span>GSTIN: <strong>{billedByGstin}</strong></span>
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-blue-200 bg-white p-4 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                        <span className="text-xs font-bold text-[#1E3A8A]">Edit Store Details</span>
                        <button
                          type="button"
                          onClick={() => setIsEditingBilledBy(false)}
                          className="px-3 py-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">Business / Store Name</label>
                          <input
                            type="text"
                            value={billedByName}
                            onChange={e => setBilledByName(e.target.value)}
                            placeholder="Store Name"
                            className="w-full mt-0.5 px-3 py-1.5 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs font-semibold text-slate-900 outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">Official Address</label>
                          <textarea
                            rows={3}
                            value={billedByAddress}
                            onChange={e => setBilledByAddress(e.target.value)}
                            placeholder="Official Address"
                            className="w-full h-20 mt-0.5 px-3 py-2 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs text-slate-700 outline-none resize-none"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">Phone Number</label>
                            <input
                              type="text"
                              value={billedByPhone}
                              onChange={e => handlePhoneChange(e.target.value, setBilledByPhone)}
                              placeholder="+91..."
                              className="w-full mt-0.5 px-3 py-1.5 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs text-slate-700 outline-none"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">GSTIN (Optional)</label>
                            <input
                              type="text"
                              value={billedByGstin}
                              onChange={e => setBilledByGstin(e.target.value)}
                              placeholder="GSTIN"
                              className="w-full mt-0.5 px-3 py-1.5 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs text-slate-700 outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Card 2: Billed To (Same bg as Billed By, No Border) */}
                <div className="p-5 rounded-2xl bg-[#EFF6FF] shadow-xs space-y-4 relative transition-all hover:shadow-sm">
                  <div className="absolute -top-10 -right-10 w-28 h-28 bg-blue-500/10 rounded-full blur-2xl pointer-events-none" />

                  {/* Header with Icon and Badge */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shadow-xs">
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-[#0F172A] leading-tight">Billed To</h3>
                        <p className="text-[11px] font-semibold text-[#2563EB]">Client / Customer Details</p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-100/80 text-[#1E3A8A] tracking-wide uppercase">
                      Recipient
                    </span>
                  </div>

                  {/* B2B Bridge Partner Badge */}
                  {isBridgeEnabled && (
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/90 text-[11px] text-emerald-800">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="font-semibold">
                        {billedToName.toLowerCase().includes("bft") || billedToName.toLowerCase().includes("tea") || billedToName.toLowerCase().includes("navalur")
                          ? "Connected CounterCub Cafe (BFT Navalur) — 1-Click stock inward & settlement active"
                          : "B2B Supply Bridge active for connected partner cafes"}
                      </span>
                    </div>
                  )}

                  {/* Clean Dropdown Selector */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpenCustomerDropdown(!openCustomerDropdown)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white/95 hover:bg-blue-50/40 rounded-xl border border-blue-100 hover:border-blue-200 focus:border-[#2563EB] text-xs font-semibold text-slate-800 transition-all shadow-2xs cursor-pointer"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <Users className="w-4 h-4 text-blue-500 shrink-0" />
                        <span className="truncate">{billedToName || "Select client from directory..."}</span>
                      </div>
                      <ChevronDown className={cn("w-4 h-4 text-blue-400 shrink-0 ml-2 transition-transform duration-150", openCustomerDropdown && "rotate-180 text-[#2563EB]")} />
                    </button>

                    {openCustomerDropdown && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setOpenCustomerDropdown(false)} />
                        <div className="absolute left-0 top-full mt-1.5 w-full bg-white border border-blue-100 shadow-2xl rounded-xl p-1.5 z-50 animate-in fade-in zoom-in-95 max-h-60 overflow-y-auto divide-y divide-blue-50 scrollbar-thin">
                          <div className="p-1 text-[10px] font-bold text-blue-500 uppercase tracking-wider">
                            Saved Client Directory
                          </div>
                          <div className="py-1 space-y-0.5">
                            {savedCustomers.length === 0 ? (
                              <div className="px-3 py-3 text-[11px] text-slate-400 text-center">
                                No saved clients yet. Click &quot;Add New Client&quot; below.
                              </div>
                            ) : (
                              savedCustomers.map(cust => (
                                <div
                                  key={cust.id}
                                  onClick={() => {
                                    setSelectedCustomerId(cust.id);
                                    setBilledToName(cust.name);
                                    setBilledToAddress(cust.address || "");
                                    setBilledToPhone(cust.phone || "");
                                    setBilledToGstin(cust.gstin || "");
                                    setIsEditingBilledTo(false);
                                    setOpenCustomerDropdown(false);
                                  }}
                                  className={cn(
                                    "w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer group",
                                    selectedCustomerId === cust.id ? "bg-blue-50 text-[#1E3A8A] font-bold border-l-2 border-[#2563EB]" : "text-slate-800 hover:bg-blue-50/50"
                                  )}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="font-bold text-[#0F172A] truncate">{cust.name}</div>
                                    {cust.phone && <div className="text-[10px] text-slate-400 truncate">{cust.phone}</div>}
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {selectedCustomerId === cust.id && <Check className="w-3.5 h-3.5 text-[#2563EB] mr-0.5" />}
                                    <button
                                      type="button"
                                      title={`Edit ${cust.name}`}
                                      onClick={e => {
                                        e.stopPropagation();
                                        setSelectedCustomerId(cust.id);
                                        setBilledToName(cust.name);
                                        setBilledToAddress(cust.address || "");
                                        setBilledToPhone(cust.phone || "");
                                        setBilledToGstin(cust.gstin || "");
                                        setIsEditingBilledTo(true);
                                        setOpenCustomerDropdown(false);
                                      }}
                                      className="p-1 rounded-md text-slate-400 hover:text-[#2563EB] hover:bg-blue-100/70 transition-colors cursor-pointer"
                                    >
                                      <Edit2 className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      title={`Delete ${cust.name}`}
                                      onClick={e => {
                                        e.stopPropagation();
                                        setOpenCustomerDropdown(false);
                                        deleteCustomerFromDirectory(cust);
                                      }}
                                      className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                          <div className="pt-1.5 space-y-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCustomerId("__new__");
                                setBilledToName("");
                                setBilledToAddress("");
                                setBilledToPhone("");
                                setBilledToGstin("");
                                setIsEditingBilledTo(true);
                                setOpenCustomerDropdown(false);
                              }}
                              className="w-full text-left px-3 py-2 rounded-lg text-xs font-bold text-[#2563EB] hover:bg-blue-50 flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add New Client</span>
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Sub-Card */}
                  {!isEditingBilledTo ? (
                    <div className="rounded-xl border border-blue-100 bg-white/90 p-4 shadow-2xs min-h-[135px] flex flex-col justify-between space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-bold text-[#0F172A]">
                            {billedToName || "No Client Selected"}
                          </h4>
                          <button
                            type="button"
                            onClick={() => setIsEditingBilledTo(true)}
                            className="text-[#2563EB] hover:text-[#1D4ED8] bg-blue-50 hover:bg-blue-100/80 px-2.5 py-1 rounded-lg font-bold text-xs inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed min-h-[44px] max-w-xl">
                          {billedToAddress || "No address provided. Click Edit to add address."}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 text-[11px] border-t border-slate-100">
                        {billedToPhone && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50/70 border border-blue-100 text-[#1E3A8A] font-semibold">
                            <Phone className="w-3 h-3 text-[#2563EB]" />
                            <span>{billedToPhone}</span>
                          </span>
                        )}
                        {billedToGstin && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-slate-700 font-semibold">
                            <Receipt className="w-3 h-3 text-slate-400" />
                            <span>GSTIN: <strong>{billedToGstin}</strong></span>
                          </span>
                        )}
                        {!billedToPhone && !billedToGstin && (
                          <span className="text-slate-400 italic">No contact information added</span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-blue-200 bg-white p-4 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between border-b border-blue-100 pb-2 gap-2">
                        <span className="text-xs font-bold text-[#1E3A8A]">
                          {selectedCustomerId === "__new__" ? "Add New Client" : "Edit Client Details"}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {selectedCustomerId && selectedCustomerId !== "__new__" && selectedCustomerId !== "__custom__" && (
                            <button
                              type="button"
                              onClick={() => {
                                const target = savedCustomers.find(c => c.id === selectedCustomerId);
                                if (target) deleteCustomerFromDirectory(target);
                              }}
                              className="px-2.5 py-1 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              setIsEditingBilledTo(false);
                              if (billedToName.trim()) {
                                await saveCustomerToDirectory(billedToName, billedToAddress, billedToPhone, billedToGstin, selectedCustomerId);
                                toast({ title: "Client Saved", description: `${billedToName.trim()} synced to Supabase.`, variant: "success" });
                              }
                            }}
                            className="px-3 py-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                          >
                            Done
                          </button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">Client Name *</label>
                          <input
                            type="text"
                            value={billedToName}
                            onChange={e => setBilledToName(e.target.value)}
                            placeholder="Client / Company Name"
                            className="w-full mt-0.5 px-3 py-1.5 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs font-semibold text-slate-900 outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">Billing Address</label>
                          <textarea
                            rows={3}
                            value={billedToAddress}
                            onChange={e => setBilledToAddress(e.target.value)}
                            placeholder="Address..."
                            className="w-full h-20 mt-0.5 px-3 py-2 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs text-slate-700 outline-none resize-none"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">Phone</label>
                            <input
                              type="text"
                              value={billedToPhone}
                              onChange={e => handlePhoneChange(e.target.value, setBilledToPhone)}
                              placeholder="+91..."
                              className="w-full mt-0.5 px-3 py-1.5 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs text-slate-700 outline-none"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-[#1E3A8A] uppercase">GSTIN</label>
                            <input
                              type="text"
                              value={billedToGstin}
                              onChange={e => setBilledToGstin(e.target.value)}
                              placeholder="GSTIN"
                              className="w-full mt-0.5 px-3 py-1.5 bg-white rounded-lg border border-slate-200 focus:border-[#2563EB] focus:ring-1 focus:ring-blue-500/20 text-xs text-slate-700 outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Dynamic Items Table (Refined @ui-ux-pro-max Responsive Styling) */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-xs mt-1">
                <div className="w-full">
                  <div className="w-full">
                    {/* Desktop Table Header */}
                    <div className="bg-[#2563EB] text-white px-4 py-3.5 min-h-[46px] text-xs font-bold uppercase tracking-wider hidden md:grid md:grid-cols-[1fr_80px_90px_100px_120px_80px] gap-3 items-center rounded-t-xl shadow-xs">
                      <div className="text-left pl-2">Item</div>
                      <div className="text-center">Quantity</div>
                      <div className="text-center">Unit</div>
                      <div className="text-center">Rate (₹)</div>
                      <div className="text-center">Amount (₹)</div>
                      <div className="text-center"></div>
                    </div>

                    {/* Mobile Only Header */}
                    <div className="bg-[#2563EB] text-white px-4 py-3 min-h-[44px] text-xs font-bold uppercase tracking-wider flex md:hidden items-center justify-between rounded-t-xl shadow-xs">
                      <div className="pl-1">Item</div>
                      <div className="text-[11px] font-semibold text-white/90">{items.length} {items.length === 1 ? "line item" : "line items"}</div>
                    </div>

                    {/* Table Rows: Stacked on Mobile, Grid on Desktop */}
                    <div className="p-2 space-y-2 md:space-y-1.5 bg-white">
                      {items.map((row, idx) => {
                        const isRowActive = openCatalogRowId === row.id || openUnitRowId === row.id;
                        return (
                          <div
                            key={row.id}
                            className={cn(
                              "flex flex-col md:grid md:grid-cols-[1fr_80px_90px_100px_120px_80px] gap-2.5 md:gap-3 items-stretch md:items-center p-3 md:px-2 md:py-2 rounded-lg border border-[#E2E8F0] md:border-transparent transition-colors",
                              idx % 2 === 1 ? "bg-[#EFF6FF]/70 hover:bg-[#EFF6FF]" : "bg-white hover:bg-[#EFF6FF]/30",
                              isRowActive ? "relative z-30" : "relative z-0"
                            )}
                          >
                            {/* Item Name with Single Input & Autocomplete Dropdown */}
                            <div className="relative min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#2563EB] md:text-[#64748B] text-xs w-4 shrink-0 text-center">{idx + 1}.</span>
                                <div className="relative flex-1 min-w-0">
                                  <input
                                    type="text"
                                    value={row.name}
                                    onFocus={() => setOpenCatalogRowId(row.id)}
                                    onClick={() => setOpenCatalogRowId(row.id)}
                                    onChange={(e) => {
                                      updateRow(row.id, "name", e.target.value);
                                      setOpenCatalogRowId(row.id);
                                    }}
                                    placeholder="Type item name or search menu..."
                                    className="w-full px-3 py-2 bg-white rounded-lg border border-[#E2E8F0] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB]/20 outline-none text-xs font-semibold text-[#0F172A] transition-all placeholder:text-[#94A3B8]"
                                  />

                                  {/* Autocomplete Dropdown Suggestions Popover */}
                                  {openCatalogRowId === row.id && (
                                    <>
                                      <div
                                        className="fixed inset-0 z-40"
                                        onClick={() => setOpenCatalogRowId(null)}
                                      />
                                      <div className="absolute left-0 top-full mt-1.5 w-full min-w-[280px] max-h-64 overflow-y-auto bg-white border border-[#E2E8F0] shadow-2xl z-50 rounded-xl divide-y divide-[#E2E8F0] animate-in fade-in zoom-in-95 scrollbar-thin">
                                        <div className="sticky top-0 bg-[#EFF6FF] text-[10px] font-bold text-[#1E3A8A] uppercase tracking-wider flex items-center justify-between border-b border-[#DBEAFE] px-3.5 py-1.5 z-10">
                                          <span>Select from Catalog</span>
                                          <button
                                            type="button"
                                            onMouseDown={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              setOpenCatalogRowId(null);
                                              setShowCatalogModal(true);
                                            }}
                                            className="text-[10px] font-bold text-[#2563EB] hover:text-[#1D4ED8] hover:underline cursor-pointer normal-case tracking-normal"
                                          >
                                            + Add / Manage
                                          </button>
                                        </div>
                                        {catalog
                                          .filter(c => !row.name.trim() || c.name.toLowerCase().includes(row.name.toLowerCase()))
                                          .map(c => (
                                            <div
                                              key={c.id}
                                              onMouseDown={(e) => {
                                                e.preventDefault();
                                                handleSelectCatalogItem(row.id, c.name, c.price);
                                                setOpenCatalogRowId(null);
                                              }}
                                              className="w-full px-3.5 py-2.5 text-left hover:bg-[#EFF6FF]/60 flex items-center justify-between gap-2 text-xs cursor-pointer group transition-colors"
                                            >
                                              <span className="font-bold text-[#0F172A] group-hover:text-[#2563EB] truncate">{c.name}</span>
                                              <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="text-[11px] font-bold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] px-2 py-0.5 rounded-md">₹{c.price}</span>
                                                <button
                                                  type="button"
                                                  title={`Remove ${c.name} from catalog`}
                                                  onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    handleRemoveCatalogItem(c.id);
                                                  }}
                                                  className="p-1 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors opacity-100 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        {row.name.trim() && !catalog.some(c => c.name.toLowerCase() === row.name.trim().toLowerCase()) && (
                                          <button
                                            type="button"
                                            onMouseDown={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              handleAddCatalogItem(row.name, row.rate || 0);
                                              setOpenCatalogRowId(null);
                                            }}
                                            className="w-full px-3.5 py-2.5 text-left bg-[#EFF6FF]/50 hover:bg-[#EFF6FF] flex items-center justify-between text-xs font-bold text-[#2563EB] cursor-pointer transition-colors"
                                          >
                                            <span className="flex items-center gap-1.5 truncate">
                                              <Plus className="w-3.5 h-3.5 shrink-0" />
                                              <span className="truncate">Add &ldquo;{row.name.trim()}&rdquo; to Catalog</span>
                                            </span>
                                            <span className="text-[11px] text-[#64748B] shrink-0">₹{row.rate || 0}</span>
                                          </button>
                                        )}
                                        {catalog.length === 0 && !row.name.trim() && (
                                          <div className="px-3.5 py-3 text-xs text-[#64748B] italic">
                                            No catalog items yet. Click &ldquo;+ Add / Manage&rdquo; above.
                                          </div>
                                        )}
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                          {/* Mobile Fields Container (Quantity, Unit, Rate) */}
                          <div className="grid grid-cols-3 gap-2 md:contents">
                            {/* Quantity */}
                            <div className="space-y-0.5 md:space-y-0">
                              <span className="text-[10px] font-bold text-[#64748B] uppercase md:hidden block">Qty</span>
                              <input
                                type="number"
                                min="1"
                                value={row.qty === 0 ? "" : row.qty}
                                onFocus={e => e.target.select()}
                                onChange={e => {
                                  const val = e.target.value;
                                  if (val === "") {
                                    updateRow(row.id, "qty", 0);
                                  } else {
                                    const parsed = Number(val);
                                    updateRow(row.id, "qty", isNaN(parsed) ? 1 : Math.max(1, parsed));
                                  }
                                }}
                                onBlur={() => {
                                  if (!row.qty || row.qty < 1) {
                                    updateRow(row.id, "qty", 1);
                                  }
                                }}
                                className="w-full px-2 py-2 bg-white rounded-lg border border-[#E2E8F0] focus:border-[#2563EB] text-center font-bold text-xs text-[#0F172A] outline-none transition-colors"
                              />
                            </div>

                            {/* Unit Custom Dropdown */}
                            <div className="space-y-0.5 md:space-y-0">
                              <span className="text-[10px] font-bold text-[#64748B] uppercase md:hidden block">Unit</span>
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={() => setOpenUnitRowId(openUnitRowId === row.id ? null : row.id)}
                                  className="w-full flex items-center justify-between px-2.5 py-2 bg-white hover:bg-slate-50 rounded-lg border border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB] text-xs font-semibold text-[#0F172A] transition-all shadow-2xs cursor-pointer"
                                >
                                  <span className="truncate">{row.unit || "Unit"}</span>
                                  <ChevronDown className={cn("w-3.5 h-3.5 text-[#64748B] shrink-0 ml-1 transition-transform duration-150", openUnitRowId === row.id && "rotate-180 text-[#2563EB]")} />
                                </button>

                                {openUnitRowId === row.id && (
                                  <>
                                    <div className="fixed inset-0 z-40" onClick={() => setOpenUnitRowId(null)} />
                                    <div className="absolute left-0 top-full mt-1 w-28 bg-white border border-[#E2E8F0] shadow-2xl rounded-xl p-1 z-50 animate-in fade-in zoom-in-95 space-y-0.5">
                                      {DEFAULT_UNITS.map(u => (
                                        <button
                                          key={u}
                                          type="button"
                                          onClick={() => {
                                            updateRow(row.id, "unit", u);
                                            setOpenUnitRowId(null);
                                          }}
                                          className={cn(
                                            "w-full text-left px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer",
                                            row.unit === u ? "bg-[#EFF6FF] text-[#1E3A8A] font-bold" : "text-[#0F172A] hover:bg-slate-50"
                                          )}
                                        >
                                          <span>{u}</span>
                                          {row.unit === u && <Check className="w-3 h-3 text-[#2563EB]" />}
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Rate (Centered & Auto-Populated) */}
                            <div className="space-y-0.5 md:space-y-0">
                              <span className="text-[10px] font-bold text-[#64748B] uppercase md:hidden block">Rate (₹)</span>
                              <input
                                type="number"
                                min="0"
                                value={row.rate || ""}
                                onChange={e => updateRow(row.id, "rate", Number(e.target.value))}
                                placeholder="0"
                                className="w-full px-2 py-2 bg-white rounded-lg border border-[#E2E8F0] focus:border-[#2563EB] text-center font-bold text-xs text-[#0F172A] outline-none transition-colors"
                              />
                            </div>
                          </div>

                          {/* Mobile Bottom Bar: Amount & Actions */}
                          <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0] md:border-0 md:pt-0 md:contents">
                            {/* Amount (Center Aligned to match header) */}
                            <div className="text-center flex items-center justify-center gap-1.5 md:block">
                              <span className="text-[11px] font-bold text-[#64748B] uppercase md:hidden inline">Amount:</span>
                              <span className="font-black text-xs sm:text-sm text-[#0F172A] inline md:block truncate text-center">
                                ₹{row.amount.toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                              </span>
                            </div>

                            {/* Actions: Reorder Arrows & Delete Button */}
                            <div className="flex items-center justify-end md:justify-center gap-1">
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => moveRow(idx, "up")}
                                  disabled={idx === 0}
                                  className="p-1 text-[#64748B] hover:text-[#0F172A] disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                  title="Move Up"
                                >
                                  <ChevronUp className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveRow(idx, "down")}
                                  disabled={idx === items.length - 1}
                                  className="p-1 text-[#64748B] hover:text-[#0F172A] disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                  title="Move Down"
                                >
                                  <ChevronDown className="w-4 h-4" />
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => removeRow(row.id)}
                                className="p-1 text-[#64748B] hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                title="Delete item row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                        );
                      })}
                    </div>

                    {/* Add New Line & Manage Catalog Buttons */}
                    <div className="p-3 bg-[#F8FAFC] border-t border-[#E2E8F0] rounded-b-xl flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={addNewRow}
                        className="flex-1 py-2.5 border-2 border-dashed border-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] text-[#64748B] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer bg-white hover:bg-[#EFF6FF]/40"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add New Line</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCatalogModal(true)}
                        className="sm:w-auto px-4 py-2.5 border border-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] text-[#475569] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer bg-white hover:bg-[#EFF6FF]/40"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        <span>Manage Catalog ({catalog.length})</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Section: Bank/UPI on Left, Calculations & Signature on Right with Grey Card Backgrounds */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-4">
                {/* Left Column: Bank & UPI Cards */}
                <div className="space-y-4">
                  {/* Bank Details Card */}
                  <div className="p-5 rounded-[12px] bg-zinc-50/80 border border-zinc-200/90 space-y-3.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-zinc-900 border-b border-dashed border-zinc-700 pb-0.5 inline-block">
                          Bank Account Details
                        </span>
                        <span className="text-zinc-500 text-[11px] font-normal ml-1.5">(Optional)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowBankDetails(!showBankDetails)}
                        className="text-xs font-bold text-[#8B5CF6] hover:underline cursor-pointer"
                      >
                        {showBankDetails ? "Hide" : "Add Bank Account"}
                      </button>
                    </div>

                    {showBankDetails && (
                      <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                        <input
                          placeholder="Bank Name (e.g. HDFC Bank)"
                          value={bankDetails.bankName}
                          onChange={e => setBankDetails(p => ({ ...p, bankName: e.target.value }))}
                          className="px-3 py-1.5 bg-white rounded-[8px] border border-zinc-200 text-xs"
                        />
                        <input
                          placeholder="Account No"
                          value={bankDetails.accountNo}
                          onChange={e => setBankDetails(p => ({ ...p, accountNo: e.target.value }))}
                          className="px-3 py-1.5 bg-white rounded-[8px] border border-zinc-200 text-xs"
                        />
                        <input
                          placeholder="IFSC Code"
                          value={bankDetails.ifsc}
                          onChange={e => setBankDetails(p => ({ ...p, ifsc: e.target.value }))}
                          className="px-3 py-1.5 bg-white rounded-[8px] border border-zinc-200 text-xs"
                        />
                        <input
                          placeholder="Branch Name"
                          value={bankDetails.branch}
                          onChange={e => setBankDetails(p => ({ ...p, branch: e.target.value }))}
                          className="px-3 py-1.5 bg-white rounded-[8px] border border-zinc-200 text-xs"
                        />
                      </div>
                    )}
                  </div>

                  {/* UPI Details Card */}
                  <div className="p-5 rounded-[12px] bg-zinc-50/80 border border-zinc-200/90 space-y-3.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-zinc-900 border-b border-dashed border-zinc-700 pb-0.5 inline-block">
                          UPI Payment Details
                        </span>
                        <span className="text-zinc-500 text-[11px] font-normal ml-1.5">(Optional)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!showUpiDetails && !upiDetails.upiId && !upiDetails.qrUrl) {
                            setUpiDetails({
                              upiId: business?.upi_id || "",
                              payeeName: upiDetails.payeeName || billedByName || business?.name || "",
                              qrUrl: business?.upi_qr_url || "",
                            });
                          }
                          setShowUpiDetails(!showUpiDetails);
                        }}
                        className="text-xs font-bold text-[#8B5CF6] hover:underline cursor-pointer"
                      >
                        {showUpiDetails ? "Hide" : "Add UPI & QR"}
                      </button>
                    </div>

                    {showUpiDetails && (
                      <div className="space-y-3 pt-1">
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <input
                            placeholder="UPI ID (e.g. shop@okaxis)"
                            value={upiDetails.upiId}
                            onChange={e => setUpiDetails(p => ({ ...p, upiId: e.target.value }))}
                            className="px-3 py-1.5 bg-white rounded-[8px] border border-zinc-200 text-xs"
                          />
                          <input
                            placeholder="Payee Name"
                            value={upiDetails.payeeName}
                            onChange={e => setUpiDetails(p => ({ ...p, payeeName: e.target.value }))}
                            className="px-3 py-1.5 bg-white rounded-[8px] border border-zinc-200 text-xs"
                          />
                        </div>

                        {/* Optional UPI QR Code */}
                        <div className="p-3 rounded-[10px] bg-white border border-zinc-200 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-14 h-14 rounded-lg bg-zinc-50 border border-zinc-200 flex items-center justify-center overflow-hidden shrink-0">
                              {upiDetails.qrUrl ? (
                                <img
                                  src={upiDetails.qrUrl}
                                  alt="UPI Payment QR"
                                  className="w-full h-full object-contain p-1"
                                />
                              ) : (
                                <QrCode className="w-6 h-6 text-zinc-300" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-zinc-900">UPI Payment QR Code</div>
                              <p className="text-[11px] text-zinc-500">
                                {upiDetails.qrUrl
                                  ? "Included in invoice PDF for quick scan & pay."
                                  : "Optional — use your store QR or upload one."}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                            {!upiDetails.qrUrl && business?.upi_qr_url && (
                              <button
                                type="button"
                                onClick={() => setUpiDetails(p => ({ ...p, qrUrl: business.upi_qr_url || "" }))}
                                className="px-2.5 py-1.5 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE] text-[11px] font-bold transition cursor-pointer"
                              >
                                Use Store QR
                              </button>
                            )}
                            <label className="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer">
                              <Upload className="w-3 h-3" />
                              <span>{upiDetails.qrUrl ? "Change" : "Upload QR"}</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/jpg,image/webp"
                                className="hidden"
                                onChange={e => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  const reader = new FileReader();
                                  reader.onload = async ev => {
                                    const src = ev.target?.result as string;
                                    if (!src) return;
                                    const extracted = await extractQrFromImage(src);
                                    if (extracted.detected && extracted.croppedDataUrl) {
                                      setUpiDetails(p => ({
                                        upiId: p.upiId || extracted.upiId || "",
                                        payeeName: p.payeeName || extracted.payeeName || billedByName || business?.name || "",
                                        qrUrl: extracted.croppedDataUrl!,
                                      }));
                                      toast({
                                        title: "QR Auto-Cropped! 📲",
                                        description: "Extracted only the clean QR code with original pixel sharpness.",
                                        variant: "success",
                                      });
                                      return;
                                    }
                                    setCropperState({
                                      isOpen: true,
                                      imageSrc: src,
                                      cropType: "upi_qr",
                                      aspectRatio: 1,
                                      title: "Crop Payment QR Code (1:1 Square)",
                                      minSize: 80,
                                    });
                                  };
                                  reader.readAsDataURL(file);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                            {upiDetails.qrUrl && (
                              <button
                                type="button"
                                onClick={() => setUpiDetails(p => ({ ...p, qrUrl: "" }))}
                                className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Remove QR from this invoice"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Total in Words Display */}
                  <div className="p-4 rounded-[12px] bg-zinc-50/80 border border-zinc-200/90 text-xs shadow-2xs">
                    <span className="font-bold text-zinc-700 uppercase tracking-wider text-[10px] border-b border-dashed border-zinc-500 pb-0.5 inline-block">Total (in words)</span>
                    <p className="font-bold text-zinc-900 mt-2 uppercase leading-snug">
                      {totalInWords}
                    </p>
                  </div>
                </div>

                {/* Right Column: Amount Calculations & Signature */}
                <div className="space-y-6">
                  {/* Financial Breakdown */}
                  <div className="space-y-3 text-xs text-zinc-700 bg-zinc-50/80 p-5 rounded-[12px] border border-zinc-200/90 shadow-2xs">
                    <div className="flex justify-between items-center font-medium">
                      <span className="font-bold text-zinc-700">Subtotal / Amount</span>
                      <span className="font-bold text-zinc-900 text-sm">₹{calculatedSubtotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                    </div>

                    {/* GST Display with Rate Selector & Remove Button */}
                    {enableGst && (
                      <div className="flex justify-between items-center py-1.5 border-b border-zinc-200">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-zinc-800 text-xs">GST</span>
                          {/* GST Rate Custom Dropdown */}
                          <div className="relative inline-flex items-center">
                            <button
                              type="button"
                              onClick={() => setOpenGstDropdown(!openGstDropdown)}
                              className="flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-zinc-50 rounded-[8px] border border-zinc-200 hover:border-zinc-300 text-xs font-bold text-zinc-800 transition-all shadow-2xs cursor-pointer"
                            >
                              <span>@ {taxRate}% GST</span>
                              <ChevronDown className={cn("w-3 h-3 text-zinc-400 transition-transform duration-150", openGstDropdown && "rotate-180 text-indigo-600")} />
                            </button>

                            {openGstDropdown && (
                              <>
                                <div className="fixed inset-0 z-40" onClick={() => setOpenGstDropdown(false)} />
                                <div className="absolute left-0 top-full mt-1 w-28 bg-white border border-zinc-200 shadow-xl rounded-[10px] p-1 z-50 animate-in fade-in zoom-in-95 space-y-0.5">
                                  {[5, 12, 18, 28].map(rate => (
                                    <button
                                      key={rate}
                                      type="button"
                                      onClick={() => {
                                        setTaxRate(rate);
                                        setOpenGstDropdown(false);
                                      }}
                                      className={cn(
                                        "w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs font-bold flex items-center justify-between transition-colors cursor-pointer",
                                        taxRate === rate ? "bg-indigo-50 text-indigo-700" : "text-zinc-700 hover:bg-zinc-50"
                                      )}
                                    >
                                      <span>@ {rate}%</span>
                                      {taxRate === rate && <Check className="w-3 h-3 text-indigo-600" />}
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-emerald-600 text-xs">+ ₹{calculatedTax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                          <button
                            type="button"
                            onClick={() => setEnableGst(false)}
                            className="p-1 text-zinc-400 hover:text-rose-600 cursor-pointer transition-colors"
                            title="Remove GST"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Dynamic Adjustments List with Clickable + / - Toggle */}
                    {adjustments.map((adj) => (
                      <div
                        key={adj.id}
                        className="flex items-center justify-between gap-3 py-1.5 border-b border-zinc-200"
                      >
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          {adj.key === "custom" ? (
                            <input
                              type="text"
                              value={adj.label}
                              onChange={e => updateAdjustment(adj.id, "label", e.target.value)}
                              placeholder="Custom adjustment label..."
                              className="w-full bg-transparent font-bold text-xs text-zinc-900 outline-none border-0 border-b border-zinc-300 focus:border-zinc-800 rounded-none py-0.5"
                            />
                          ) : (
                            <span className="font-bold text-zinc-800 text-xs">{adj.label}</span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {/* Fixed Static Sign Badge: Minus for deductions, Plus for additions */}
                          <span
                            className={cn(
                              "px-2.5 py-1 rounded-[6px] text-xs font-black select-none",
                              adj.type === "addition"
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                : "bg-rose-100 text-rose-800 border border-rose-300"
                            )}
                          >
                            {adj.type === "addition" ? "+ ₹" : "- ₹"}
                          </span>

                          <input
                            type="number"
                            min="0"
                            value={adj.amount || ""}
                            onChange={e => updateAdjustment(adj.id, "amount", Math.max(0, Number(e.target.value) || 0))}
                            placeholder="0"
                            className="w-24 text-right bg-white border border-zinc-200 focus:border-zinc-800 rounded-[6px] font-bold text-xs text-zinc-900 outline-none px-2 py-1"
                          />

                          <button
                            type="button"
                            onClick={() => removeAdjustment(adj.id)}
                            className="p-1 text-zinc-400 hover:text-rose-600 cursor-pointer transition-colors ml-1"
                            title="Remove field"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}

                    {/* Quick Add-on Buttons with Fixed Defined Signs */}
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      {!enableGst && (
                        <button
                          type="button"
                          onClick={() => setEnableGst(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 transition-colors cursor-pointer"
                        >
                          <Percent className="w-3 h-3" /> Add GST (+ ₹)
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => addAdjustment("Discount", 0, "discount", "deduction")}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 transition-colors cursor-pointer"
                      >
                        <Tag className="w-3 h-3" /> Add Discount (- ₹)
                      </button>

                      <button
                        type="button"
                        onClick={() => addAdjustment("TDS Deduction", 0, "tds", "deduction")}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 transition-colors cursor-pointer"
                      >
                        <Receipt className="w-3 h-3" /> Add TDS (- ₹)
                      </button>

                      <button
                        type="button"
                        onClick={() => addAdjustment("Extra Charge", 0, "custom", "addition")}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Add Extra Charge (+ ₹)
                      </button>

                      <button
                        type="button"
                        onClick={() => addAdjustment("Custom Deduction", 0, "custom", "deduction")}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 transition-colors cursor-pointer"
                      >
                        <PlusCircle className="w-3 h-3" /> Add Deduction (- ₹)
                      </button>
                    </div>

                    {/* Grand Total */}
                    <div className="pt-3 border-t-2 border-black flex justify-between items-baseline text-sm font-black text-black">
                      <span>Total Amount</span>
                      <span className="text-xl font-black text-black">
                        ₹{calculatedGrandTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>

                  {/* Signature Box */}
                  <div className="p-4 rounded-[12px] bg-zinc-50/80 border border-zinc-200/90 space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-zinc-900 border-b border-dashed border-zinc-700 pb-0.5 inline-block">
                          Authorised Signature
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="cursor-pointer text-[11px] font-bold text-[#2563EB] hover:underline flex items-center gap-1">
                          <Upload className="w-3 h-3" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/png, image/jpeg, image/jpg, image/webp"
                            className="hidden"
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (file) {
                                const reader = new FileReader();
                                reader.onload = ev => {
                                  setCropperState({
                                    isOpen: true,
                                    imageSrc: ev.target?.result as string,
                                    cropType: "signature",
                                    aspectRatio: 1,
                                    title: "Crop Authorised Signature (1:1 Square)",
                                    minSize: 80
                                  });
                                };
                                reader.readAsDataURL(file);
                              }
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setSignatureUrl("/default-signature.svg")}
                          className="text-[11px] text-zinc-400 hover:text-zinc-600 font-bold cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    {/* Square Signature Container */}
                    <div className="w-32 h-32 mx-auto bg-white rounded-xl border border-dashed border-blue-200 hover:border-blue-400 transition-colors flex items-center justify-center overflow-hidden p-2 shadow-2xs">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={signatureUrl || "/default-signature.svg"}
                        alt="Signature"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <p className="text-center text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Authorised Signatory</p>
                  </div>

                  {/* Actions: Download PDF & Save Invoice */}
                  <div className="flex flex-col sm:flex-row items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleDownloadCurrentPdf}
                      className="w-full sm:flex-1 py-3 px-4 bg-white border border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 rounded-xl text-xs sm:text-sm font-semibold shadow-2xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#2563EB]" />
                      <span>Download PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSaveInvoice}
                      disabled={isSaving}
                      className="w-full sm:flex-1 py-3 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-xl text-xs sm:text-sm font-semibold shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer hover:shadow-md"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Saving...</span>
                        </>
                      ) : (
                        <>
                          <Save className="w-4 h-4" />
                          <span>Save Invoice</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Watermark / Branding Footer */}
                  <p className="text-center text-[11px] font-bold text-slate-400 tracking-wider uppercase pt-2">
                    Powered by CounterCub
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* Invoice Catalog Manager Modal */}
      {showCatalogModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Invoice Item Catalog</h3>
                <p className="text-[11px] text-[#64748B]">Add or remove items for the Invoice Generator dropdown</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCatalogModal(false)}
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Add New Product Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const ok = handleAddCatalogItem(newCatalogName, Number(newCatalogPrice || 0));
                if (ok) {
                  setNewCatalogName("");
                  setNewCatalogPrice("");
                }
              }}
              className="p-4 border-b border-[#E2E8F0] bg-white space-y-2.5"
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">Add New Product</div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newCatalogName}
                  onChange={(e) => setNewCatalogName(e.target.value)}
                  placeholder="Product name (e.g. Cold Coffee)"
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E2E8F0] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB]/20 outline-none text-xs font-semibold text-[#0F172A]"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newCatalogPrice}
                  onChange={(e) => setNewCatalogPrice(e.target.value)}
                  placeholder="Rate (₹)"
                  className="w-full sm:w-28 px-3 py-2 rounded-lg border border-[#E2E8F0] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB]/20 outline-none text-xs font-semibold text-[#0F172A]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </form>

            {/* Search & List */}
            <div className="px-4 pt-3 pb-2 border-b border-[#E2E8F0] bg-[#F8FAFC]/60">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder={`Search ${catalog.length} catalog items...`}
                  className="w-full pl-8 pr-3 py-1.5 bg-white rounded-lg border border-[#E2E8F0] focus:border-[#2563EB] outline-none text-xs text-[#0F172A]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
              {catalog
                .filter(c => !catalogSearch.trim() || c.name.toLowerCase().includes(catalogSearch.toLowerCase()))
                .map(c => (
                  <div key={c.id} className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#0F172A] truncate">{c.name}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-bold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] px-2 py-0.5 rounded-md">
                        ₹{c.price}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCatalogItem(c.id)}
                        title={`Remove ${c.name}`}
                        className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              {catalog.filter(c => !catalogSearch.trim() || c.name.toLowerCase().includes(catalogSearch.toLowerCase())).length === 0 && (
                <div className="p-6 text-center text-xs text-[#64748B]">
                  No catalog items match your search.
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
              <button
                type="button"
                onClick={handleResetCatalog}
                className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] underline cursor-pointer"
              >
                Reset to Store Defaults
              </button>
              <button
                type="button"
                onClick={() => setShowCatalogModal(false)}
                className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Cropper Modal */}
      <ImageCropperModal
        isOpen={cropperState.isOpen}
        imageSrc={cropperState.imageSrc}
        cropType={cropperState.cropType}
        aspectRatio={cropperState.aspectRatio}
        title={cropperState.title}
        minSize={cropperState.minSize}
        onClose={() => setCropperState(prev => ({ ...prev, isOpen: false }))}
        onCropComplete={croppedUrl => {
          if (cropperState.cropType === "logo") setLogoUrl(croppedUrl);
          else if (cropperState.cropType === "upi_qr") setUpiDetails(p => ({ ...p, qrUrl: croppedUrl }));
          else setSignatureUrl(croppedUrl);
        }}
      />
    </div>
  );
}



