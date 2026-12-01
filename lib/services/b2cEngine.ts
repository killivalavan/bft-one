export type B2CScheduleType = "daily" | "weekdays" | "alternate" | "on_demand";
export type B2CPaymentMode = "cash" | "upi" | "khata" | "wallet";
export type B2CVendorPresetKey = "water_can" | "home_food" | "milk_daily" | "custom";

export interface B2CDefaultItem {
  product_id: string;
  name: string;
  qty: number;
  rate: number;
}

export interface B2CCustomerMeta {
  flat_no?: string;
  area_zone?: string;
  empty_jars_held: number;
  security_deposit_paid: number;
  wallet_balance: number;
  schedule_type: B2CScheduleType;
  default_items: B2CDefaultItem[];
  is_paused: boolean;
  paused_until?: string | null;
  anchor_date?: string; // Reference date for alternate-day delivery calculation
}

export interface B2CCustomer {
  id: string;
  name: string;
  phone: string;
  address: string;
  b2c_meta: B2CCustomerMeta;
  created_at?: string;
}

export interface B2CProductMeta {
  is_returnable_container: boolean;
  container_label: string;
  default_deposit: number;
  making_cost?: number;
}

export interface B2CProduct {
  id: string;
  name: string;
  category: string;
  selling_price: number;
  making_cost: number;
  unit: string;
  is_active: boolean;
  b2c_meta: B2CProductMeta;
}

export interface B2CDeliveryItem {
  product_id?: string;
  name: string;
  qty: number;
  rate: number;
  amount: number;
  is_returnable?: boolean;
}

export interface B2CDispatchMeta {
  containers_delivered: number;
  containers_returned: number;
  paid_via_wallet: number;
  payment_mode: B2CPaymentMode;
  area_zone?: string;
  flat_no?: string;
}

export interface B2CDelivery {
  id: string;
  slip_number: string;
  date: string;
  client_id: string;
  client_name: string;
  client_phone: string;
  client_address: string;
  items: B2CDeliveryItem[];
  total_amount: number;
  paid_amount: number;
  balance_due: number;
  status: "paid" | "unpaid";
  notes?: string;
  b2c_meta: B2CDispatchMeta;
  created_at?: string;
}

export interface B2CPayment {
  id: string;
  date: string;
  client_id: string;
  client_name: string;
  amount: number;
  payment_method: string;
  type: "khata_collection" | "wallet_topup";
  notes?: string;
  created_at?: string;
}

export interface B2CVendorPreset {
  key: B2CVendorPresetKey;
  title: string;
  subtitle: string;
  containerLabel: string;
  products: Omit<B2CProduct, "id">[];
}

export const B2C_VENDOR_PRESETS: B2CVendorPreset[] = [
  {
    key: "water_can",
    title: "Water Can Supplier",
    subtitle: "20L bubble-top jars, dispensers & empty can tracking",
    containerLabel: "Can",
    products: [
      {
        name: "20L Normal Water Can",
        category: "Water Cans",
        selling_price: 40,
        making_cost: 15,
        unit: "Can",
        is_active: true,
        b2c_meta: { is_returnable_container: true, container_label: "Can", default_deposit: 150 },
      },
      {
        name: "20L Branded Mineral Can",
        category: "Water Cans",
        selling_price: 90,
        making_cost: 60,
        unit: "Can",
        is_active: true,
        b2c_meta: { is_returnable_container: true, container_label: "Can", default_deposit: 200 },
      },
      {
        name: "1L Water Bottle Case (12)",
        category: "Bottles",
        selling_price: 160,
        making_cost: 110,
        unit: "Case",
        is_active: true,
        b2c_meta: { is_returnable_container: false, container_label: "Case", default_deposit: 0 },
      },
    ],
  },
  {
    key: "home_food",
    title: "Home Food & Tiffin",
    subtitle: "Daily lunch/dinner dabbas, homemade meals & pause control",
    containerLabel: "Tiffin",
    products: [
      {
        name: "Veg Home Lunch Tiffin",
        category: "Daily Meals",
        selling_price: 110,
        making_cost: 55,
        unit: "Box",
        is_active: true,
        b2c_meta: { is_returnable_container: true, container_label: "Tiffin", default_deposit: 200 },
      },
      {
        name: "Veg Home Dinner Tiffin",
        category: "Daily Meals",
        selling_price: 100,
        making_cost: 50,
        unit: "Box",
        is_active: true,
        b2c_meta: { is_returnable_container: true, container_label: "Tiffin", default_deposit: 200 },
      },
      {
        name: "Special Non-Veg Meal Pack",
        category: "Specials",
        selling_price: 160,
        making_cost: 90,
        unit: "Pack",
        is_active: true,
        b2c_meta: { is_returnable_container: false, container_label: "Pack", default_deposit: 0 },
      },
    ],
  },
  {
    key: "milk_daily",
    title: "Milk & Daily Essentials",
    subtitle: "Fresh farm milk, curd, idli batter & morning doorstep drops",
    containerLabel: "Bottle",
    products: [
      {
        name: "Fresh Cow Milk (1 Litre)",
        category: "Dairy",
        selling_price: 70,
        making_cost: 48,
        unit: "Litre",
        is_active: true,
        b2c_meta: { is_returnable_container: true, container_label: "Bottle", default_deposit: 50 },
      },
      {
        name: "Fresh Cow Milk (500 ml)",
        category: "Dairy",
        selling_price: 36,
        making_cost: 24,
        unit: "Pack",
        is_active: true,
        b2c_meta: { is_returnable_container: false, container_label: "Pack", default_deposit: 0 },
      },
      {
        name: "Fresh Idli / Dosa Batter (1 kg)",
        category: "Essentials",
        selling_price: 65,
        making_cost: 35,
        unit: "Pack",
        is_active: true,
        b2c_meta: { is_returnable_container: false, container_label: "Pack", default_deposit: 0 },
      },
    ],
  },
];

