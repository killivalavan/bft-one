export type WorkspaceMode = "cafe" | "baker" | "b2c";

export interface EnabledWorkspaceModules {
  billing: boolean;
  bakerMode: boolean;
  b2cMode: boolean;
  timesheet: boolean;
  posInventory: boolean;
  b2bInventory: boolean;
  b2cInventory: boolean;
  paymentAnalytics?: boolean;
}

export interface TourCatalogEntry {
  navId: string;
  routeKey: string;
  href: string;
  title: string;
  categoryLabel: string;
  tagline: string;
  capabilities: [string, string, string];
  proTip: string;
  primaryActionLabel?: string;
}

export interface QuickStartAction {
  id: string;
  label: string;
  description: string;
  href: string;
  iconKey: "store" | "import" | "users" | "billing" | "dispatch" | "route";
}

export const MODE_SWITCHER_STEP: TourCatalogEntry = {
  navId: "__mode_switcher__",
  routeKey: "__mode_switcher__",
  href: "/",
  title: "Workspace Mode Switcher",
  categoryLabel: "MULTI-MODE",
  tagline: "Switch instantly between your enabled business lines without logging out.",
  capabilities: [
    "Move smoothly between Cafe POS, B2B Wholesale, and B2C Home Delivery",
    "Each mode surfaces dedicated navigation, reports, and quick actions",
    "All modes stay connected under your single Store Admin account",
  ],
  proTip: "Complete setup in one mode first, then switch anytime to configure your other channels.",
};

