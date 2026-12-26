import type { ImportChannel, ImportEntityType } from "./types";

export type SmartImportSegmentId =
  | "products"
  | "customers"
  | "invoices"
  | "expenses"
  | "inventory"
  | "payments"
  | "workbook";

export interface SmartImportSegmentDef {
  id: SmartImportSegmentId;
  entityType: ImportEntityType | null; // null = multi-sheet auto-detect workbook
  title: string;
  shortTitle: string;
  description: string;
  requiredSummary: string;
  colorScheme: "emerald" | "purple" | "blue" | "amber" | "cyan" | "indigo" | "slate";
  channels: ImportChannel[];
  /** Per-channel labels and destination routes after completion */
  channelMeta: Partial<
    Record<
      ImportChannel,
      {
        title?: string;
        description?: string;
        destHref: string;
        destLabel: string;
      }
    >
  >;
  /** Sample Excel rows for 1-click template download */
  templateFileName: string;
  templateSheetName: string;
  templateRows: Array<Array<string | number>>;
}

export const SMART_IMPORT_SEGMENTS: SmartImportSegmentDef[] = [
  {
    id: "products",
    entityType: "products",
    title: "Products / Menu & Rates",
    shortTitle: "Products",
    description: "Import your item list, selling prices, categories, and making costs.",
    requiredSummary: "Needs: Item Name, Selling Price",
    colorScheme: "emerald",
    channels: ["pos", "b2b", "b2c"],
    channelMeta: {
      pos: {
        title: "Menu Items & Prices",
        description: "Import cafe/restaurant dishes, categories, rates, and making costs.",
        destHref: "/products",
        destLabel: "Open Menu & Products",
      },
      b2b: {
        title: "B2B Product Catalog",
        description: "Import wholesale products, unit prices, costs, and stock.",
        destHref: "/b2b/products",
        destLabel: "Open Product Catalog",
      },
      b2c: {
        title: "B2C Products & Rates",
        description: "Import home-delivery products, jar/can rates, and units.",
        destHref: "/b2c/products",
        destLabel: "Open B2C Products",
      },
    },
    templateFileName: "CounterCub_Products_Template.xlsx",
    templateSheetName: "Products",
    templateRows: [
      ["Product Name", "Selling Price", "Category", "Making Cost", "Unit", "Current Stock"],
      ["Artisan Sourdough Loaf", 120, "Breads", 65, "Pcs", 40],
      ["Classic Butter Croissant", 60, "Pastries", 30, "Pcs", 85],
      ["Cold Coffee 350ml", 110, "Beverages", 45, "Cup", 50],
    ],
  },
  {
    id: "customers",
    entityType: "customers",
    title: "Customers & Khata Dues",
    shortTitle: "Customers",
    description: "Import your customer directory, phone numbers, addresses, and pending dues.",
    requiredSummary: "Needs: Customer Name",
    colorScheme: "purple",
    channels: ["pos", "b2b", "b2c"],
    channelMeta: {
      pos: {
        title: "Customers & Directory",
        description: "Import walk-in or regular customer names, phones, and emails.",
        destHref: "/customers",
        destLabel: "Open Customers",
      },
      b2b: {
        title: "Client Ledgers & Dues",
        description: "Import partner stores, GSTINs, contacts, and opening dues.",
        destHref: "/b2b/customers",
        destLabel: "Open Client Ledgers",
      },
      b2c: {
        title: "Home Delivery Customers",
        description: "Import customer name, phone, flat/area, empty jars, and opening khata dues.",
        destHref: "/b2c/customers",
        destLabel: "Open Customers & Dues",
      },
    },
    templateFileName: "CounterCub_Customers_Template.xlsx",
    templateSheetName: "Customers",
    templateRows: [
      ["Customer Name", "Phone", "Address", "Opening Balance", "Flat No", "Area", "Empty Cans"],
      ["Green Leaf Cafe", "9876543210", "Indiranagar, Bengaluru", 1500, "", "Indiranagar", 0],
      ["Metro Coffee House", "9123456780", "Adyar, Chennai", 0, "", "Adyar", 0],
      ["Anitha Sharma", "9988776655", "Sunrise Apartments", 450, "B-302", "Velachery", 2],
    ],
  },
  {
    id: "invoices",
    entityType: "invoices",
    title: "Sales Bills & Daily Register",
    shortTitle: "Sales & Bills",
    description: "Import historical bills, sales registers, or daily cash sheets. Missing Bill No can be auto-generated.",
    requiredSummary: "Needs: Date, Amount (or Qty × Rate)",
    colorScheme: "blue",
    channels: ["pos", "b2b"],
    channelMeta: {
      pos: {
        title: "Sales & Invoices",
        description: "Import past bills or daily register entries into Invoices.",
        destHref: "/invoices",
        destLabel: "Open Invoices",
      },
      b2b: {
        title: "Dispatch Slips & Bills",
        description: "Import historical wholesale bills, dues, and customer sales.",
        destHref: "/b2b/dispatch",
        destLabel: "Open Dispatch Slips",
      },
    },
    templateFileName: "CounterCub_Sales_Template.xlsx",
    templateSheetName: "Sales",
    templateRows: [
      ["Bill Date", "Bill No", "Customer Name", "Total Amount", "Amount Paid", "Pending", "Payment Mode"],
      ["12/08/2025", "INV-101", "Green Leaf Cafe", 1200, 1200, 0, "UPI"],
      ["14/08/2025", "INV-102", "Metro Coffee House", 1500, 1000, 500, "UPI"],
      ["15/08/2025", "", "Walk-in Customer", 650, 650, 0, "Cash"],
    ],
  },
  {
    id: "expenses",
    entityType: "expenses",
    title: "Expenses & Purchases",
    shortTitle: "Expenses",
    description: "Import daily spends, raw materials, rent, electricity, and vendor bills.",
    requiredSummary: "Needs: Date, Amount",
    colorScheme: "amber",
    channels: ["pos", "b2b"],
    channelMeta: {
      pos: {
        destHref: "/expenses",
        destLabel: "Open Expenses",
      },
      b2b: {
        destHref: "/b2b/expenses",
        destLabel: "Open Operating Expenses",
      },
    },
    templateFileName: "CounterCub_Expenses_Template.xlsx",
    templateSheetName: "Expenses",
    templateRows: [
      ["Expense Date", "Item / Description", "Amount", "Category", "Notes / Vendor"],
      ["10/08/2025", "Milk & Dairy Supply", 2400, "Raw Materials", "Local Dairy"],
      ["12/08/2025", "Paper Cups & Lids", 1150, "Packaging", "500 pcs"],
      ["15/08/2025", "Shop Electricity Bill", 3200, "Utilities", "August cycle"],
    ],
  },
  {
    id: "inventory",
    entityType: "inventory",
    title: "Inventory & Raw Stock",
    shortTitle: "Inventory",
    description: "Import raw materials, stock quantities, unit costs, and reorder levels.",
    requiredSummary: "Needs: Item Name, Current Stock",
    colorScheme: "cyan",
    channels: ["pos", "b2b"],
    channelMeta: {
      pos: {
        destHref: "/products?tab=materials",
        destLabel: "Open Inventory",
      },
      b2b: {
        destHref: "/b2b/products?tab=materials",
        destLabel: "Open Inventory",
      },
    },
    templateFileName: "CounterCub_Inventory_Template.xlsx",
    templateSheetName: "Inventory",
    templateRows: [
      ["Item Name", "Current Stock", "Unit", "Cost Per Unit", "Category", "Reorder Level"],
      ["Coffee Beans Arabica", 12, "Kg", 650, "Raw Materials", 3],
      ["Full Cream Milk", 25, "Litre", 62, "Dairy", 10],
      ["Kraft Carry Bags", 300, "Pcs", 4.5, "Packaging", 100],
    ],
  },
  {
    id: "payments",
    entityType: "payments",
    title: "Payments & Collections",
    shortTitle: "Payments",
    description: "Import received customer payments, UPI transfers, and cash settlements.",
    requiredSummary: "Needs: Date, Customer, Amount",
    colorScheme: "indigo",
    channels: ["b2b"],
    channelMeta: {
      b2b: {
        destHref: "/b2b/payments",
        destLabel: "Open Payment Tracking",
      },
    },
    templateFileName: "CounterCub_Payments_Template.xlsx",
    templateSheetName: "Payments",
    templateRows: [
      ["Payment Date", "Customer Name", "Amount", "Payment Mode", "Reference No", "Notes"],
      ["12/08/2025", "Green Leaf Cafe", 1200, "UPI", "INV-101", "Full payment"],
      ["16/08/2025", "Metro Coffee House", 500, "Cash", "INV-102", "Balance settled"],
    ],
  },
  {
    id: "workbook",
    entityType: null,
    title: "Multi-Sheet Workbook (All-in-One)",
    shortTitle: "Multi-Sheet",
    description: "Have one Excel file with multiple tabs (Sales, Customers, Products, Expenses)? Let AI split and map each tab.",
    requiredSummary: "Auto-detects each tab",
    colorScheme: "slate",
    channels: ["pos", "b2b", "b2c"],
    channelMeta: {
      pos: { destHref: "/", destLabel: "Back to Dashboard" },
      b2b: { destHref: "/b2b", destLabel: "Back to B2B Hub" },
      b2c: { destHref: "/b2c", destLabel: "Back to Daily Route" },
    },
    templateFileName: "CounterCub_Sample_Migration.xlsx",
    templateSheetName: "Sales Invoices",
    templateRows: [
      ["Bill Date", "Ref ID", "Client", "Total Amount", "Received", "Pending", "Mode"],
      ["12/08/2025", "INV-2025-101", "Green Leaf Cafe", 1200, 1200, 0, "UPI"],
    ],
  },
];

