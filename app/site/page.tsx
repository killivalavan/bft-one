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
      "Yes. CounterCub offers a Free Dashboard Forever plan at ₹0/month with up to 5 active products, 1 store admin account, POS & PDF billing, and offline PWA support — no credit card required and no expiry. You can upgrade anytime as your catalog or team grows.",
  },
  {
    question: "Which businesses can use CounterCub POS, B2B & B2C software?",
    answer:
      "CounterCub works for cafes, tea shops, bakeries, pharmacies, supermarkets, retail shops, B2B wholesale distributors, and small mobile-first B2C vendors like 20L water can suppliers, home food / tiffin services, and fresh milk delivery.",
  },
  {
    question: "I run a water can supply or home food delivery business with only a smartphone — do I need a laptop?",
    answer:
      "No laptop or desktop is needed. CounterCub's B2C Mobile Mode is built 100% smartphone-first with big thumb buttons, a daily apartment/area route checklist, empty can/tiffin return tracking, prepaid advance wallet & monthly pending ledger, and 1-tap WhatsApp UPI bills.",
  },
  {
    question: "Can I generate GST or tax invoices and send bills on WhatsApp?",
    answer:
      "Yes. You can create counter POS bills and official GST/tax invoices with your store GSTIN, UPI ID checkout, and digital signature, then share PDF receipts or bills directly to customers on WhatsApp.",
  },
  {
    question: "Does CounterCub work offline when the internet drops?",
    answer:
      "Yes. CounterCub is an offline-first Progressive Web App (PWA) with an IndexedDB local store and sync engine so supported counter billing workflows continue during internet outages and sync automatically once connectivity returns.",
  },
  {
    question: "How does GPS geofenced staff attendance and automated payroll work?",
    answer:
      "Store admins set the shop's GPS location and radius. Staff punch in only when inside the configured store geofence, and their attendance feeds directly into timesheets, deductions, salary settlements, and 1-click WhatsApp PDF payslips.",
  },
  {
    question:
      "Can I import my existing pharmacy, grocery, or cafe product list from Excel or CSV?",
    answer:
      "Yes. CounterCub includes AI Smart Import that analyzes Excel and CSV files, maps your product names, SKUs, prices, and categories automatically, validates rows before saving, and supports 1-click rollback.",
  },
  {
    question:
      "Does CounterCub support both Indian (₹ INR, UPI, GST) and international currencies?",
    answer:
      "Yes. CounterCub supports Indian GST invoices, UPI checkout, and INR by default, plus 36+ global currencies including USD, AED, GBP, EUR, SGD, MYR, SAR, QAR, AUD, and CAD with per-store timezone settings.",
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
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD_GRAPH) }}
      />
      <CounterCubLandingPage faqs={SITE_FAQS} />
    </>
  );
}