export const CAFE_TOUR_CATALOG: TourCatalogEntry[] = [
  {
    navId: "dashboard",
    routeKey: "/",
    href: "/",
    title: "Dashboard",
    categoryLabel: "CORE",
    tagline: "Your real-time command center for daily sales, orders, and store health.",
    capabilities: [
      "Track today's revenue against yesterday with live KPI cards",
      "Monitor recent orders, payment modes, and low-stock warnings",
      "Jump directly into POS billing, expenses, or team tools",
    ],
    proTip: "Pin this screen on your counter monitor or phone to watch live sales throughout the day.",
    primaryActionLabel: "View Dashboard",
  },
  {
    navId: "billing",
    routeKey: "/billing",
    href: "/billing",
    title: "POS Billing",
    categoryLabel: "OPERATIONS",
    tagline: "Fast, touch-friendly counter billing built for peak-hour speed.",
    capabilities: [
      "Add items quickly, apply discounts, and split Cash / UPI / Card payments",
      "Attach walk-in or repeat customers and manage table or takeaway orders",
      "Print thermal receipts or share bills even when internet briefly drops",
    ],
    proTip: "Add your store logo, GSTIN, and UPI ID in Business Profile before printing your first receipt.",
    primaryActionLabel: "Open POS Billing",
  },
  {
    navId: "daily-sales",
    routeKey: "/daily-sales",
    href: "/daily-sales",
    title: "Orders & Sales",
    categoryLabel: "OPERATIONS",
    tagline: "Review every completed order, receipt, and daily sales summary in real time.",
    capabilities: [
      "Inspect itemized receipts and filter orders by date or payment method",
      "Spot cancellations, discounts, and peak selling hours effortlessly",
      "Reconcile counter collections before closing the register",
    ],
    proTip: "Check this page during shift handovers to verify cash and digital order totals match.",
    primaryActionLabel: "View Orders & Sales",
  },
  {
    navId: "inventory",
    routeKey: "/products",
    href: "/products",
    title: "Menu & Pricing",
    categoryLabel: "OPERATIONS",
    tagline: "Manage your full menu catalog, prices, categories, and optional raw materials.",
    capabilities: [
      "Create, edit, organize, or toggle availability for menu items instantly",
      "Track recipe costs, stock quantities, and low-stock reorder alerts",
      "Keep POS billing items and pricing accurate across all staff devices",
    ],
    proTip: "Have an existing menu photo or spreadsheet? Use Smart Import to load your entire catalog in minutes.",
    primaryActionLabel: "Manage Menu",
  },
  {
    navId: "pos-customers",
    routeKey: "/customers",
    href: "/customers",
    title: "Customers & Loyalty",
    categoryLabel: "OPERATIONS",
    tagline: "Build repeat business with customer profiles, visit history, and loyalty insights.",
    capabilities: [
      "View customer purchase history, frequency, and lifetime spend",
      "Identify your most loyal regulars and follow up directly",
      "Keep phone numbers organized for digital receipts and offers",
    ],
    proTip: "Ask cashiers to enter a customer phone number during checkout to automatically grow your directory.",
    primaryActionLabel: "View Customers",
  },
  {
    navId: "notifications",
    routeKey: "/notifications",
    href: "/notifications",
    title: "Alerts",
    categoryLabel: "OPERATIONS",
    tagline: "Central inbox for operational notifications, stock warnings, and account updates.",
    capabilities: [
      "Catch low-stock, subscription, and system alerts immediately",
      "Review unread updates flagged by the red badge in the sidebar",
      "Mark alerts read after taking action so your inbox stays clean",
    ],
    proTip: "Check Alerts at the start of every shift so urgent inventory or billing notices never slip through.",
    primaryActionLabel: "Open Alerts",
  },
  {
    navId: "notice-board",
    routeKey: "/notice-board",
    href: "/notice-board",
    title: "Notice Board",
    categoryLabel: "STAFF",
    tagline: "Share announcements, SOP updates, and shift reminders with your entire team.",
    capabilities: [
      "Post store-wide announcements visible to all logged-in staff",
      "Highlight daily specials, opening changes, or hygiene reminders",
      "Keep important team communication out of scattered chat groups",
    ],
    proTip: "Post your opening checklist and escalation rules here when onboarding new staff.",
    primaryActionLabel: "Open Notice Board",
  },
  {
    navId: "timesheet",
    routeKey: "/timesheet",
    href: "/timesheet",
    title: "Timesheets",
    categoryLabel: "STAFF",
    tagline: "Track staff attendance, shift hours, and check-in reliability in one view.",
    capabilities: [
      "Monitor daily clock-ins, clock-outs, and worked shift durations",
      "Review attendance consistency across the month for payroll",
      "Spot late arrivals or missing logs before settling salaries",
    ],
    proTip: "Configure your store's geofence radius in Business Profile so clock-ins stay accurate.",
    primaryActionLabel: "View Timesheets",
  },
  {
    navId: "deductions",
    routeKey: "/deductions",
    href: "/deductions",
    title: "Deductions",
    categoryLabel: "STAFF",
    tagline: "Record salary advances, breakage, or approved adjustments transparently.",
    capabilities: [
      "Log staff advances and deductions with dates and clear notes",
      "Maintain an accurate ledger tied to monthly payroll calculations",
      "Keep both management and employees aligned with zero guesswork",
    ],
    proTip: "Add a short reason for every entry so month-end salary reviews stay smooth and dispute-free.",
    primaryActionLabel: "Manage Deductions",
  },
  {
    navId: "calendar",
    routeKey: "/calendar",
    href: "/calendar",
    title: "Calendar",
    categoryLabel: "STAFF",
    tagline: "Stay on top of store holidays, team schedules, and important operating dates.",
    capabilities: [
      "Plan special events, maintenance days, and holiday hours",
      "Track team schedules across the month at a glance",
      "Keep key reminders visible to everyone running the store",
    ],
    proTip: "Mark upcoming festival peaks and supplier delivery dates early to plan staffing ahead.",
    primaryActionLabel: "Open Calendar",
  },
  {
    navId: "contacts",
    routeKey: "/contacts",
    href: "/contacts",
    title: "Staff Contacts",
    categoryLabel: "STAFF",
    tagline: "Quick directory for employee phone numbers, roles, and emergency contacts.",
    capabilities: [
      "Look up staff phone numbers and emergency contacts in seconds",
      "Keep supplier or key operational contact details organized",
      "Reach the right person quickly during unexpected shift changes",
    ],
    proTip: "Make sure every active staff member has both a primary and emergency phone number saved.",
    primaryActionLabel: "Open Contacts",
  },
  {
    navId: "invoices",
    routeKey: "/invoices",
    href: "/invoices",
    title: "Tax Invoices",
    categoryLabel: "FINANCE",
    tagline: "Generate GST-ready professional invoices and maintain a searchable billing archive.",
    capabilities: [
      "Create itemized tax invoices with GSTIN, billing address, and store branding",
      "Save repeat clients in your billing directory for faster re-invoicing",
      "Download clean PDFs ready to share with customers or accountants",
    ],
    proTip: "Double-check your GSTIN, address, and signature in Business Profile so every PDF looks official.",
    primaryActionLabel: "Open Tax Invoices",
  },
  {
    navId: "sales",
    routeKey: "/sales",
    href: "/sales",
    title: "Cash Settlement",
    categoryLabel: "FINANCE",
    tagline: "Close each business day with accurate cash, UPI, card, and register reconciliation.",
    capabilities: [
      "Record end-of-day cash counts and verify digital payment settlements",
      "Compare expected register totals against actual collected amounts",
      "Maintain a dependable daily financial trail for your store",
    ],
    proTip: "Make end-of-day settlement a 2-minute closing habit for every manager on duty.",
    primaryActionLabel: "Open Cash Settlement",
  },
  {
    navId: "admin-sales",
    routeKey: "/admin/sales",
    href: "/admin/sales",
    title: "Payment Analytics",
    categoryLabel: "FINANCE",
    tagline: "Understand revenue trends, payment mode splits, and profit drivers over time.",
    capabilities: [
      "Analyze daily, weekly, and monthly sales trends with visual charts",
      "Break down Cash vs UPI vs Card revenue mix accurately",
      "Spot top-performing days to optimize inventory and staffing",
    ],
    proTip: "Review payment trends every week to catch shifts in customer demand early.",
    primaryActionLabel: "View Analytics",
  },
  {
    navId: "expenses",
    routeKey: "/expenses",
    href: "/expenses",
    title: "Expenses",
    categoryLabel: "FINANCE",
    tagline: "Log daily store purchases, utilities, and operating costs without spreadsheets.",
    capabilities: [
      "Record ingredient purchases, bills, and petty cash expenses instantly",
      "Categorize outflows so you can see where money actually goes",
      "Keep net profit reporting sharp by logging expenses daily",
    ],
    proTip: "Record small cash-drawer purchases right away so nothing gets missed at closing time.",
    primaryActionLabel: "Log Expenses",
  },
  {
    navId: "admin-users",
    routeKey: "/admin/users",
    href: "/admin/users",
    title: "Team & Roles",
    categoryLabel: "ADMIN",
    tagline: "Create employee logins, assign permissions, and manage your store team securely.",
    capabilities: [
      "Add cashiers, managers, or staff accounts using your store login format",
      "Control who gets Store Admin, Stock Manager, or Staff access",
      "Reset access or deactivate departed employees in one click",
    ],
    proTip: "Give cashiers Staff accounts so financial analytics and store settings stay Admin-only.",
    primaryActionLabel: "Manage Team",
  },
  {
    navId: "fill-timesheet",
    routeKey: "/admin/fill-timesheet",
    href: "/admin/fill-timesheet",
    title: "Log Timesheet",
    categoryLabel: "ADMIN",
    tagline: "Record or adjust employee attendance manually when corrections are needed.",
    capabilities: [
      "Log shifts on behalf of staff who missed a clock-in or worked off-site",
      "Keep attendance totals accurate for monthly payroll",
      "Resolve shift timing corrections cleanly as a Store Admin",
    ],
    proTip: "Use this at the end of each week to fill any missing entries before payroll cutoff.",
    primaryActionLabel: "Log Timesheet",
  },
  {
    navId: "smart-import",
    routeKey: "/smart-import",
    href: "/smart-import",
    title: "Smart Import",
    categoryLabel: "ADMIN",
    tagline: "AI-powered setup tool that converts menus, bills, or spreadsheets into live data.",
    capabilities: [
      "Upload menu photos, PDFs, or CSV files to extract items automatically",
      "Preview, edit, and verify every detected row before importing",
      "Skip hours of manual product and rate entry during onboarding",
    ],
    proTip: "This is the fastest way to populate your store catalog on day one — review rows and import in one click.",
    primaryActionLabel: "Open Smart Import",
  },
  {
    navId: "admin-store",
    routeKey: "/admin/store",
    href: "/admin/store",
    title: "Business Profile",
    categoryLabel: "ADMIN",
    tagline: "Customize your store identity, branding, tax info, payment QR, and GPS geofence.",
    capabilities: [
      "Update store name, address, phone, GSTIN, and authorized signature",
      "Upload your logo and UPI QR code for professional receipts and invoices",
      "Configure store location geofence rules for attendance tracking",
    ],
    proTip: "Start here first — your Business Profile powers receipts, tax invoices, and workspace branding.",
    primaryActionLabel: "Edit Business Profile",
  },
  {
    navId: "admin-subscription",
    routeKey: "/admin/subscription",
    href: "/admin/subscription",
    title: "Subscription",
    categoryLabel: "ADMIN",
    tagline: "Track your active CounterCub plan, limits, renewal timeline, and plan requests.",
    capabilities: [
      "View current plan tier, expiry date, product cap, and employee seat limit",
      "Submit upgrade or renewal requests directly to CounterCub",
      "Keep an eye on utilization so your store never hits a limit unexpectedly",
    ],
    proTip: "Check this page when adding new team members or expanding into new channels.",
    primaryActionLabel: "View Subscription",
  },
  {
    navId: "admin-support",
    routeKey: "/admin/support",
    href: "/admin/support",
    title: "Help & Support",
    categoryLabel: "ADMIN",
    tagline: "Raise support tickets, attach screenshots, or replay this walkthrough anytime.",
    capabilities: [
      "Report bugs, billing questions, or feature requests straight to support",
      "Attach screenshots and track resolution status from one inbox",
      "Replay the interactive workspace tour whenever you want a refresher",
    ],
    proTip: "Bookmark this page for quick help and one-click tour replays as new managers join your team.",
    primaryActionLabel: "Open Support",
  },
];