export function normalizeB2CCustomer(raw: any): B2CCustomer {
  const meta = (raw?.b2c_meta && typeof raw.b2c_meta === "object" ? raw.b2c_meta : {}) as Partial<B2CCustomerMeta>;
  const emptyJars = Number(meta.empty_jars_held ?? raw?.empty_jars_held ?? 0);
  const deposit = Number(meta.security_deposit_paid ?? raw?.security_deposit_paid ?? 0);
  const wallet = Number(meta.wallet_balance ?? raw?.wallet_balance ?? 0);
  const sched = meta.schedule_type || raw?.schedule_type || "on_demand";
  const validSched: B2CScheduleType =
    sched === "daily" || sched === "weekdays" || sched === "alternate" || sched === "on_demand"
      ? sched
      : "on_demand";

  return {
    id: String(raw?.id || `b2c-cust-${Date.now()}`),
    name: String(raw?.name || "Customer").trim(),
    phone: String(raw?.phone || "").trim(),
    address: String(raw?.address || "").trim(),
    created_at: raw?.created_at,
    b2c_meta: {
      flat_no: String(meta.flat_no ?? raw?.flat_no ?? "").trim(),
      area_zone: String(meta.area_zone ?? raw?.area_zone ?? "General Area").trim() || "General Area",
      empty_jars_held: Number.isFinite(emptyJars) ? Math.max(0, Math.round(emptyJars)) : 0,
      security_deposit_paid: Number.isFinite(deposit) ? Math.max(0, deposit) : 0,
      wallet_balance: Number.isFinite(wallet) ? Math.max(0, wallet) : 0,
      schedule_type: validSched,
      default_items: Array.isArray(meta.default_items)
        ? meta.default_items.map((it: any) => ({
            product_id: String(it.product_id || ""),
            name: String(it.name || "Item"),
            qty: Math.max(1, Number(it.qty) || 1),
            rate: Math.max(0, Number(it.rate) || 0),
          }))
        : [],
      is_paused: Boolean(meta.is_paused),
      paused_until: meta.paused_until || null,
      anchor_date: meta.anchor_date || (raw?.created_at ? String(raw.created_at).slice(0, 10) : "2026-01-01"),
    },
  };
}

export function normalizeB2CProduct(raw: any): B2CProduct {
  const meta = (raw?.b2c_meta && typeof raw.b2c_meta === "object" ? raw.b2c_meta : {}) as Partial<B2CProductMeta>;
  const selling = Number(raw?.selling_price ?? raw?.rate ?? 0);
  const cost = Number(raw?.making_cost ?? meta.making_cost ?? 0);
  const safeCost = Number.isFinite(cost) ? Math.max(0, cost) : 0;
  return {
    id: String(raw?.id || `b2c-prod-${Date.now()}`),
    name: String(raw?.name || "Item").trim(),
    category: String(raw?.category || "Daily Items").trim(),
    selling_price: Number.isFinite(selling) ? Math.max(0, selling) : 0,
    making_cost: safeCost,
    unit: String(raw?.unit || "Unit").trim(),
    is_active: raw?.is_active !== false,
    b2c_meta: {
      is_returnable_container: Boolean(meta.is_returnable_container ?? raw?.is_returnable_container),
      container_label: String(meta.container_label || raw?.unit || "Can").trim(),
      default_deposit: Math.max(0, Number(meta.default_deposit ?? 0) || 0),
      making_cost: safeCost,
    },
  };
}