export function getSegmentById(id: string | null | undefined): SmartImportSegmentDef | undefined {
  if (!id) return undefined;
  return SMART_IMPORT_SEGMENTS.find((s) => s.id === id);
}

export function getSegmentsForChannel(channel: ImportChannel): SmartImportSegmentDef[] {
  return SMART_IMPORT_SEGMENTS.filter((s) => s.channels.includes(channel));
}

export const CHANNEL_META: Record<
  ImportChannel,
  { label: string; badge: string; homeHref: string }
> = {
  pos: { label: "Cafe POS", badge: "POS Mode", homeHref: "/" },
  b2b: { label: "B2B Supply", badge: "B2B Mode", homeHref: "/b2b" },
  b2c: { label: "B2C Delivery", badge: "B2C Mode", homeHref: "/b2c" },
};

// Lightweight client-side mapping memory per store + entityType
const MAPPING_MEMORY_PREFIX = "countercub_si_mapmem_";

export function loadSavedMappingMemory(
  bizId: string,
  entityType: ImportEntityType
): Record<string, string> {
  if (typeof window === "undefined" || !bizId || bizId === "default") return {};
  try {
    const raw = localStorage.getItem(`${MAPPING_MEMORY_PREFIX}${bizId}_${entityType}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveMappingMemory(
  bizId: string,
  entityType: ImportEntityType,
  mappings: Array<{ sourceColumn: string; targetField: string }>
): void {
  if (typeof window === "undefined" || !bizId || bizId === "default") return;
  try {
    const existing = loadSavedMappingMemory(bizId, entityType);
    const next = { ...existing };
    for (const m of mappings) {
      const key = m.sourceColumn.trim().toLowerCase();
      if (!key) continue;
      if (m.targetField && m.targetField !== "__ignore__") {
        next[key] = m.targetField;
      }
    }
    localStorage.setItem(`${MAPPING_MEMORY_PREFIX}${bizId}_${entityType}`, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}