export const B2B_TOUR_CATALOG: TourCatalogEntry[] = [
  {
    navId: "baker-dashboard",
    routeKey: "/b2b",
    href: "/b2b",
    title: "B2B Supply Hub",
    categoryLabel: "OPERATIONS",
    tagline: "Your wholesale command center for daily dispatches, pending dues, and client activity.",
    capabilities: [
      "Monitor daily wholesale dispatch volume, revenue, and collection status",
      "Spot clients with overdue balances or pending follow-ups immediately",
      "Jump straight into dispatch slips, client ledgers, and analytics",
    ],
    proTip: "Check this hub every morning to plan production quantities and route priorities.",
    primaryActionLabel: "Open B2B Hub",
  },
  {
    navId: "baker-dispatch",
    routeKey: "/b2b/dispatch",
    href: "/b2b/dispatch",
    title: "Daily Dispatch Slips",
    categoryLabel: "OPERATIONS",
    tagline: "Create and share itemized wholesale delivery slips in seconds.",
    capabilities: [
      "Select a client, enter delivered quantities and returns, and calculate totals",
      "Generate clean dispatch slips ready to print or share over WhatsApp",
      "Automatically update client ledgers and outstanding balances",
    ],
    proTip: "Record returns right inside the dispatch slip so every client statement stays accurate.",
    primaryActionLabel: "Create Dispatch Slip",
  },
  {
    navId: "baker-billing",
    routeKey: "/billing",
    href: "/billing",
    title: "POS Billing",
    categoryLabel: "OPERATIONS",
    tagline: "Handle walk-in retail counter billing alongside your wholesale operation.",
    capabilities: [
      "Ring up direct counter sales quickly with Cash, UPI, or Card",
      "Print receipts and separate retail bills from wholesale ledgers",
      "Keep retail orders flowing smoothly even on flaky connections",
    ],
    proTip: "Use the Workspace Mode Switcher anytime to hop between retail POS and B2B supply.",
    primaryActionLabel: "Open POS Billing",
  },
  {
    navId: "baker-products",
    routeKey: "/b2b/products",
    href: "/b2b/products",
    title: "Product Catalog",
    categoryLabel: "OPERATIONS",
    tagline: "Manage wholesale products, base rates, unit costs, and optional stock tracking.",
    capabilities: [
      "Set wholesale selling prices, cost prices, and units for every SKU",
      "Organize active products and keep margins transparent",
      "Track material stock levels and low-stock alerts when enabled",
    ],
    proTip: "Enter accurate unit cost prices so your Profit & Analytics reports calculate true margins.",
    primaryActionLabel: "Manage Catalog",
  },
  {
    navId: "baker-customers",
    routeKey: "/b2b/customers",
    href: "/b2b/customers",
    title: "Client Ledgers",
    categoryLabel: "OPERATIONS",
    tagline: "Track every wholesale buyer, custom rates, dispatch history, and credit balance.",
    capabilities: [
      "Maintain dedicated profiles, contacts, and running statements per client",
      "Drill into any client ledger to audit dispatches, returns, and payments",
      "Keep overdue balances visible for timely collections",
    ],
    proTip: "Add your top wholesale accounts first — custom rates save time on every daily slip.",
    primaryActionLabel: "View Client Ledgers",
  },
  {
    navId: "baker-payments",
    routeKey: "/b2b/payments",
    href: "/b2b/payments",
    title: "Payment Tracking",
    categoryLabel: "FINANCE",
    tagline: "Record incoming wholesale payments and keep client balances settled cleanly.",
    capabilities: [
      "Log partial or full payments via Cash, Bank Transfer, UPI, or Cheque",
      "Reconcile collections against pending client balances automatically",
      "Filter payment history by date, client, or payment mode",
    ],
    proTip: "Log payments as soon as they arrive so outstanding dues stay accurate for your team.",
    primaryActionLabel: "Track Payments",
  },
  {
    navId: "baker-sales-analytics",
    routeKey: "/admin/sales",
    href: "/admin/sales",
    title: "Payment Analytics",
    categoryLabel: "FINANCE",
    tagline: "Review payment mode breakdowns and revenue momentum across your store.",
    capabilities: [
      "Track daily and monthly collections across payment methods",
      "Spot cashflow patterns and compare periods easily",
      "Export-ready visibility for accounting reviews",
    ],
    proTip: "Pair Payment Analytics with Profit & Analytics for complete cashflow clarity.",
    primaryActionLabel: "View Analytics",
  },
  {
    navId: "baker-reports",
    routeKey: "/b2b/reports",
    href: "/b2b/reports",
    title: "Profit & Analytics",
    categoryLabel: "FINANCE",
    tagline: "Measure gross margins, top-selling products, client contribution, and net profit.",
    capabilities: [
      "Compare revenue against product costs and operating expenses",
      "Identify your highest-margin items and biggest wholesale buyers",
      "Generate clear business summaries for weekly and monthly reviews",
    ],
    proTip: "Keep both product cost prices and operating expenses updated for reliable profit numbers.",
    primaryActionLabel: "Open Reports",
  },
  {
    navId: "baker-expenses",
    routeKey: "/b2b/expenses",
    href: "/b2b/expenses",
    title: "Operating Expenses",
    categoryLabel: "FINANCE",
    tagline: "Log raw materials, packaging, fuel, rent, and production expenses.",
    capabilities: [
      "Track day-to-day wholesale operating costs by category",
      "Feed accurate expense totals directly into Profit & Analytics",
      "Review past spending patterns to protect your margins",
    ],
    proTip: "Record delivery fuel and packaging costs regularly to see true net profit per route.",
    primaryActionLabel: "Log Expenses",
  },
  {
    navId: "baker-users",
    routeKey: "/b2b/users",
    href: "/b2b/users",
    title: "Team & Roles",
    categoryLabel: "MANAGEMENT",
    tagline: "Manage dispatch staff, delivery agents, and admin permissions safely.",
    capabilities: [
      "Create logins for your dispatch and delivery team members",
      "Restrict financial reports, expenses, and client ledgers to Admins",
      "Update or revoke access immediately whenever staff change",
    ],
    proTip: "Dispatch staff can log slips and payments without seeing your confidential profit margins.",
    primaryActionLabel: "Manage Team",
  },
  {
    navId: "baker-fill-timesheet",
    routeKey: "/admin/fill-timesheet",
    href: "/admin/fill-timesheet",
    title: "Log Timesheet",
    categoryLabel: "MANAGEMENT",
    tagline: "Manually log or adjust shift attendance for your production and delivery team.",
    capabilities: [
      "Add missing check-ins or off-site delivery hours quickly",
      "Keep payroll records complete across every shift",
      "Resolve attendance corrections with full admin control",
    ],
    proTip: "Review attendance logs before month-end payouts to avoid last-minute fixes.",
    primaryActionLabel: "Log Timesheet",
  },
  {
    navId: "baker-timesheet",
    routeKey: "/timesheet",
    href: "/timesheet",
    title: "Timesheets",
    categoryLabel: "MANAGEMENT",
    tagline: "View daily attendance, clock-in times, and shift totals for your team.",
    capabilities: [
      "Monitor who has clocked in and completed shifts each day",
      "Track monthly worked hours for reliable salary calculations",
      "Spot scheduling gaps before dispatch peaks",
    ],
    proTip: "Ensure your store geofence is set in Business Profile for accurate clock-ins.",
    primaryActionLabel: "View Timesheets",
  },
  {
    navId: "baker-broadcasts",
    routeKey: "/b2b/broadcasts",
    href: "/b2b/broadcasts",
    title: "Client Broadcasts",
    categoryLabel: "MANAGEMENT",
    tagline: "Send rate updates, holiday notices, and announcements to your wholesale buyers.",
    capabilities: [
      "Craft one announcement and reach all relevant B2B clients",
      "Communicate festival cutoffs, new products, or delivery timing changes",
      "Keep a history of messages sent to your client network",
    ],
    proTip: "Use broadcasts ahead of weekends or holidays to confirm client orders earlier.",
    primaryActionLabel: "Open Broadcasts",
  },
  {
    navId: "baker-smart-import",
    routeKey: "/b2b/smart-import",
    href: "/b2b/smart-import",
    title: "Smart Import",
    categoryLabel: "MANAGEMENT",
    tagline: "AI-assisted importer to turn rate lists, sheets, or bills into wholesale records.",
    capabilities: [
      "Upload spreadsheets, PDFs, or images to extract catalog items rapidly",
      "Review and edit every detected product before saving",
      "Cut onboarding setup time dramatically",
    ],
    proTip: "Import your wholesale SKU list first, then add clients and begin dispatching right away.",
    primaryActionLabel: "Open Smart Import",
  },
  {
    navId: "baker-profile",
    routeKey: "/b2b/store",
    href: "/b2b/store",
    title: "Business Profile",
    categoryLabel: "MANAGEMENT",
    tagline: "Set up your company branding, GSTIN, address, bank/UPI details, and logo.",
    capabilities: [
      "Add business identity details shown on dispatch slips and invoices",
      "Upload your logo, authorized signature, and UPI QR code",
      "Maintain consistent branding across every client-facing document",
    ],
    proTip: "Completing your Business Profile first makes every dispatch slip look sharp from day one.",
    primaryActionLabel: "Edit Business Profile",
  },
  {
    navId: "baker-subscription",
    routeKey: "/admin/subscription",
    href: "/admin/subscription",
    title: "Subscription",
    categoryLabel: "MANAGEMENT",
    tagline: "Check your CounterCub plan, limits, renewal date, and upgrade requests.",
    capabilities: [
      "Monitor active plan details, expiry date, and usage limits",
      "Request plan renewals or upgrades straight from your workspace",
      "Plan ahead as your wholesale catalog and team grow",
    ],
    proTip: "You can also request additional modes like Cafe POS or B2C Delivery anytime.",
    primaryActionLabel: "View Subscription",
  },
  {
    navId: "baker-support",
    routeKey: "/b2b/support",
    href: "/b2b/support",
    title: "Help & Support",
    categoryLabel: "MANAGEMENT",
    tagline: "Contact CounterCub support, track open tickets, or replay this interactive demo.",
    capabilities: [
      "Submit B2B issues or feature requests with screenshots attached",
      "Track responses and resolution status in real time",
      "Launch a full replay of this workspace walkthrough anytime",
    ],
    proTip: "Attach a screenshot when raising a ticket so our team can resolve it even faster.",
    primaryActionLabel: "Open Support",
  },
];