export function normalizeB2CDelivery(raw: any): B2CDelivery {
  const meta = (raw?.b2c_meta && typeof raw.b2c_meta === "object" ? raw.b2c_meta : {}) as Partial<B2CDispatchMeta>;
  const total = Math.max(0, Number(raw?.total_amount ?? raw?.totalAmount ?? 0) || 0);
  const paid = Math.max(0, Number(raw?.paid_amount ?? raw?.paidAmount ?? 0) || 0);
  const due = Math.max(
    0,
    raw?.balance_due !== undefined && raw?.balance_due !== null
      ? Number(raw.balance_due)
      : total - paid
  );
  const status: "paid" | "unpaid" = due <= 0 || raw?.status === "paid" ? "paid" : "unpaid";

  return {
    id: String(raw?.id || `b2c-del-${Date.now()}`),
    slip_number: String(raw?.slip_number || raw?.invoiceNumber || `B2C-${Date.now().toString().slice(-5)}`),
    date: String(raw?.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    client_id: String(raw?.client_id || raw?.clientId || "walk-in"),
    client_name: String(raw?.client_name || raw?.customerName || "Walk-in Customer"),
    client_phone: String(raw?.client_phone || raw?.customerPhone || ""),
    client_address: String(raw?.client_address || raw?.customerAddress || ""),
    items: Array.isArray(raw?.items)
      ? raw.items.map((it: any) => {
          const qty = Math.max(0, Number(it.qty) || 0);
          const rate = Math.max(0, Number(it.rate) || 0);
          return {
            product_id: it.product_id,
            name: String(it.name || "Item"),
            qty,
            rate,
            amount: Number(it.amount ?? qty * rate) || 0,
            is_returnable: Boolean(it.is_returnable),
          };
        })
      : [],
    total_amount: total,
    paid_amount: paid,
    balance_due: due,
    status,
    notes: raw?.notes || "",
    created_at: raw?.created_at,
    b2c_meta: {
      containers_delivered: Math.max(0, Math.round(Number(meta.containers_delivered) || 0)),
      containers_returned: Math.max(0, Math.round(Number(meta.containers_returned) || 0)),
      paid_via_wallet: Math.max(0, Number(meta.paid_via_wallet) || 0),
      payment_mode:
        meta.payment_mode === "cash" ||
        meta.payment_mode === "upi" ||
        meta.payment_mode === "khata" ||
        meta.payment_mode === "wallet"
          ? meta.payment_mode
          : status === "paid"
            ? "cash"
            : "khata",
      area_zone: meta.area_zone || "",
      flat_no: meta.flat_no || "",
    },
  };
}

/**
 * Pure calculation for next returnable container count held by a household.
 * Never drops below 0 even if customer returns an extra old can.
 */
export function calculateNextEmptyJars(
  currentHeld: number,
  deliveredNow: number,
  returnedNow: number
): number {
  const safeCurrent = Number.isFinite(currentHeld) ? Math.max(0, Math.round(currentHeld)) : 0;
  const safeDel = Number.isFinite(deliveredNow) ? Math.max(0, Math.round(deliveredNow)) : 0;
  const safeRet = Number.isFinite(returnedNow) ? Math.max(0, Math.round(returnedNow)) : 0;
  return Math.max(0, safeCurrent + safeDel - safeRet);
}

/**
 * Reconciles a delivery payment against an optional prepaid wallet balance.
 * - If paymentMode === "cash" | "upi": fully paid immediately, wallet untouched.
 * - If paymentMode === "wallet" or (paymentMode === "khata" && walletBalance > 0):
 *   deducts up to totalAmount from walletBalance; remainder becomes khata balanceDue.
 */
export function settleDeliveryWithWallet(params: {
  totalAmount: number;
  paymentMode: B2CPaymentMode;
  currentWalletBalance: number;
}): {
  paidAmount: number;
  paidViaWallet: number;
  balanceDue: number;
  nextWalletBalance: number;
  status: "paid" | "unpaid";
} {
  const total = Math.max(0, Number(params.totalAmount) || 0);
  const wallet = Math.max(0, Number(params.currentWalletBalance) || 0);

  if (params.paymentMode === "cash" || params.paymentMode === "upi") {
    return {
      paidAmount: total,
      paidViaWallet: 0,
      balanceDue: 0,
      nextWalletBalance: wallet,
      status: "paid",
    };
  }

  // Wallet auto-deduction for "wallet" or "khata" when customer has prepaid credit
  const paidViaWallet = Math.min(wallet, total);
  const nextWalletBalance = Math.max(0, wallet - paidViaWallet);
  const balanceDue = Math.max(0, total - paidViaWallet);

  return {
    paidAmount: paidViaWallet,
    paidViaWallet,
    balanceDue,
    nextWalletBalance,
    status: balanceDue <= 0 ? "paid" : "unpaid",
  };
}

/**
 * Checks whether a B2C customer is scheduled for a delivery on `dateIso` (YYYY-MM-DD).
 */
export function isCustomerScheduledForDate(customer: B2CCustomer, dateIso: string): boolean {
  const meta = customer.b2c_meta;
  if (!meta || meta.schedule_type === "on_demand") return false;

  if (meta.is_paused) {
    if (!meta.paused_until) return false;
    if (dateIso <= meta.paused_until) return false;
  }

  const targetDate = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(targetDate.getTime())) return false;

  if (meta.schedule_type === "daily") return true;

  if (meta.schedule_type === "weekdays") {
    const day = targetDate.getUTCDay(); // 0 = Sun, 6 = Sat
    return day >= 1 && day <= 5;
  }

  if (meta.schedule_type === "alternate") {
    const anchorIso = (meta.anchor_date || "2026-01-01").slice(0, 10);
    const anchorDate = new Date(`${anchorIso}T00:00:00Z`);
    if (Number.isNaN(anchorDate.getTime())) return true;
    const diffDays = Math.round((targetDate.getTime() - anchorDate.getTime()) / (1000 * 60 * 60 * 24));
    return Math.abs(diffDays) % 2 === 0;
  }

  return false;
}

