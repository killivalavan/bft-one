import type { Metadata } from "next";
import { CounterCubLandingPage, type LandingFaqItem } from "@/components/marketing/CounterCubLandingPage";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.countercub.com";

export const metadata: Metadata = {
  title: {
    absolute:
      "CounterCub — Free POS & B2B Billing Dashboard (Free Forever)",
  },
  description:
    "Get a Free POS & B2B Billing Dashboard — Free Forever (₹0/mo for up to 5 products). Fast billing, GST invoices, inventory, WhatsApp receipts & B2C delivery.",
  keywords: [
    "free POS",
    "free POS software",
    "free POS dashboard",
    "B2B billing dashboard",
    "free B2B billing software",
    "free dashboard forever",
    "free billing software India",
    "free POS software for small shop",
    "POS billing software India",
    "cafe POS software India",
    "pharmacy billing software India",
    "water can delivery billing app India",
    "home food tiffin delivery pending ledger software",
    "B2C daily delivery empty jar tracking app",
    "medical store billing software",
    "supermarket grocery kirana POS",
    "tea shop bakery billing software",
    "GST invoice billing software",
    "UPI WhatsApp billing POS",
    "staff geofence attendance payroll software India",
    "B2B wholesale dispatch ledger software",
    "cloud POS system",
    "offline PWA billing software",
    "multi-currency POS system",
  ],
  alternates: {
    canonical: BASE_URL,
    languages: {
      "en-IN": BASE_URL,
      "en-US": BASE_URL,
      "en-AE": BASE_URL,
      "en-GB": BASE_URL,
      "en-SG": BASE_URL,
      "x-default": BASE_URL,
    },
  },
  verification: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
    : undefined,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    alternateLocale: ["en_US", "en_GB", "en_AE", "en_SG"],
    url: BASE_URL,
    siteName: "CounterCub",
    title:
      "CounterCub — Free POS & B2B Billing Dashboard (Free Forever)",
    description:
      "Start with a Free POS & B2B Billing Dashboard forever (₹0/mo for up to 5 products). GST/tax invoices, WhatsApp receipts, inventory, GPS staff payroll & B2C delivery.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "CounterCub — Free POS & B2B Billing Dashboard (Free Forever)",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title:
      "CounterCub — Free POS & B2B Billing Dashboard (Free Forever)",
    description:
      "Free Forever POS & B2B Billing Dashboard (₹0/mo for up to 5 products). Offline-ready billing, GST invoices, WhatsApp receipts, inventory & GPS payroll.",
    images: ["/og-image.png"],
  },
};

const SITE_FAQS: LandingFaqItem[] = [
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
    question: "Do I need a laptop for water can or home food delivery?",
    answer:
      "No. B2C Mobile Mode is 100% smartphone-first with 1-tap route drops, empty can/tiffin tracking, advance wallets, pending dues, and WhatsApp UPI bills.",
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
  {
    question: "How does GPS geofenced attendance and payroll work?",
    answer:
      "Set your shop's GPS radius so staff can only punch in on-site. Attendance flows directly into timesheets, salary settlements, and 1-click WhatsApp PDF payslips.",
  },
  {
    question: "Can I import my product list from Excel or CSV?",
    answer:
      "Yes. AI Smart Import maps product names, SKUs, prices, and categories from Excel or CSV, validates rows before saving, and supports 1-click rollback.",
  },
  {
    question: "Does CounterCub support Indian (₹, UPI, GST) and global currencies?",
    answer:
      "Yes. Indian GST, UPI, and ₹ INR are built in alongside 36+ global currencies (USD, AED, GBP, EUR, SGD, and more) with per-store timezone settings.",
  },
];

const JSON_LD_GRAPH = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${BASE_URL}/#organization`,
      name: "CounterCub",
      url: BASE_URL,
      email: "support@countercub.com",
      logo: {
        "@type": "ImageObject",
        url: `${BASE_URL}/countercub-logo.png`,
        width: 512,
        height: 512,
      },
      image: `${BASE_URL}/countercub-logo.png`,
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: "support@countercub.com",
      },
      description:
        "Zero-Trust Multi-Tenant Free POS, B2B Billing Dashboard, Inventory, Staff Attendance, and Payroll Operating System.",
    },
    {
      "@type": "WebSite",
      "@id": `${BASE_URL}/#website`,
      url: BASE_URL,
      name: "CounterCub",
      description:
        "Free POS & B2B Billing Dashboard (Free Forever for up to 5 active products) for cafes, pharmacies, supermarkets, retail shops, wholesale distributors, and B2C delivery.",
      publisher: { "@id": `${BASE_URL}/#organization` },
      inLanguage: ["en-IN", "en-US", "en-GB", "en-AE", "en-SG"],
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${BASE_URL}/#software`,
      name: "CounterCub — Free POS & B2B Billing Dashboard",
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "Free POS, B2B Billing Dashboard, Inventory, Payroll & Delivery ERP",
      operatingSystem: "Web, PWA, Windows, macOS, Android, iOS",
      url: BASE_URL,
      image: `${BASE_URL}/og-image.png`,
      screenshot: `${BASE_URL}/og-image.png`,
      isAccessibleForFree: true,
      description:
        "Free Forever POS & B2B Billing Dashboard (₹0/month for up to 5 active products). Includes counter POS, GST invoices, WhatsApp receipts, inventory & recipes, GPS staff payroll, and mobile B2C delivery.",
      publisher: { "@id": `${BASE_URL}/#organization` },
      areaServed: [
        "IN",
        "US",
        "AE",
        "GB",
        "SG",
        "MY",
        "SA",
        "AU",
        "CA",
        "EU",
      ],
      featureList: [
        "Cafe, Tea Shop & Restaurant POS Billing",
        "Pharmacy & Medical Store Billing & Stock Tracking",
        "Supermarket, Kirana & General Retail GST Invoicing",
        "WhatsApp Digital Receipts, Dispatch Slips & Payslips",
        "UPI QR Checkout & 36+ International Currencies",
        "Inventory, Recipes, Supplier Purchase Orders & Wastage Control",
        "GPS Geofenced Staff Attendance, Timesheets & Automated Payroll",
        "AI Expense Inflation Advisor & AI Smart Excel/CSV Import",
        "Offline-First PWA Billing & IndexedDB Sync Engine",
        "B2B Wholesale Dispatch, Customer Ledgers & 3D Business City Dashboard",
        "Mobile-First B2C Home Delivery Mode for Water Can Suppliers, Home Food & Tiffin Services with Empty Container & Pending Tracking",
      ],
      offers: [
        {
          "@type": "Offer",
          name: "Free",
          price: "0",
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
        },
        {
          "@type": "Offer",
          name: "Basic",
          price: "199",
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
        },
        {
          "@type": "Offer",
          name: "Pro",
          price: "299",
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
        },
        {
          "@type": "Offer",
          name: "Business",
          price: "499",
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
        },
      ],
    },
    {
      "@type": "FAQPage",
      "@id": `${BASE_URL}/#faq`,
      mainEntity: SITE_FAQS.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer,
        },
      })),
    },
  ],
};

/**
 * Public landing page. The edge router rewrites `/` on the marketing host
 * (localhost / countercub.com / www.countercub.com) to this route, and redirects
 * `/site` on shop and platform admin hosts, so it only ever renders on the public website.
 */
export default function SitePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(JSON_LD_GRAPH).replace(/</g, "\\u003c"),
        }}
      />
      <CounterCubLandingPage faqs={SITE_FAQS} />
    </>
  );
}