export const B2C_TOUR_CATALOG: TourCatalogEntry[] = [
  {
    navId: "b2c-today",
    routeKey: "/b2c",
    href: "/b2c",
    title: "Daily Route",
    categoryLabel: "OPERATIONS",
    tagline: "Run your daily home-delivery route with one-tap drop logging and live progress.",
    capabilities: [
      "See every scheduled delivery for today with pending drop counts",
      "Mark deliveries completed, adjust quantities, or log cash received on the go",
      "Track remaining stops effortlessly right from your mobile screen",
    ],
    proTip: "Tap pending drops as you complete each street so dues update automatically.",
    primaryActionLabel: "Open Daily Route",
  },
  {
    navId: "b2c-sell",
    routeKey: "/b2c/sell",
    href: "/b2c/sell",
    title: "Quick Sale",
    categoryLabel: "OPERATIONS",
    tagline: "Record ad-hoc doorstep or walk-in sales in just a couple of taps.",
    capabilities: [
      "Log instant sales without interrupting your scheduled route sheet",
      "Choose cash, UPI, or credit and assign to an existing or walk-in customer",
      "Keep daily revenue and stock quantities perfectly synchronized",
    ],
    proTip: "Ideal for extra requests on the road — logs immediately into your daily totals.",
    primaryActionLabel: "Record Quick Sale",
  },
  {
    navId: "b2c-customers",
    routeKey: "/b2c/customers",
    href: "/b2c/customers",
    title: "Customers & Dues",
    categoryLabel: "OPERATIONS",
    tagline: "Manage household subscribers, delivery frequencies, and pending monthly dues.",
    capabilities: [
      "Organize customers with phone numbers, addresses, and regular quantities",
      "Track running balances, unpaid dues, and payment collection history",
      "Record collections quickly and keep household ledgers crystal clear",
    ],
    proTip: "Add your recurring delivery customers first so your Daily Route populates automatically.",
    primaryActionLabel: "Manage Customers",
  },
  {
    navId: "b2c-products",
    routeKey: "/b2c/products",
    href: "/b2c/products",
    title: "Products & Rates",
    categoryLabel: "OPERATIONS",
    tagline: "Set delivery items, rates, and optional stock alerts for your B2C catalog.",
    capabilities: [
      "Manage product pricing, units, and active availability",
      "Update rates cleanly without affecting historical sales records",
      "Monitor low or out-of-stock quantities when inventory tracking is enabled",
    ],
    proTip: "Keep your item list concise and clearly named so quick-tap delivery logging stays fast.",
    primaryActionLabel: "Manage Products",
  },
  {
    navId: "b2c-money",
    routeKey: "/b2c/money",
    href: "/b2c/money",
    title: "Sales & Profit",
    categoryLabel: "FINANCE",
    tagline: "See your daily collections, pending dues, expenses, and net profit at a glance.",
    capabilities: [
      "Compare collected cash/UPI against credit sales and expenses",
      "Track monthly performance trends across your delivery routes",
      "Spot uncollected dues early to keep cashflow healthy",
    ],
    proTip: "Check this screen every evening after finishing your route to close the day with confidence.",
    primaryActionLabel: "View Sales & Profit",
  },
  {
    navId: "b2c-smart-import",
    routeKey: "/smart-import?channel=b2c",
    href: "/smart-import?channel=b2c",
    title: "Smart Import",
    categoryLabel: "MANAGEMENT",
    tagline: "Import existing customer lists or product rates quickly using AI.",
    capabilities: [
      "Upload spreadsheets, notes, or images to extract your delivery items",
      "Review and confirm every detected entry before saving to your store",
      "Go live in minutes instead of typing rows manually",
    ],
    proTip: "Ideal if you are migrating from paper notebooks or spreadsheets.",
    primaryActionLabel: "Open Smart Import",
  },
  {
    navId: "b2c-profile",
    routeKey: "/admin/store",
    href: "/admin/store",
    title: "Business Profile",
    categoryLabel: "MANAGEMENT",
    tagline: "Configure your business name, logo, phone number, address, and payment QR.",
    capabilities: [
      "Keep customer-facing receipts and WhatsApp bills branded to your store",
      "Upload your UPI QR code for effortless doorstep digital payments",
      "Manage contact details and tax identifiers from one screen",
    ],
    proTip: "Add your phone number and UPI ID first so customers can pay and reach you easily.",
    primaryActionLabel: "Edit Business Profile",
  },
  {
    navId: "b2c-users",
    routeKey: "/admin/users",
    href: "/admin/users",
    title: "Team & Roles",
    categoryLabel: "MANAGEMENT",
    tagline: "Add delivery staff accounts and keep financial insights limited to Admins.",
    capabilities: [
      "Create logins for delivery boys or route helpers",
      "Keep Sales & Profit and store settings restricted to Store Admins",
      "Manage or deactivate accounts anytime from your dashboard",
    ],
    proTip: "Give each delivery helper their own login for clear accountability on every drop.",
    primaryActionLabel: "Manage Team",
  },
  {
    navId: "b2c-subscription",
    routeKey: "/admin/subscription",
    href: "/admin/subscription",
    title: "Subscription",
    categoryLabel: "MANAGEMENT",
    tagline: "View your active CounterCub plan, limits, and renewal options.",
    capabilities: [
      "Check your plan name, expiry date, and customer/seat limits",
      "Request renewals or upgrades directly from CounterCub",
      "Track workspace capacity as your subscriber base grows",
    ],
    proTip: "Reach out via Subscription anytime if you want to add B2B Wholesale or Cafe POS.",
    primaryActionLabel: "View Subscription",
  },
  {
    navId: "b2c-support",
    routeKey: "/admin/support",
    href: "/admin/support",
    title: "Help & Support",
    categoryLabel: "MANAGEMENT",
    tagline: "Get fast help from CounterCub support or replay this onboarding tour anytime.",
    capabilities: [
      "Raise support tickets with screenshots straight from your phone",
      "Track issue progress and replies from our team",
      "Replay the interactive walkthrough whenever you need a refresher",
    ],
    proTip: "Use Replay Workspace Tour here anytime you want to refresh yourself on each page.",
    primaryActionLabel: "Open Support",
  },
];