/**
 * Builds Today's Route Run-Sheet: returns scheduled customers tagged with `deliveredToday`.
 */
export function buildDailyRunSheet(
  customers: B2CCustomer[],
  deliveries: B2CDelivery[],
  dateIso: string
): Array<{
  customer: B2CCustomer;
  deliveredToday: boolean;
  todayDeliveries: B2CDelivery[];
}> {
  const byClientToday = new Map<string, B2CDelivery[]>();
  for (const d of deliveries) {
    if (d.date === dateIso && d.client_id) {
      const list = byClientToday.get(d.client_id) || [];
      list.push(d);
      byClientToday.set(d.client_id, list);
    }
  }

  return customers
    .filter((c) => isCustomerScheduledForDate(c, dateIso) || byClientToday.has(c.id))
    .map((customer) => {
      const todayDeliveries = byClientToday.get(customer.id) || [];
      return {
        customer,
        deliveredToday: todayDeliveries.length > 0,
        todayDeliveries,
      };
    })
    .sort((a, b) => {
      // Pending drops first, then sorted by Area Zone -> Flat No -> Name
      if (a.deliveredToday !== b.deliveredToday) return a.deliveredToday ? 1 : -1;
      const areaCmp = (a.customer.b2c_meta.area_zone || "").localeCompare(
        b.customer.b2c_meta.area_zone || ""
      );
      if (areaCmp !== 0) return areaCmp;
      const flatCmp = (a.customer.b2c_meta.flat_no || "").localeCompare(
        b.customer.b2c_meta.flat_no || ""
      );
      if (flatCmp !== 0) return flatCmp;
      return a.customer.name.localeCompare(b.customer.name);
    });
}

/**
 * Computes total unpaid Khata due per customer from B2C delivery records.
 */
export function computeCustomerKhataMap(deliveries: B2CDelivery[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const d of deliveries) {
    if (!d.client_id) continue;
    const due = Math.max(0, Number(d.balance_due) || 0);
    if (d.status !== "paid" && due > 0) {
      map[d.client_id] = (map[d.client_id] || 0) + due;
    }
  }
  return map;
}

/**
 * Resolves the active container label (Can / Tiffin / Bottle) from active returnable
 * products first, falling back to the Super Admin configured B2C vendor preset.
 */
export function resolveB2CContainerLabel(
  products: B2CProduct[],
  vendorPreset?: B2CVendorPresetKey | string | null
): string {
  const firstReturnable = (products || []).find(
    (p) =>
      p.is_active !== false &&
      p.b2c_meta?.is_returnable_container &&
      p.b2c_meta?.container_label
  );
  if (firstReturnable?.b2c_meta?.container_label) {
    return firstReturnable.b2c_meta.container_label;
  }
  const preset = B2C_VENDOR_PRESETS.find((p) => p.key === vendorPreset);
  return preset?.containerLabel || "Can";
}