export const ACCOUNT_EXTRA_ENTRIES: TourCatalogEntry[] = [
  {
    navId: "profile",
    routeKey: "/profile",
    href: "/profile",
    title: "My Profile & Password",
    categoryLabel: "ACCOUNT",
    tagline: "Manage your personal contact information and keep your Store Admin password secure.",
    capabilities: [
      "Review your account role, email, and store assignment",
      "Update your phone and emergency contact numbers",
      "Change your password anytime using strong security standards",
    ],
    proTip: "Keep your contact email verified so password resets and alerts always reach you.",
  },
];

function applyDynamicLabels(entry: TourCatalogEntry, modules: EnabledWorkspaceModules): TourCatalogEntry {
  if (entry.navId === "inventory" && modules.posInventory) {
    return {
      ...entry,
      title: "Menu & Inventory",
      tagline: "Manage your menu catalog, pricing, raw materials, and live low-stock alerts.",
    };
  }
  if (entry.navId === "baker-products" && modules.b2bInventory) {
    return {
      ...entry,
      title: "Products & Inventory",
      tagline: "Manage wholesale products, rates, raw material stock, and reorder alerts.",
    };
  }
  if (entry.navId === "b2c-products" && modules.b2cInventory) {
    return {
      ...entry,
      title: "Products & Inventory",
      tagline: "Manage delivery items, rates, live stock levels, and low-stock warnings.",
    };
  }
  return entry;
}

export function getTourStepsForMode(
  mode: WorkspaceMode,
  modules: EnabledWorkspaceModules,
  visibleNavIds?: string[] | null
): TourCatalogEntry[] {
  const enabledModesCount =
    (modules.billing ? 1 : 0) + (modules.bakerMode ? 1 : 0) + (modules.b2cMode ? 1 : 0);

  let base: TourCatalogEntry[];
  if (mode === "b2c") {
    base = B2C_TOUR_CATALOG;
  } else if (mode === "baker") {
    base = B2B_TOUR_CATALOG.filter((item) => {
      if (item.navId === "baker-billing" && !modules.billing) return false;
      if (item.navId === "baker-sales-analytics" && modules.paymentAnalytics === false) return false;
      if (
        (item.navId === "baker-timesheet" || item.navId === "baker-fill-timesheet") &&
        !modules.timesheet
      ) {
        return false;
      }
      return true;
    });
  } else {
    base = CAFE_TOUR_CATALOG.filter((item) => {
      if (item.navId === "admin-sales" && modules.paymentAnalytics === false) return false;
      if (
        (item.navId === "timesheet" || item.navId === "fill-timesheet") &&
        !modules.timesheet
      ) {
        return false;
      }
      return true;
    });
  }

  // Strictly match what is actually visible in the sidebar (e.g. hides Log Timesheet when
  // no staff exist, hides staff-only Timesheets for admins, hides plan-gated entries, etc.)
  if (Array.isArray(visibleNavIds)) {
    const visibleSet = new Set(visibleNavIds);
    base = base.filter((item) => visibleSet.has(item.navId));
  }

  const normalized = base.map((item) => applyDynamicLabels(item, modules));
  return enabledModesCount >= 2 ? [MODE_SWITCHER_STEP, ...normalized] : normalized;
}

export function getPageIntroForPathname(
  pathname: string,
  mode: WorkspaceMode,
  modules: EnabledWorkspaceModules
): TourCatalogEntry | null {
  const cleanPath = (pathname || "/").split("?")[0] || "/";

  const modeCatalog =
    mode === "b2c"
      ? B2C_TOUR_CATALOG
      : mode === "baker"
        ? B2B_TOUR_CATALOG
        : CAFE_TOUR_CATALOG;

  const allCandidates = [
    ...modeCatalog,
    ...CAFE_TOUR_CATALOG,
    ...B2B_TOUR_CATALOG,
    ...B2C_TOUR_CATALOG,
    ...ACCOUNT_EXTRA_ENTRIES,
  ];

  // Exact match first (preferring active mode catalog)
  const exact = allCandidates.find((entry) => entry.routeKey === cleanPath);
  if (exact) return applyDynamicLabels(exact, modules);

  // Prefix matches for detail routes (e.g. /b2b/customers/[id])
  if (cleanPath.startsWith("/b2b/customers/")) {
    const match = B2B_TOUR_CATALOG.find((e) => e.navId === "baker-customers");
    return match ? applyDynamicLabels(match, modules) : null;
  }
  if (cleanPath.startsWith("/smart-import")) {
    const match = allCandidates.find((e) => e.routeKey === "/smart-import");
    return match ? applyDynamicLabels(match, modules) : null;
  }

  return null;
}

export function getQuickStartActionsForMode(mode: WorkspaceMode): QuickStartAction[] {
  if (mode === "b2c") {
    return [
      {
        id: "qs-profile",
        label: "Complete Business Profile",
        description: "Add store name, phone & UPI QR",
        href: "/admin/store",
        iconKey: "store",
      },
      {
        id: "qs-import",
        label: "Smart Import with AI",
        description: "Load items & rates in minutes",
        href: "/smart-import?channel=b2c",
        iconKey: "import",
      },
      {
        id: "qs-route",
        label: "Open Daily Route",
        description: "Start tracking today's drops",
        href: "/b2c",
        iconKey: "route",
      },
    ];
  }
  if (mode === "baker") {
    return [
      {
        id: "qs-profile",
        label: "Complete Business Profile",
        description: "Set GSTIN, logo & UPI QR",
        href: "/b2b/store",
        iconKey: "store",
      },
      {
        id: "qs-import",
        label: "Smart Import Catalog",
        description: "Upload rate list via AI",
        href: "/b2b/smart-import",
        iconKey: "import",
      },
      {
        id: "qs-dispatch",
        label: "Create First Dispatch Slip",
        description: "Start wholesale billing",
        href: "/b2b/dispatch",
        iconKey: "dispatch",
      },
    ];
  }
  return [
    {
      id: "qs-profile",
      label: "Complete Business Profile",
      description: "Add GSTIN, logo & UPI QR",
      href: "/admin/store",
      iconKey: "store",
    },
    {
      id: "qs-import",
      label: "Smart Import Menu",
      description: "Upload menu photo or CSV",
      href: "/smart-import",
      iconKey: "import",
    },
    {
      id: "qs-team",
      label: "Add Team Members",
      description: "Create staff & cashier logins",
      href: "/admin/users",
      iconKey: "users",
    },
  ];
}
