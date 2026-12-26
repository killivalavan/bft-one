"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { supabaseClient } from "@/lib/supabaseClient";
import { useTenant, isValidCustomLogo, isValidCustomSig } from "@/lib/context/TenantContext";
import { getAuthHeaders } from "@/lib/auth/clientAuth";
import { useToast } from "@/components/ui/Toast";
import { Input } from "@/components/ui/Input";
import { ImageCropperModal } from "@/components/ui/ImageCropperModal";
import {
  Store, Image as ImageIcon, Save,
  Phone, Mail, MapPin, Receipt, RefreshCw,
  FileSignature, Building2, Crop,
  Navigation, Crosshair, ExternalLink, ShieldCheck, LocateFixed,
  ClipboardPaste, Check, Loader2, CreditCard, CalendarCheck2, Copy,
  Star, Sparkles, ArrowRight, Info, QrCode, Upload, Trash2
} from "lucide-react";
import { saveShopGeofence, parseCoordinatesInput, metersBetween } from "@/lib/geofence";
import { useProfile } from "@/lib/hooks/useProfile";
import { formatCafeName } from "@/lib/utils/bakerUtils";
import { cn } from "@/lib/utils/cn";
import { getBusinessStoreId } from "@/lib/utils/storeIdGenerator";
import { extractQrFromImage } from "@/lib/utils/qrExtractor";
import {
  computeEarnedPoints,
  normalizeLoyaltyConfig,
  type LoyaltyConfig,
} from "@/lib/services/customerLoyaltyEngine";
import {
  DEFAULT_WHATSAPP_CONFIG,
  normalizeWhatsAppConfig,
  type WhatsAppStoreConfig,
} from "@/lib/whatsapp/whatsappConfig";
import { generateWhatsAppSlipMessage } from "@/lib/utils/b2bSlipWhatsapp";
import { MessageCircle } from "lucide-react";

const ROOT_TEMPLATE_BUSINESS_ID = "a0000000-0000-0000-0000-000000000001";
const LEGACY_DUMMY_PHONE = "+91 98765 43210";
const LEGACY_DUMMY_ADDRESS =
  "255, Rajiv Gandhi Salai (OMR), Navalur, Chennai, Tamil Nadu, India - 600130";

function stripLegacyDummyValue(
  value: string | null | undefined,
  dummyValue: string,
  isRootDefault: boolean
): string {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  if (!isRootDefault && trimmed === dummyValue) return "";
  return trimmed;
}

function isLegacyDummyCoords(
  lat: number | string | null | undefined,
  lng: number | string | null | undefined,
  isRootDefault: boolean
): boolean {
  if (isRootDefault) return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat === 12.8439 && nLng === 80.2268;
}

export function StoreSettings() {
  const { business, refreshBusiness, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const { flags } = useProfile();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const sym = business?.currency_symbol || "₹";
  const isB2bRoute = Boolean(pathname?.startsWith("/b2b"));
  const isSuperAdmin = !!flags?.isSuperAdmin;
  const { storeId: storeReferenceId, employeePrefix } = getBusinessStoreId(business);
  const isTimesheetInitial = isModuleEnabled("timesheet");
  const [timesheetEnabled, setTimesheetEnabled] = useState<boolean>(isTimesheetInitial);
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyConfig>(() =>
    normalizeLoyaltyConfig((business as any)?.enabled_modules?.loyalty_config)
  );
  const [whatsappConfig, setWhatsappConfig] = useState<WhatsAppStoreConfig>(() => {
    if (typeof window !== "undefined" && business?.id) {
      try {
        const extra = JSON.parse(localStorage.getItem(`bftone_tenant_extra_${business.id}`) || "{}");
        if (extra.whatsapp_config) return normalizeWhatsAppConfig(extra.whatsapp_config);
      } catch {}
    }
    return normalizeWhatsAppConfig((business as any)?.enabled_modules?.whatsapp_config);
  });

  const isInitialRoot = business?.id === ROOT_TEMPLATE_BUSINESS_ID;
  const [name, setName] = useState(formatCafeName(business?.name || ""));
  const [logoUrl, setLogoUrl] = useState(() => {
    if (typeof window !== "undefined" && business?.id) {
      try {
        const extra = JSON.parse(localStorage.getItem(`bftone_tenant_extra_${business.id}`) || "{}");
        if (isValidCustomLogo(extra.logo_url)) return extra.logo_url;
      } catch {}
    }
    return isValidCustomLogo(business?.logo_url) ? (business!.logo_url as string) : "";
  });
  const [signatureUrl, setSignatureUrl] = useState(() => {
    if (typeof window !== "undefined" && business?.id) {
      try {
        const extra = JSON.parse(localStorage.getItem(`bftone_tenant_extra_${business.id}`) || "{}");
        if (isValidCustomSig(extra.signature_url)) return extra.signature_url;
      } catch {}
    }
    const dbSig = (business as any)?.signature_url;
    return isValidCustomSig(dbSig) ? dbSig : "";
  });
  const [address, setAddress] = useState(() =>
    stripLegacyDummyValue((business as any)?.address, LEGACY_DUMMY_ADDRESS, isInitialRoot)
  );
  const [phone, setPhone] = useState(() =>
    stripLegacyDummyValue((business as any)?.phone, LEGACY_DUMMY_PHONE, isInitialRoot)
  );
  const [storeEmail, setStoreEmail] = useState(() => {
    if (typeof window !== "undefined" && business?.id) {
      try {
        const extra = JSON.parse(localStorage.getItem(`bftone_tenant_extra_${business.id}`) || "{}");
        if (extra.store_email) return extra.store_email;
      } catch {}
    }
    return (business as any)?.store_email || (business as any)?.enabled_modules?.store_email || "";
  });
  const [gstin, setGstin] = useState((business as any)?.gstin || "");
  const [upiId, setUpiId] = useState(() => {
    if (typeof window !== "undefined" && business?.id) {
      try {
        const extra = JSON.parse(localStorage.getItem(`bftone_tenant_extra_${business.id}`) || "{}");
        if (extra.upi_id) return extra.upi_id;
      } catch {}
    }
    return (business as any)?.upi_id || (business as any)?.enabled_modules?.upi_id || "";
  });
  const [gpayNumber, setGpayNumber] = useState(() => {
    if (typeof window !== "undefined" && business?.id) {
      try {
        const extra = JSON.parse(localStorage.getItem(`bftone_tenant_extra_${business.id}`) || "{}");
        if (extra.gpay_number) return extra.gpay_number;
      } catch {}
    }
    return (business as any)?.gpay_number || (business as any)?.enabled_modules?.gpay_number || "";
  });
  const [upiQrUrl, setUpiQrUrl] = useState<string>(() => {
    if (typeof window !== "undefined" && business?.id) {
      try {
        const extra = JSON.parse(localStorage.getItem(`bftone_tenant_extra_${business.id}`) || "{}");
        if (extra.upi_qr_url) return extra.upi_qr_url;
      } catch {}
    }
    return (business as any)?.upi_qr_url || (business as any)?.enabled_modules?.upi_qr_url || "";
  });

  // Store Geofence & Location state
  const hasInitialDummyCoords = isLegacyDummyCoords(
    business?.geofence_lat,
    business?.geofence_lng,
    isInitialRoot
  );
  const [geofenceLat, setGeofenceLat] = useState<string>(
    !hasInitialDummyCoords &&
      business?.geofence_lat !== null &&
      business?.geofence_lat !== undefined &&
      !isNaN(Number(business.geofence_lat))
      ? String(business.geofence_lat)
      : (isInitialRoot ? "12.8439" : "")
  );
  const [geofenceLng, setGeofenceLng] = useState<string>(
    !hasInitialDummyCoords &&
      business?.geofence_lng !== null &&
      business?.geofence_lng !== undefined &&
      !isNaN(Number(business.geofence_lng))
      ? String(business.geofence_lng)
      : (isInitialRoot ? "80.2268" : "")
  );
  const [geofenceRadius, setGeofenceRadius] = useState<number>(
    business?.geofence_radius_meters || 150
  );
  const [geofenceEnabled, setGeofenceEnabled] = useState<boolean>(
    hasInitialDummyCoords ? false : (business?.geofence_enabled ?? false)
  );
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [quickPasteInput, setQuickPasteInput] = useState("");
  const [testingDevice, setTestingDevice] = useState(false);
  const [deviceTestResult, setDeviceTestResult] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);

  // Sync state whenever active business changes or when tab mounts
  useEffect(() => {
    if (business) {
      const bizId = business.id;
      let localExtra: any = {};
      let localShopLoc: any = {};
      try {
        if (typeof window !== "undefined") {
          const extraJson = localStorage.getItem(`bftone_tenant_extra_${bizId}`);
          if (extraJson) localExtra = JSON.parse(extraJson);

          const scopedShopStr = localStorage.getItem(`bftone_shop_location_${bizId}`);
          if (scopedShopStr) {
            localShopLoc = JSON.parse(scopedShopStr);
          } else {
            const legacyStr = localStorage.getItem("bftone_shop_location");
            if (legacyStr) {
              const parsed = JSON.parse(legacyStr);
              if (parsed.businessId === bizId) localShopLoc = parsed;
            }
          }
        }
      } catch { }

      setName(formatCafeName(business.name || localExtra.name || ""));

      const isRootDefault = bizId === ROOT_TEMPLATE_BUSINESS_ID;

      // Only show real custom logos/signatures — otherwise render empty placeholder
      const hasCustomDbLogo = isValidCustomLogo(business.logo_url);
      const hasCustomLocalLogo = isValidCustomLogo(localExtra.logo_url);
      const resolvedLogo = hasCustomDbLogo
        ? (business.logo_url as string)
        : (hasCustomLocalLogo ? localExtra.logo_url : "");
      setLogoUrl(resolvedLogo);

      const hasCustomDbSig = isValidCustomSig((business as any).signature_url);
      const hasCustomLocalSig = isValidCustomSig(localExtra.signature_url);
      const resolvedSig = hasCustomDbSig
        ? ((business as any).signature_url as string)
        : (hasCustomLocalSig ? localExtra.signature_url : "");
      setSignatureUrl(resolvedSig);

      setAddress(
        stripLegacyDummyValue((business as any).address, LEGACY_DUMMY_ADDRESS, isRootDefault) ||
        stripLegacyDummyValue(localExtra.address, LEGACY_DUMMY_ADDRESS, isRootDefault)
      );
      setPhone(
        stripLegacyDummyValue((business as any).phone, LEGACY_DUMMY_PHONE, isRootDefault) ||
        stripLegacyDummyValue(localExtra.phone, LEGACY_DUMMY_PHONE, isRootDefault)
      );
      setStoreEmail(
        (business as any).store_email ||
        (business as any).enabled_modules?.store_email ||
        localExtra.store_email ||
        ""
      );
      setGstin((business as any).gstin || localExtra.gstin || "");
      setUpiId((business as any).upi_id || (business as any).enabled_modules?.upi_id || localExtra.upi_id || "");
      setGpayNumber((business as any).gpay_number || (business as any).enabled_modules?.gpay_number || localExtra.gpay_number || "");
      setUpiQrUrl((business as any).upi_qr_url || (business as any).enabled_modules?.upi_qr_url || localExtra.upi_qr_url || "");

      // Prioritize active business record from database, then tenant-scoped cache
      const dbHasDummyCoords = isLegacyDummyCoords(
        business.geofence_lat,
        business.geofence_lng,
        isRootDefault
      );
      const localLocHasDummyCoords = isLegacyDummyCoords(
        localShopLoc.lat,
        localShopLoc.lng,
        isRootDefault
      );
      const localExtraHasDummyCoords = isLegacyDummyCoords(
        localExtra.geofence_lat,
        localExtra.geofence_lng,
        isRootDefault
      );

      const bLat = (!dbHasDummyCoords && business.geofence_lat !== null && business.geofence_lat !== undefined && !isNaN(Number(business.geofence_lat)))
        ? String(business.geofence_lat)
        : ((!localLocHasDummyCoords && localShopLoc.lat !== undefined && localShopLoc.lat !== null && !isNaN(Number(localShopLoc.lat)))
          ? String(localShopLoc.lat)
          : ((!localExtraHasDummyCoords && localExtra.geofence_lat !== undefined && localExtra.geofence_lat !== null && !isNaN(Number(localExtra.geofence_lat)))
            ? String(localExtra.geofence_lat)
            : (isRootDefault ? "12.8439" : "")));

      const bLng = (!dbHasDummyCoords && business.geofence_lng !== null && business.geofence_lng !== undefined && !isNaN(Number(business.geofence_lng)))
        ? String(business.geofence_lng)
        : ((!localLocHasDummyCoords && localShopLoc.lng !== undefined && localShopLoc.lng !== null && !isNaN(Number(localShopLoc.lng)))
          ? String(localShopLoc.lng)
          : ((!localExtraHasDummyCoords && localExtra.geofence_lng !== undefined && localExtra.geofence_lng !== null && !isNaN(Number(localExtra.geofence_lng)))
            ? String(localExtra.geofence_lng)
            : (isRootDefault ? "80.2268" : "")));

      const bRadius = (business.geofence_radius_meters && !isNaN(Number(business.geofence_radius_meters)))
        ? Number(business.geofence_radius_meters)
        : (localShopLoc.radius || (localExtra.geofence_radius_meters ? Number(localExtra.geofence_radius_meters) : 150));

      const hasValidCoords = Boolean(bLat && bLng);
      const bEnabled = !hasValidCoords
        ? false
        : (business.geofence_enabled !== undefined
          ? business.geofence_enabled
          : (localShopLoc.enabled !== undefined
            ? localShopLoc.enabled
            : (localExtra.geofence_enabled !== undefined ? localExtra.geofence_enabled : false)));

      setGeofenceLat(bLat);
      setGeofenceLng(bLng);
      setGeofenceRadius(Number(bRadius) || 150);
      setGeofenceEnabled(Boolean(bEnabled));
      setTimesheetEnabled(isModuleEnabled("timesheet"));
      setLoyaltyConfig(
        normalizeLoyaltyConfig((business as any).enabled_modules?.loyalty_config)
      );
      setWhatsappConfig(
        normalizeWhatsAppConfig(
          (business as any).enabled_modules?.whatsapp_config || localExtra.whatsapp_config
        )
      );
    }
  }, [business?.id, business?.logo_url, (business as any)?.signature_url, (business as any)?.upi_id, (business as any)?.gpay_number, (business as any)?.enabled_modules]);

  // Cropper Modal States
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

  // Strict Image Selection Handler for Logo
  function handleSelectLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Strict image format validation
    const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!validTypes.includes(file.type.toLowerCase())) {
      toast({
        title: "Invalid File Format",
        description: "Only image files (PNG, JPG, JPEG, WEBP) are allowed.",
        variant: "error",
      });
      e.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "File too large", description: "Image size must be under 5MB", variant: "error" });
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const src = event.target?.result as string;
      if (src) {
        setCropperState({
          isOpen: true,
          imageSrc: src,
          cropType: "logo",
          aspectRatio: 1,
          title: "Crop Shop Logo (1:1 Square)",
          minSize: 60,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  // Strict Image Selection Handler for Signature
  function handleSelectSignature(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Strict image format validation
    const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!validTypes.includes(file.type.toLowerCase())) {
      toast({
        title: "Invalid File Format",
        description: "Only image files (PNG, JPG, JPEG, WEBP) are allowed.",
        variant: "error",
      });
      e.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "File too large", description: "Image size must be under 5MB", variant: "error" });
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const src = event.target?.result as string;
      if (src) {
        setCropperState({
          isOpen: true,
          imageSrc: src,
          cropType: "signature",
          aspectRatio: 1,
          title: "Crop Authorised Signature / Stamp (1:1 Square)",
          minSize: 80,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  // Persist Payment QR Code directly to localStorage & backend DB
  async function persistUpiQr(qrDataUrl: string, detectedUpiId?: string | null) {
    setUpiQrUrl(qrDataUrl);
    const shouldAutofillUpi = Boolean(detectedUpiId && !upiId.trim());
    if (shouldAutofillUpi && detectedUpiId) {
      setUpiId(detectedUpiId);
    }

    if (!business?.id) return;

    const patch: Record<string, string> = {
      upi_qr_url: qrDataUrl,
      ...(shouldAutofillUpi && detectedUpiId ? { upi_id: detectedUpiId } : {}),
    };

    try {
      const extraKey = `bftone_tenant_extra_${business.id}`;
      const existingExtra = JSON.parse(localStorage.getItem(extraKey) || "{}");
      localStorage.setItem(extraKey, JSON.stringify({ ...existingExtra, ...patch }));

      const cachedStr = localStorage.getItem("bftone_tenant_cache");
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        localStorage.setItem("bftone_tenant_cache", JSON.stringify({
          ...parsed,
          business: { ...(parsed.business || {}), ...patch },
        }));
      }
    } catch (e) {
      console.warn("Local QR storage write warning:", e);
    }

    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/business/profile", {
        method: "POST",
        headers,
        body: JSON.stringify({ businessId: business.id, ...patch }),
      });
      if (res.ok) await refreshBusiness();
    } catch (e) {
      console.warn("Direct QR DB sync warning:", e);
    }
  }

  // Strict Image Selection Handler for Payment QR Code (Auto-detects & losslessly crops QR from full screenshots)
  function handleSelectUpiQr(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!validTypes.includes(file.type.toLowerCase())) {
      toast({
        title: "Invalid File Format",
        description: "Only image files (PNG, JPG, JPEG, WEBP) are allowed.",
        variant: "error",
      });
      e.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "File too large", description: "Image size must be under 5MB", variant: "error" });
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const src = event.target?.result as string;
      if (!src) return;

      const extracted = await extractQrFromImage(src);
      if (extracted.detected && extracted.croppedDataUrl) {
        await persistUpiQr(extracted.croppedDataUrl, extracted.upiId);
        toast({
          title: "Payment QR Auto-Cropped & Saved! 📲",
          description: extracted.upiId && !upiId.trim()
            ? `Extracted clean QR code and auto-filled UPI ID (${extracted.upiId}).`
            : "Extracted only the clean QR code without affecting pixel sharpness.",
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
  }

  async function handleRemoveUpiQr() {
    setUpiQrUrl("");
    if (!business?.id) return;
    try {
      const extraKey = `bftone_tenant_extra_${business.id}`;
      const existingExtra = JSON.parse(localStorage.getItem(extraKey) || "{}");
      localStorage.setItem(extraKey, JSON.stringify({ ...existingExtra, upi_qr_url: "" }));
      const cachedStr = localStorage.getItem("bftone_tenant_cache");
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        localStorage.setItem("bftone_tenant_cache", JSON.stringify({
          ...parsed,
          business: { ...(parsed.business || {}), upi_qr_url: "" },
        }));
      }
    } catch {}
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/business/profile", {
        method: "POST",
        headers,
        body: JSON.stringify({ businessId: business.id, upi_qr_url: "" }),
      });
      if (res.ok) await refreshBusiness();
    } catch {}
    toast({ title: "Payment QR Removed", description: "Cleared from Store & Billing Information.", variant: "success" });
  }

  // Handle Crop Completion - Auto-save immediately to localStorage & Supabase DB so tab swaps NEVER lose it
  async function handleCropComplete(croppedDataUrl: string) {
    const cropType = cropperState.cropType;
    const isLogo = cropType === "logo";
    const isUpiQr = cropType === "upi_qr";
    if (isLogo) {
      setLogoUrl(croppedDataUrl);
    } else if (isUpiQr) {
      setUpiQrUrl(croppedDataUrl);
    } else {
      setSignatureUrl(croppedDataUrl);
    }

    if (!business?.id) return;

    const patch = isLogo
      ? { logo_url: croppedDataUrl }
      : isUpiQr
        ? { upi_qr_url: croppedDataUrl }
        : { signature_url: croppedDataUrl };

    // 1. Instantly write to local tenant storage cache (guaranteed persistence across tab switches)
    try {
      const extraKey = `bftone_tenant_extra_${business.id}`;
      const existingExtraStr = localStorage.getItem(extraKey);
      const existingExtra = existingExtraStr ? JSON.parse(existingExtraStr) : {};
      const updatedExtra = {
        ...existingExtra,
        ...patch,
      };
      localStorage.setItem(extraKey, JSON.stringify(updatedExtra));

      const cachedStr = localStorage.getItem("bftone_tenant_cache");
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        localStorage.setItem("bftone_tenant_cache", JSON.stringify({
          ...parsed,
          business: {
            ...(parsed.business || {}),
            ...patch,
          },
        }));
      }
    } catch (e) {
      console.warn("Local asset storage write warning:", e);
    }

    // 2. Persist directly to backend database via API route
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/business/profile", {
        method: "POST",
        headers,
        body: JSON.stringify({
          businessId: business.id,
          ...patch,
        })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        console.warn("Backend API sync warning:", errJson);
      } else {
        await refreshBusiness();
      }
    } catch (e) {
      console.warn("Direct DB sync warning:", e);
    }

    toast({
      title: isLogo
        ? "Logo Saved & Applied! 🎉"
        : isUpiQr
          ? "Payment QR Saved & Applied! 📲"
          : "Signature Saved & Applied! ✍️",
      description: isLogo
        ? "Your new logo is saved across all tabs and documents."
        : isUpiQr
          ? "Your Payment QR code is now ready to add in the Invoice Generator."
          : "Your new authorised signature is saved across all documents.",
      variant: "success",
    });
  }

  // Dedicated direct saver for shop GPS coordinates (no need to submit whole form)
  async function saveLocationDirectly(
    latNum: number,
    lngNum: number,
    radiusNum = 150,
    enabledBool = true
  ) {
    if (!business?.id) return;
    setSavingLocation(true);
    try {
      // 1. Immediately write to localStorage & broadcast event
      saveShopGeofence({
        lat: latNum,
        lng: lngNum,
        radius: radiusNum,
        enabled: enabledBool,
        name: name.trim() || business.name,
        address: address.trim(),
        businessId: business.id,
      });

      // 2. Persist to API
      try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        const token = session?.access_token;
        await fetch("/api/business/profile", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            businessId: business.id,
            timesheet_enabled: timesheetEnabled,
            geofence_lat: latNum,
            geofence_lng: lngNum,
            geofence_radius_meters: radiusNum,
            geofence_enabled: enabledBool,
          })
        });
      } catch (apiErr) {
        console.warn("Backend API sync warning:", apiErr);
      }

      // 3. Best effort direct client update
      try {
        await supabaseClient
          .from("businesses")
          .update({
            geofence_lat: latNum,
            geofence_lng: lngNum,
            geofence_radius_meters: radiusNum,
            geofence_enabled: enabledBool,
            updated_at: new Date().toISOString(),
          })
          .eq("id", business.id);
      } catch (_) { }

      await refreshBusiness();

      toast({
        title: "Store Location Saved! 📍",
        description: `Coordinates (${latNum.toFixed(6)}, ${lngNum.toFixed(6)}) updated in database. Timesheet geofence is now active!`,
        variant: "success",
      });
    } catch (e) {
      console.warn("Error saving shop location directly:", e);
    } finally {
      setSavingLocation(false);
    }
  }

  async function handleToggleLoyalty(enabled: boolean) {
    const nextCfg = { ...loyaltyConfig, enabled };
    setLoyaltyConfig(nextCfg);
    if (!business?.id) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/business/profile", {
        method: "POST",
        headers,
        body: JSON.stringify({
          businessId: business.id,
          loyalty_config: nextCfg,
        }),
      });
      if (res.ok) {
        await refreshBusiness();
        queryClient.invalidateQueries({ queryKey: ["customer-directory"] });
        queryClient.invalidateQueries({ queryKey: ["pos-customer-lookup"] });
        toast({
          title: enabled ? "Loyalty Points Enabled" : "Loyalty Points Paused",
          description: enabled
            ? `Customers earn 1 pt per ${sym}${nextCfg.rupees_per_point} spent.`
            : "Customers will not earn or redeem points until re-enabled.",
          variant: "success",
        });
      }
    } catch (e) {
      console.warn("Toggle loyalty error:", e);
    }
  }

  async function handleToggleTimesheet(enabled: boolean) {
    setTimesheetEnabled(enabled);
    if (!business?.id) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/business/profile", {
        method: "POST",
        headers,
        body: JSON.stringify({
          businessId: business.id,
          timesheet_enabled: enabled,
        }),
      });
      if (res.ok) {
        await refreshBusiness();
        toast({
          title: enabled ? "Timesheet Enabled! ⏰" : "Timesheet Disabled",
          description: enabled
            ? "Timesheet entries are now visible in the sidebar, and GPS attendance tracking is active."
            : "Timesheet entries have been hidden from the sidebar.",
          variant: "success",
        });
      }
    } catch (e) {
      console.warn("Toggle timesheet error:", e);
    }
  }

  // Handle parsing coordinates or Google Maps link from quick paste
  async function handleApplyQuickPaste() {
    const raw = quickPasteInput.trim();
    if (!raw) return;

    // 1. Direct synchronous parse for all coordinate formats and direct URLs
    let parsed = parseCoordinatesInput(raw);

    // 2. If direct parse failed, check if it's a URL (e.g. maps.app.goo.gl or goo.gl/maps or Google redirect URL)
    if (!parsed && (raw.startsWith("http://") || raw.startsWith("https://") || raw.includes("goo.gl") || raw.includes("maps"))) {
      setSavingLocation(true);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch("/api/business/resolve-maps-url", {
          method: "POST",
          headers,
          body: JSON.stringify({ url: raw }),
        });
        const data = await res.json();
        if (data?.success && data.lat && data.lng) {
          parsed = { lat: Number(data.lat), lng: Number(data.lng) };
        }
      } catch (err) {
        console.warn("Failed to resolve maps URL via backend:", err);
      } finally {
        setSavingLocation(false);
      }
    }

    if (!parsed) {
      toast({
        title: "Could not parse coordinates",
        description: "Please paste standard 'lat, lng' (e.g. 12.8439, 80.2268) or a valid Google Maps link.",
        variant: "error",
      });
      return;
    }

    const latStr = parsed.lat.toFixed(7);
    const lngStr = parsed.lng.toFixed(7);
    setGeofenceLat(latStr);
    setGeofenceLng(lngStr);
    setQuickPasteInput("");

    // Auto save
    await saveLocationDirectly(parsed.lat, parsed.lng, Number(geofenceRadius) || 150, geofenceEnabled);
  }

  // GPS Store Location auto-detection
  function handleDetectShopLocation() {
    if (typeof window === "undefined" || !navigator.geolocation) {
      toast({
        title: "GPS Not Supported",
        description: "Geolocation is not supported by your current browser or device.",
        variant: "error",
      });
      return;
    }

    setDetectingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(7);
        const lng = pos.coords.longitude.toFixed(7);
        const acc = Math.round(pos.coords.accuracy);

        setGeofenceLat(lat);
        setGeofenceLng(lng);
        setLocationAccuracy(acc);
        setDetectingLocation(false);

        // Instantly save so user does not need to submit the entire profile form
        saveLocationDirectly(Number(lat), Number(lng), Number(geofenceRadius) || 150, geofenceEnabled);
      },
      (err) => {
        setDetectingLocation(false);
        let msg = "Could not retrieve GPS coordinates.";
        if (err.code === err.PERMISSION_DENIED) {
          msg = "GPS permission was denied by browser. Please allow location access or type coordinates manually.";
        } else if (err.code === err.TIMEOUT) {
          msg = "Location request timed out. Please try again or type coordinates manually.";
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = "Location information is unavailable on this device.";
        }
        toast({
          title: "Location Detection Failed",
          description: msg,
          variant: "error",
        });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  // Device Distance Check: Test whether current device is inside store geofence
  function handleTestDeviceDistance() {
    if (typeof window === "undefined" || !navigator.geolocation) {
      toast({
        title: "GPS Not Supported",
        description: "Geolocation is not supported by your current browser.",
        variant: "error",
      });
      return;
    }

    const sLat = Number(geofenceLat);
    const sLng = Number(geofenceLng);
    if (!geofenceLat || !geofenceLng || isNaN(sLat) || isNaN(sLng)) {
      toast({
        title: "No Store Coordinates Set",
        description: "Please enter or paste store coordinates first before testing device distance.",
        variant: "error",
      });
      return;
    }

    setTestingDevice(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const uLat = pos.coords.latitude;
        const uLng = pos.coords.longitude;
        const uAcc = Math.round(pos.coords.accuracy);
        const radiusNum = Number(geofenceRadius) || 150;

        const dist = Math.round(metersBetween(uLat, uLng, sLat, sLng));
        const isInside = dist <= radiusNum;

        setTestingDevice(false);
        setDeviceTestResult(
          `Your device is ~${dist}m away (±${uAcc}m accuracy). ${isInside ? "✅ Inside allowed radius!" : `⚠️ Outside ${radiusNum}m radius.`}`
        );

        toast({
          title: isInside ? "Device Inside Store! ✅" : `Device Outside (~${dist}m) 📍`,
          description: `Your phone/laptop is ~${dist} meters from the shop pin (Allowed: ${radiusNum}m, GPS precision: ±${uAcc}m).`,
          variant: isInside ? "success" : "warning",
        });
      },
      (err) => {
        setTestingDevice(false);
        toast({
          title: "Could not get device location",
          description: err.message || "Please allow location permission in your browser.",
          variant: "error",
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  // Save changes
  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!business?.id) return;

    const trimmedStoreEmail = isSuperAdmin
      ? storeEmail.trim().toLowerCase()
      : String((business as any)?.store_email || (business as any)?.enabled_modules?.store_email || storeEmail || "").trim().toLowerCase();
    if (isSuperAdmin && trimmedStoreEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedStoreEmail)) {
      toast({
        title: "Invalid Store Mail ID",
        description: "Please enter a valid email address (e.g. billing@yourstore.com).",
        variant: "error",
      });
      return;
    }

    setSaving(true);
    try {
      const numLat = geofenceLat !== "" && !isNaN(Number(geofenceLat)) ? Number(geofenceLat) : null;
      const numLng = geofenceLng !== "" && !isNaN(Number(geofenceLng)) ? Number(geofenceLng) : null;
      const numRadius = Number(geofenceRadius) || 150;

      const updatedProfile = {
        name: isSuperAdmin ? formatCafeName(name.trim() || business.name) : business.name,
        logo_url: logoUrl.trim(),
        signature_url: signatureUrl.trim(),
        address: address.trim(),
        phone: phone.trim(),
        store_email: trimmedStoreEmail,
        gstin: gstin.trim(),
        upi_id: upiId.trim(),
        gpay_number: gpayNumber.trim(),
        upi_qr_url: upiQrUrl.trim(),
        timesheet_enabled: Boolean(timesheetEnabled),
        loyalty_config: normalizeLoyaltyConfig(loyaltyConfig),
        whatsapp_config: normalizeWhatsAppConfig(whatsappConfig),
        geofence_lat: numLat,
        geofence_lng: numLng,
        geofence_radius_meters: numRadius,
        geofence_enabled: Boolean(geofenceEnabled),
      };

      // 1. Instantly write to local tenant storage cache (guaranteed persistence across tab switches)
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(`bftone_tenant_extra_${business.id}`, JSON.stringify(updatedProfile));
          const cached = localStorage.getItem("bftone_tenant_cache");
          const parsed = cached ? JSON.parse(cached) : {};
          localStorage.setItem("bftone_tenant_cache", JSON.stringify({
            ...parsed,
            business: {
              ...(parsed.business || {}),
              ...updatedProfile,
            },
          }));
          // Scoped shop location cache for instant retrieval across Timesheet and Geofence gate
          if (numLat !== null && numLng !== null) {
            saveShopGeofence({
              lat: numLat,
              lng: numLng,
              radius: numRadius,
              enabled: Boolean(geofenceEnabled),
              name: updatedProfile.name,
              address: updatedProfile.address,
              businessId: business.id,
            });
          }
        } catch (e) {
          console.warn("Local storage write error:", e);
        }
      }

      // 2. Persist via secure backend API route
      try {
        const headers = await getAuthHeaders();
        const res = await fetch("/api/business/profile", {
          method: "POST",
          headers,
          body: JSON.stringify({
            businessId: business.id,
            ...updatedProfile
          })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.warn("Backend API profile update warning:", errData);
          toast({
            title: "Cloud Save Warning",
            description: errData?.error || "Saved locally, but could not sync profile to the server.",
            variant: "error",
          });
          return;
        } else {
          await refreshBusiness();
          queryClient.invalidateQueries({ queryKey: ["customer-directory"] });
          queryClient.invalidateQueries({ queryKey: ["pos-customer-lookup"] });
        }
      } catch (apiErr) {
        console.warn("Backend API sync warning:", apiErr);
      }

      await refreshBusiness();
      toast({
        title: "Store Profile Updated! 🎉",
        description: timesheetEnabled
          ? "Logo, signature, address, and timesheet location saved successfully"
          : "Logo, signature, and address saved successfully",
        variant: "success",
      });
    } catch (err: any) {
      toast({ title: "Profile updated locally", description: "Saved to browser cache", variant: "info" });
    } finally {
      setSaving(false);
    }
  }

  // Business Profile Completion Tracker (8 client-configurable fields)
  const profileCompletionItems = [
    { key: "logo", label: "Shop Logo", done: isValidCustomLogo(logoUrl), targetId: "store-profile-brand-assets" },
    { key: "signature", label: "Signature / Stamp", done: isValidCustomSig(signatureUrl), targetId: "store-profile-brand-assets" },
    { key: "phone", label: "Phone Number", done: phone.trim().length > 0, targetId: "store-profile-phone" },
    { key: "gstin", label: "GSTIN / Tax ID", done: gstin.trim().length > 0, targetId: "store-profile-gstin" },
    { key: "upi_id", label: "UPI ID", done: upiId.trim().length > 0, targetId: "store-profile-upi" },
    { key: "upi_qr", label: "UPI QR Code", done: upiQrUrl.trim().length > 0, targetId: "store-profile-upi-qr" },
    { key: "address", label: "Store Address", done: address.trim().length > 0, targetId: "store-profile-address" },
    {
      key: "geofence",
      label: "Store Location",
      done:
        geofenceLat.trim() !== "" &&
        geofenceLng.trim() !== "" &&
        !isNaN(Number(geofenceLat)) &&
        !isNaN(Number(geofenceLng)),
      targetId: "store-profile-geofence",
    },
  ];
  const completedProfileCount = profileCompletionItems.filter((item) => item.done).length;
  const profileCompletionPct = Math.round((completedProfileCount / profileCompletionItems.length) * 100);
  const isProfileComplete = profileCompletionPct === 100;

  function focusProfileSection(targetId: string) {
    if (typeof document === "undefined") return;
    const el = document.getElementById(targetId);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      setTimeout(() => el.focus(), 250);
    }
  }

  return (
    <div className="max-w-4xl mx-auto">
      <form onSubmit={saveSettings} className="space-y-4 sm:space-y-5">
        {/* Profile Completion Progress Card */}
        <section
          className={cn(
            "rounded-2xl border p-4 sm:p-5 shadow-2xs transition-colors",
            isProfileComplete
              ? "bg-emerald-50/50 border-emerald-200"
              : "bg-white border-[#E2E8F0]"
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-extrabold text-[#0F172A]">
                  Business Profile Completion
                </h2>
                <span
                  className={cn(
                    "text-[11px] font-extrabold px-2 py-0.5 rounded-full border",
                    isProfileComplete
                      ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                      : "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]"
                  )}
                >
                  {completedProfileCount}/{profileCompletionItems.length} completed
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                {isProfileComplete
                  ? "Your business profile is 100% complete and ready for bills, invoices & attendance."
                  : "Fill in the remaining details below to reach 100% and unlock branded bills & invoices."}
              </p>
            </div>
            <div
              className={cn(
                "text-xl sm:text-2xl font-black tabular-nums shrink-0",
                isProfileComplete ? "text-emerald-600" : "text-[#2563EB]"
              )}
            >
              {profileCompletionPct}%
            </div>
          </div>

          <div
            className="mt-3 h-2.5 w-full rounded-full bg-slate-100 overflow-hidden"
            role="progressbar"
            aria-valuenow={profileCompletionPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Business profile completion percentage"
          >
            <div
              className={cn(
                "h-full rounded-full transition-all duration-300 ease-out",
                isProfileComplete ? "bg-emerald-500" : "bg-[#2563EB]"
              )}
              style={{ width: `${profileCompletionPct}%` }}
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {profileCompletionItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => focusProfileSection(item.targetId)}
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer",
                  item.done
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                    : "bg-slate-50 hover:bg-[#EFF6FF] text-slate-600 hover:text-[#1D4ED8] border-slate-200 hover:border-[#BFDBFE]"
                )}
              >
                {item.done ? (
                  <Check className="w-3 h-3 text-emerald-600 shrink-0" aria-hidden="true" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Card 1: Brand Assets (Logo & Signature) */}
        <section id="store-profile-brand-assets" className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-[#0F172A] truncate">Brand Assets</h2>
              <p className="text-xs text-[#64748B] truncate">
                Logo &amp; authorised signature for bills and PDFs
              </p>
            </div>
          </div>

          <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Shop Logo */}
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-start gap-3.5">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center overflow-hidden shadow-2xs shrink-0">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl.startsWith("/dummy-logo.svg") ? "/dummy-logo.svg?v=6" : logoUrl}
                    alt="Store Logo"
                    className="w-full h-full object-contain p-1.5"
                  />
                ) : (
                  <div className="text-center p-1">
                    <ImageIcon className="w-6 h-6 text-slate-300 mx-auto mb-0.5" aria-hidden="true" />
                    <span className="text-[10px] text-slate-400 font-semibold block">No Logo</span>
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-sm font-extrabold text-[#0F172A]">Shop Logo</h3>
                  <span className="bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap">
                    1:1 Square
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  PNG, JPG or WEBP · Max 5MB
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <label className="h-8 px-3 rounded-lg bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer transition">
                    <Crop className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                    <span>Upload &amp; Crop</span>
                    <input
                      type="file"
                      accept="image/png, image/jpeg, image/jpg, image/webp"
                      onChange={handleSelectLogo}
                      className="hidden"
                    />
                  </label>

                  {logoUrl && (
                    <button
                      type="button"
                      onClick={async () => {
                        setLogoUrl("");
                        if (business?.id) {
                          try {
                            const extraKey = `bftone_tenant_extra_${business.id}`;
                            const existingExtraStr = localStorage.getItem(extraKey);
                            const existingExtra = existingExtraStr ? JSON.parse(existingExtraStr) : {};
                            localStorage.setItem(extraKey, JSON.stringify({ ...existingExtra, logo_url: "" }));

                            const cachedStr = localStorage.getItem("bftone_tenant_cache");
                            if (cachedStr) {
                              const parsed = JSON.parse(cachedStr);
                              localStorage.setItem("bftone_tenant_cache", JSON.stringify({
                                ...parsed,
                                business: {
                                  ...(parsed.business || {}),
                                  logo_url: "",
                                },
                              }));
                            }

                            const headers = await getAuthHeaders();
                            await fetch("/api/business/profile", {
                              method: "POST",
                              headers,
                              body: JSON.stringify({
                                businessId: business.id,
                                logo_url: "",
                              }),
                            });

                            await refreshBusiness();
                            toast({ title: "Logo Removed", description: "Store logo has been cleared.", variant: "info" });
                          } catch {}
                        }
                      }}
                      className="h-8 px-2.5 rounded-lg text-xs font-semibold text-[#64748B] hover:text-[#0F172A] hover:bg-slate-200/60 transition cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Authorised Signature */}
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-start gap-3.5">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center overflow-hidden shadow-2xs shrink-0">
                {signatureUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={signatureUrl}
                    alt="Authorised Signature"
                    className="w-full h-full object-contain p-1.5"
                  />
                ) : (
                  <div className="text-center p-1">
                    <FileSignature className="w-6 h-6 text-slate-300 mx-auto mb-0.5" aria-hidden="true" />
                    <span className="text-[10px] text-slate-400 font-semibold block">No Sign</span>
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-sm font-extrabold text-[#0F172A]">Signature / Stamp</h3>
                  <span className="bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap">
                    1:1 Crop
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Appears on tax invoices &amp; ledger PDFs
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <label className="h-8 px-3 rounded-lg bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer transition">
                    <Crop className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                    <span>Upload &amp; Crop</span>
                    <input
                      type="file"
                      accept="image/png, image/jpeg, image/jpg, image/webp"
                      onChange={handleSelectSignature}
                      className="hidden"
                    />
                  </label>

                  {signatureUrl && (
                    <button
                      type="button"
                      onClick={async () => {
                        setSignatureUrl("");
                        if (business?.id) {
                          try {
                            const extraKey = `bftone_tenant_extra_${business.id}`;
                            const existingExtraStr = localStorage.getItem(extraKey);
                            const existingExtra = existingExtraStr ? JSON.parse(existingExtraStr) : {};
                            localStorage.setItem(extraKey, JSON.stringify({ ...existingExtra, signature_url: "" }));

                            const cachedStr = localStorage.getItem("bftone_tenant_cache");
                            if (cachedStr) {
                              const parsed = JSON.parse(cachedStr);
                              localStorage.setItem("bftone_tenant_cache", JSON.stringify({
                                ...parsed,
                                business: {
                                  ...(parsed.business || {}),
                                  signature_url: "",
                                },
                              }));
                            }

                            const headers = await getAuthHeaders();
                            await fetch("/api/business/profile", {
                              method: "POST",
                              headers,
                              body: JSON.stringify({
                                businessId: business.id,
                                signature_url: "",
                              }),
                            });

                            await refreshBusiness();
                            toast({ title: "Signature Removed", description: "Authorised signature has been cleared.", variant: "info" });
                          } catch {}
                        }
                      }}
                      className="h-8 px-2.5 rounded-lg text-xs font-semibold text-[#64748B] hover:text-[#0F172A] hover:bg-slate-200/60 transition cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Store & Billing Details */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-[#0F172A] truncate">
                Store &amp; Billing Information
              </h2>
              <p className="text-xs text-[#64748B] truncate">
                Shown on customer bills, slips &amp; WhatsApp reminders
              </p>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {storeReferenceId && (
              <div className="p-3 rounded-xl bg-[#EFF6FF]/65 border border-[#BFDBFE] flex items-center justify-between gap-2.5 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="bg-[#2563EB] text-white font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg shadow-2xs shrink-0">
                    {storeReferenceId}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#0F172A]">Store Reference ID</div>
                    <div className="text-[11px] text-[#64748B]">
                      Staff IDs start with{" "}
                      <span className="font-mono font-bold text-[#1D4ED8]">{employeePrefix}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(storeReferenceId);
                    toast({ title: "Store ID Copied", description: `${storeReferenceId} copied to clipboard.`, variant: "success" });
                  }}
                  className="h-8 px-2.5 rounded-lg bg-white hover:bg-blue-50 text-[#1D4ED8] border border-[#BFDBFE] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer"
                >
                  <Copy size={13} aria-hidden="true" />
                  <span>Copy ID</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="store-profile-name"
                  className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                >
                  <Store className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>Store / Business Name</span>
                </label>
                <Input
                  id="store-profile-name"
                  required
                  disabled={!isSuperAdmin}
                  placeholder="e.g. Royal Baker"
                  value={formatCafeName(name)}
                  onChange={(e) => setName(e.target.value)}
                  className={cn(
                    "font-bold placeholder:text-[13px]",
                    !isSuperAdmin && "bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none"
                  )}
                />
                {!isSuperAdmin && (
                  <p className="text-[11px] text-[#64748B]">
                    Locked to your licensed CounterCub ID. Contact Super Admin to rename.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="store-profile-phone"
                  className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>Store Phone Number</span>
                </label>
                <Input
                  id="store-profile-phone"
                  type="tel"
                  placeholder="e.g. +91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="placeholder:text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="store-profile-email"
                  className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>Store Mail ID</span>
                </label>
                <Input
                  id="store-profile-email"
                  type="email"
                  disabled={!isSuperAdmin}
                  placeholder="Registered Store Admin Mail ID"
                  value={storeEmail}
                  onChange={(e) => setStoreEmail(e.target.value)}
                  className={cn(
                    "font-semibold placeholder:text-[13px]",
                    !isSuperAdmin && "bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none"
                  )}
                />
                {!isSuperAdmin && (
                  <p className="text-[11px] text-[#64748B]">
                    Locked to your registered Store Admin Mail ID. Contact Super Admin to change.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="store-profile-gstin"
                  className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                >
                  <Receipt className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>Store GSTIN / Tax ID</span>
                </label>
                <Input
                  id="store-profile-gstin"
                  placeholder="e.g. 33AAAAA0000A1Z5 (Optional)"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  className="placeholder:text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="store-profile-upi"
                  className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                >
                  <CreditCard className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>Store UPI ID</span>
                </label>
                <Input
                  id="store-profile-upi"
                  placeholder="e.g. yourstore@okaxis"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  className="font-mono placeholder:font-sans placeholder:text-[13px]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="store-profile-gpay"
                  className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>GPay / UPI Mobile Number</span>
                </label>
                <Input
                  id="store-profile-gpay"
                  type="tel"
                  placeholder="e.g. +91 98765 00000"
                  value={gpayNumber}
                  onChange={(e) => setGpayNumber(e.target.value)}
                  className="font-mono placeholder:font-sans placeholder:text-[13px]"
                />
              </div>
            </div>
            <p className="text-[11px] text-[#64748B] -mt-1.5">
              Auto-included on Dispatch Slips, Payment Reminders, WhatsApp bills, PDFs &amp; printed receipts.
            </p>

            {/* Payment UPI QR Code Upload */}
            <div id="store-profile-upi-qr" className="p-3.5 rounded-xl bg-slate-50/80 border border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-16 h-16 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                  {upiQrUrl ? (
                    <img
                      src={upiQrUrl}
                      alt="Store Payment QR Code"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <QrCode className="w-7 h-7 text-slate-300" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                    <span>Payment UPI QR Code</span>
                    <span className="text-[10px] font-semibold text-[#64748B]">(Optional)</span>
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-0.5">
                    Upload your GPay / PhonePe / Paytm merchant QR. Available optionally under UPI Payment Details in the Invoice Generator.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="h-8 px-3 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{upiQrUrl ? "Change QR" : "Upload QR"}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/webp"
                    onChange={handleSelectUpiQr}
                    className="hidden"
                  />
                </label>
                {upiQrUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveUpiQr}
                    className="h-8 px-2.5 rounded-lg bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                    title="Remove Payment QR Code"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="store-profile-address"
                className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
              >
                <MapPin className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                <span>Official Store Address</span>
              </label>
              <textarea
                id="store-profile-address"
                rows={2}
                placeholder="e.g. 255, Rajiv Gandhi Salai (OMR), Navalur, Chennai - 600130"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-white text-base sm:text-sm text-[#0F172A] placeholder:text-[13px] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition shadow-2xs"
              />
            </div>
          </div>
        </section>

        {/* Card 3: Location & Attendance Geofence */}
        <section id="store-profile-geofence" className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
                <Navigation className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-[#0F172A] truncate">
                  Store Location &amp; Geofence
                </h2>
                <p className="text-xs text-[#64748B] truncate">
                  GPS attendance verification for staff timesheets
                </p>
              </div>
            </div>

            <div className="shrink-0 flex items-center gap-2">
              <span
                className={cn(
                  "text-[10.5px] font-bold px-2 py-0.5 rounded-md border",
                  timesheetEnabled
                    ? "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]"
                    : "bg-slate-100 text-[#64748B] border-[#E2E8F0]"
                )}
              >
                {timesheetEnabled ? "Active" : "Off"}
              </span>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Enable Timesheet Attendance"
                  checked={timesheetEnabled}
                  onChange={(e) => handleToggleTimesheet(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2563EB]" />
              </label>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {!timesheetEnabled ? (
              <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-center space-y-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] mx-auto flex items-center justify-center">
                  <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-extrabold text-[#0F172A]">
                    Timesheet Attendance is turned off
                  </p>
                  <p className="text-[11px] text-[#64748B] max-w-md mx-auto">
                    Turn on Timesheet to enable staff GPS check-ins and configure your store&apos;s geofence pin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleTimesheet(true)}
                  className="h-9 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer inline-flex items-center gap-1.5 transition"
                >
                  <CalendarCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Turn On Timesheet</span>
                </button>
              </div>
            ) : (
              <>
                {/* GPS Actions Box */}
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="text-[#64748B] min-w-0 truncate">
                      Coordinates:{" "}
                      <span className="font-mono font-bold text-[#0F172A]">
                        {geofenceLat && geofenceLng
                          ? `${Number(geofenceLat).toFixed(4)}, ${Number(geofenceLng).toFixed(4)}`
                          : "Not set"}
                      </span>
                    </div>
                    <span className="bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] text-[10.5px] font-extrabold px-2 py-0.5 rounded-md shrink-0">
                      {geofenceRadius}m
                    </span>
                  </div>

                  <div className="grid grid-cols-1 xs:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDetectShopLocation}
                      disabled={detectingLocation || savingLocation}
                      className="h-9 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-2xs transition cursor-pointer disabled:opacity-60"
                    >
                      {detectingLocation ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                          <span>Detecting GPS...</span>
                        </>
                      ) : (
                        <>
                          <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Get Current Location</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const numLat = Number(geofenceLat);
                        const numLng = Number(geofenceLng);
                        if (isNaN(numLat) || isNaN(numLng)) {
                          toast({
                            title: "Invalid coordinates",
                            description: "Please enter valid numeric latitude and longitude",
                            variant: "error",
                          });
                          return;
                        }
                        saveLocationDirectly(numLat, numLng, Number(geofenceRadius) || 150, geofenceEnabled);
                      }}
                      disabled={savingLocation || detectingLocation}
                      className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-2xs transition cursor-pointer disabled:opacity-60"
                    >
                      {savingLocation ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0 text-[#2563EB]" aria-hidden="true" />
                          <span>Saving...</span>
                        </>
                      ) : (
                        <>
                          <Save className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                          <span>Save Location</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Quick Paste from Google Maps */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="store-geofence-paste"
                    className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                    <span>Quick Paste Google Maps Link or Coordinates</span>
                  </label>
                  <div className="flex flex-col xs:flex-row gap-2">
                    <Input
                      id="store-geofence-paste"
                      placeholder="Paste Maps URL or 12.8439, 80.2268"
                      value={quickPasteInput}
                      onChange={(e) => setQuickPasteInput(e.target.value)}
                      className="font-mono placeholder:font-sans placeholder:text-[13px] flex-1"
                    />
                    <button
                      type="button"
                      onClick={handleApplyQuickPaste}
                      disabled={!quickPasteInput.trim() || savingLocation}
                      className="h-10 px-3.5 rounded-xl bg-[#EFF6FF] hover:bg-blue-100/80 border border-[#BFDBFE] text-[#1D4ED8] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 transition cursor-pointer disabled:opacity-50"
                    >
                      {savingLocation ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                          <span>Resolving...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Parse &amp; Save</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {locationAccuracy !== null && (
                  <div className="text-xs bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 flex-wrap">
                    <span>
                      GPS captured with accuracy: <strong>±{locationAccuracy}m</strong>
                    </span>
                    <span className="text-[11px] font-bold">Saved &amp; active</span>
                  </div>
                )}

                {/* Side-by-Side Coordinates */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="store-geofence-lat"
                      className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                      <span>Latitude (GPS)</span>
                    </label>
                    <Input
                      id="store-geofence-lat"
                      type="number"
                      step="any"
                      placeholder="12.8439000"
                      value={geofenceLat}
                      onChange={(e) => setGeofenceLat(e.target.value)}
                      className="font-mono placeholder:text-[13px]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="store-geofence-lng"
                      className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                      <span>Longitude (GPS)</span>
                    </label>
                    <Input
                      id="store-geofence-lng"
                      type="number"
                      step="any"
                      placeholder="80.2268000"
                      value={geofenceLng}
                      onChange={(e) => setGeofenceLng(e.target.value)}
                      className="font-mono placeholder:text-[13px]"
                    />
                  </div>
                </div>

                {/* Visual Geofence Radar Pin Card (replaces CSP-blocked Google Maps iframe) */}
                {geofenceLat && geofenceLng && !isNaN(Number(geofenceLat)) && !isNaN(Number(geofenceLng)) && (
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
                    <div className="h-32 sm:h-36 relative bg-linear-to-br from-[#EFF6FF] via-white to-[#EFF6FF]/60 border-b border-[#E2E8F0] flex items-center justify-center overflow-hidden">
                      <div className="bg-[linear-gradient(to_right,#2563eb12_1px,transparent_1px),linear-gradient(to_bottom,#2563eb12_1px,transparent_1px)] bg-[size:20px_20px] absolute inset-0" />
                      <div className="relative w-28 h-28 rounded-full border border-[#2563EB]/25 bg-[#2563EB]/[0.06] flex items-center justify-center">
                        <div className="w-16 h-16 rounded-full border border-dashed border-[#2563EB]/45 bg-[#2563EB]/10 flex items-center justify-center">
                          <div className="w-9 h-9 rounded-full bg-[#2563EB] text-white shadow-md ring-4 ring-white flex items-center justify-center">
                            <MapPin size={16} aria-hidden="true" />
                          </div>
                        </div>
                      </div>
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-white/95 border border-[#E2E8F0] text-[10.5px] font-mono font-bold text-[#0F172A] inline-flex items-center gap-1.5 shadow-2xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                        <span>
                          {Number(geofenceLat).toFixed(6)}, {Number(geofenceLng).toFixed(6)}
                        </span>
                      </span>
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] text-[10.5px] font-extrabold text-[#1D4ED8]">
                        {geofenceRadius}m zone
                      </span>
                    </div>

                    <div className="p-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <a
                          href={`https://www.google.com/maps?q=${geofenceLat},${geofenceLng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-9 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-2xs transition"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Open in Maps</span>
                        </a>
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${geofenceLat},${geofenceLng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                        >
                          <Navigation className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                          <span>Directions</span>
                        </a>
                      </div>

                      <div className="pt-2.5 border-t border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="flex items-start sm:items-center gap-1.5 text-[#64748B]">
                          <LocateFixed className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                          {deviceTestResult ? (
                            <span className="font-semibold text-[#0F172A]">{deviceTestResult}</span>
                          ) : (
                            <span>Check whether your current device GPS is inside this store pin.</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleTestDeviceDistance}
                          disabled={testingDevice}
                          className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#1D4ED8] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs transition cursor-pointer disabled:opacity-50 self-start sm:self-auto"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${testingDevice ? "animate-spin" : ""}`} aria-hidden="true" />
                          <span>{testingDevice ? "Testing GPS..." : "Test My Device Distance"}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Allowed Radius & Presets */}
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <label
                      htmlFor="store-geofence-radius"
                      className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                      <span>Allowed Attendance Radius</span>
                    </label>
                    <span className="text-xs text-[#64748B]">
                      Staff within <strong className="text-[#0F172A]">{geofenceRadius}m</strong> can mark attendance
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {[50, 100, 150, 250, 500].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setGeofenceRadius(preset)}
                        className={cn(
                          "h-8 px-3 rounded-lg text-xs font-bold border transition cursor-pointer",
                          geofenceRadius === preset
                            ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                            : "bg-white border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50"
                        )}
                      >
                        {preset}m {preset === 150 ? "(Default)" : preset === 50 ? "(Strict)" : ""}
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5 ml-auto">
                      <span className="text-xs text-[#64748B] font-medium">Custom:</span>
                      <Input
                        id="store-geofence-radius"
                        type="number"
                        min={10}
                        max={5000}
                        value={geofenceRadius}
                        onChange={(e) => setGeofenceRadius(Number(e.target.value) || 150)}
                        className="w-20 h-8 text-center font-bold px-2"
                      />
                      <span className="text-xs text-[#64748B]">m</span>
                    </div>
                  </div>
                </div>

                {/* Enforce Geofence Toggle */}
                <div className="pt-3 border-t border-slate-100">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={geofenceEnabled}
                      onChange={(e) => setGeofenceEnabled(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 accent-[#2563EB] cursor-pointer shrink-0"
                    />
                    <div>
                      <span className="text-xs font-bold text-[#0F172A] block">
                        Enforce Shop Geofence for Staff Timesheet Attendance
                      </span>
                      <span className="text-[11px] text-[#64748B] block mt-0.5">
                        When enabled, employees must be physically at the store to mark attendance.
                      </span>
                    </div>
                  </label>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Card 4: Customer Loyalty & Points Program */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
                <Star className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-[#0F172A] truncate">
                  Customer Loyalty &amp; Points Program
                </h2>
                <p className="text-xs text-[#64748B] truncate">
                  Reward repeat customers automatically &amp; allow point discounts at checkout
                </p>
              </div>
            </div>

            <div className="shrink-0 flex items-center gap-2">
              <span
                className={cn(
                  "text-[10.5px] font-bold px-2 py-0.5 rounded-md border",
                  loyaltyConfig.enabled
                    ? "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]"
                    : "bg-slate-100 text-[#64748B] border-[#E2E8F0]"
                )}
              >
                {loyaltyConfig.enabled ? "Active" : "Off"}
              </span>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Enable Customer Loyalty Program"
                  checked={loyaltyConfig.enabled}
                  onChange={(e) => handleToggleLoyalty(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2563EB]" />
              </label>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {!loyaltyConfig.enabled ? (
              <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-center space-y-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] mx-auto flex items-center justify-center">
                  <Star className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-extrabold text-[#0F172A]">
                    Customer Loyalty Points are paused
                  </p>
                  <p className="text-[11px] text-[#64748B] max-w-md mx-auto">
                    Turn on Loyalty Points to reward customers with points on every bill and let them redeem discounts at POS checkout.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleLoyalty(true)}
                  className="h-9 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer inline-flex items-center gap-1.5 transition"
                >
                  <Star className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Turn On Loyalty Points</span>
                </button>
              </div>
            ) : (
              <>
                {/* Auto-Earn Toggle */}
                <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] cursor-pointer">
                  <div className="min-w-0">
                    <span className="text-xs font-extrabold text-[#0F172A] block">
                      Auto-Earn Points on POS Bills
                    </span>
                    <span className="text-[11px] text-[#64748B] block mt-0.5">
                      Automatically credit points when a bill includes a valid 10-digit WhatsApp / mobile number.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={loyaltyConfig.auto_earn}
                    onChange={(e) =>
                      setLoyaltyConfig({ ...loyaltyConfig, auto_earn: e.target.checked })
                    }
                    className="mt-0.5 w-4 h-4 accent-[#2563EB] cursor-pointer shrink-0"
                  />
                </label>

                {/* Editable Rules Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loyalty-rupees-per-point"
                      className="text-xs font-bold text-[#0F172A] block"
                    >
                      Spend ({sym}) per 1 Point
                    </label>
                    <Input
                      id="loyalty-rupees-per-point"
                      type="number"
                      min={1}
                      max={10000}
                      value={loyaltyConfig.rupees_per_point}
                      onChange={(e) =>
                        setLoyaltyConfig({
                          ...loyaltyConfig,
                          rupees_per_point: Math.max(1, Number(e.target.value) || 10),
                        })
                      }
                      className="font-black"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      {[10, 20, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setLoyaltyConfig({ ...loyaltyConfig, rupees_per_point: preset })
                          }
                          className={cn(
                            "px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition cursor-pointer",
                            loyaltyConfig.rupees_per_point === preset
                              ? "bg-[#2563EB] text-white border-[#2563EB]"
                              : "bg-white text-[#64748B] border-[#E2E8F0] hover:bg-slate-50"
                          )}
                        >
                          {sym}
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="loyalty-rupee-value"
                      className="text-xs font-bold text-[#0F172A] block"
                    >
                      1 Point Value ({sym})
                    </label>
                    <Input
                      id="loyalty-rupee-value"
                      type="number"
                      min={0.1}
                      max={1000}
                      step="any"
                      value={loyaltyConfig.rupee_value_per_point}
                      onChange={(e) =>
                        setLoyaltyConfig({
                          ...loyaltyConfig,
                          rupee_value_per_point: Math.max(0.1, Number(e.target.value) || 1),
                        })
                      }
                      className="font-black"
                    />
                    <p className="text-[11px] text-[#64748B]">
                      Discount value per point redeemed at checkout.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="loyalty-min-redeem"
                      className="text-xs font-bold text-[#0F172A] block"
                    >
                      Min Points to Redeem
                    </label>
                    <Input
                      id="loyalty-min-redeem"
                      type="number"
                      min={0}
                      step={1}
                      value={loyaltyConfig.min_redeem_points}
                      onChange={(e) =>
                        setLoyaltyConfig({
                          ...loyaltyConfig,
                          min_redeem_points: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                        })
                      }
                      className="font-black"
                    />
                    <p className="text-[11px] text-[#64748B]">
                      Minimum balance required before redeeming.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="loyalty-max-staff-discount"
                      className="text-xs font-bold text-[#0F172A] block"
                    >
                      Staff Max Discount (%)
                    </label>
                    <Input
                      id="loyalty-max-staff-discount"
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={loyaltyConfig.max_staff_discount_pct ?? 10}
                      onChange={(e) =>
                        setLoyaltyConfig({
                          ...loyaltyConfig,
                          max_staff_discount_pct: Math.min(
                            100,
                            Math.max(0, Math.floor(Number(e.target.value) || 0))
                          ),
                        })
                      }
                      className="font-black"
                    />
                    <p className="text-[11px] text-[#64748B]">
                      Max manual % discount non-admin cashiers can apply.
                    </p>
                  </div>
                </div>

                {/* Live "How Points Work" Client Explainer Box */}
                {(() => {
                  const sampleBill = 250;
                  const samplePts = computeEarnedPoints(sampleBill, {
                    ...loyaltyConfig,
                    auto_earn: true,
                  });
                  const sampleValue =
                    Math.round(samplePts * loyaltyConfig.rupee_value_per_point * 100) / 100;
                  const rewardPct =
                    Math.round((sampleValue / sampleBill) * 1000) / 10;
                  const minValue =
                    Math.round(
                      loyaltyConfig.min_redeem_points * loyaltyConfig.rupee_value_per_point * 100
                    ) / 100;

                  return (
                    <div className="p-3.5 sm:p-4 rounded-xl bg-[#EFF6FF]/60 border border-[#BFDBFE] space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                          <span className="text-xs font-extrabold text-[#0F172A]">
                            How Points Work (Live Preview)
                          </span>
                        </div>
                        <Link
                          href={isB2bRoute ? "/b2b/customers" : "/customers"}
                          className="text-[11px] font-extrabold text-[#2563EB] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Manage Customers &amp; Balances</span>
                          <ArrowRight className="w-3 h-3" aria-hidden="true" />
                        </Link>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-[#BFDBFE]/80 text-xs text-[#0F172A] space-y-1">
                        <p className="font-semibold">
                          Sample Bill ({sym}
                          {sampleBill} paid):{" "}
                          {loyaltyConfig.auto_earn ? (
                            <>
                              Customer earns{" "}
                              <strong className="text-[#2563EB]">{samplePts} pts</strong> (worth{" "}
                              <strong>
                                {sym}
                                {sampleValue}
                              </strong>{" "}
                              discount,{" "}
                              <span className="text-[#1D4ED8] font-bold">
                                {rewardPct}% reward back
                              </span>
                              ).
                            </>
                          ) : (
                            <span className="text-amber-700 font-bold">
                              Auto-earn is OFF (points can still be given manually in Customers).
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Redemption unlocks at{" "}
                          <strong className="text-[#0F172A]">
                            {loyaltyConfig.min_redeem_points} pts
                          </strong>{" "}
                          ({sym}
                          {minValue} minimum discount).
                        </p>
                      </div>

                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-[#475569]">
                        <li className="flex items-start gap-1.5">
                          <Info className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            <strong>Whole-Point Formula:</strong> Calculated on net paid total (after GST &amp; discounts):{" "}
                            <code className="text-[10.5px] bg-white px-1 py-0.2 rounded border border-slate-200">
                              floor(Net Bill ÷ {loyaltyConfig.rupees_per_point})
                            </code>
                            .
                          </span>
                        </li>
                        <li className="flex items-start gap-1.5">
                          <Info className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            <strong>Safe Redemption Cap:</strong> Discounts can never exceed the customer&apos;s balance or make a bill negative.
                          </span>
                        </li>
                        <li className="flex items-start gap-1.5">
                          <Info className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            <strong>10-Digit Mobile Identity:</strong> Points follow the customer&apos;s verified 10-digit WhatsApp number across visits.
                          </span>
                        </li>
                        <li className="flex items-start gap-1.5">
                          <Info className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            <strong>Duplicate-Safe Ledger:</strong> Each bill&apos;s earn/redeem entry is locked by order ID so offline retries never double-credit.
                          </span>
                        </li>
                      </ul>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        </section>

        {/* Section: WhatsApp Slips & Sharing (100% Free) */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-[#F1F5F9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-gradient-to-r from-emerald-50/70 to-white">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0">
                <MessageCircle className="w-4.5 h-4.5 text-emerald-700" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#0F172A]">
                  WhatsApp Slips &amp; Sharing
                </h3>
                <p className="text-xs text-[#64748B]">
                  100% free 1-tap WhatsApp deep links for B2B delivery &amp; return slips (₹0 per message).
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 self-start sm:self-center">
              FREE · NO API
            </span>
          </div>

          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                  Default Country Code
                </label>
                <div className="flex items-center gap-2">
                  <span className="h-10 px-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-sm font-bold flex items-center">
                    +
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={whatsappConfig.default_country_code}
                    onChange={(e) =>
                      setWhatsappConfig((prev) => ({
                        ...prev,
                        default_country_code: e.target.value.replace(/[^0-9]/g, "").slice(0, 4),
                      }))
                    }
                    placeholder="91"
                    className="flex-1 h-10 px-3 rounded-xl border border-[#CBD5E1] text-sm font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>
                <p className="text-[10.5px] text-[#64748B]">
                  Auto-prefixed to 10-digit client numbers (e.g., 91, 971, 44).
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                  Store Contact Number (Optional)
                </label>
                <input
                  type="tel"
                  value={whatsappConfig.whatsapp_phone}
                  onChange={(e) =>
                    setWhatsappConfig((prev) => ({
                      ...prev,
                      whatsapp_phone: e.target.value.slice(0, 40),
                    }))
                  }
                  placeholder={phone || "Falls back to store phone"}
                  className="w-full h-10 px-3 rounded-xl border border-[#CBD5E1] text-sm font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                />
                <p className="text-[10.5px] text-[#64748B]">
                  Shown inside slip messages for client callbacks.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                  Launch Mode
                </label>
                <select
                  value={whatsappConfig.launch_mode}
                  onChange={(e) =>
                    setWhatsappConfig((prev) => ({
                      ...prev,
                      launch_mode: e.target.value === "preview" ? "preview" : "instant",
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                >
                  <option value="instant">Instant 1-Tap Open</option>
                  <option value="preview">Preview &amp; Edit Before Opening</option>
                </select>
                <p className="text-[10.5px] text-[#64748B]">
                  Always prompts if a client phone is missing.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { key: "include_upi" as const, label: "Include UPI ID", desc: "Show payment UPI in slip" },
                { key: "include_contact_phone" as const, label: "Include Contact Phone", desc: "Show store callback number" },
                { key: "include_item_rates" as const, label: "Include Item Rates", desc: "Show @ ₹rate per item" },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-3 p-3 rounded-xl border border-[#E2E8F0] hover:bg-slate-50/70 cursor-pointer transition"
                >
                  <input
                    type="checkbox"
                    checked={whatsappConfig[item.key]}
                    onChange={(e) =>
                      setWhatsappConfig((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div>
                    <p className="text-xs font-bold text-[#0F172A]">{item.label}</p>
                    <p className="text-[11px] text-[#64748B]">{item.desc}</p>
                  </div>
                </label>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                  Custom Footer Note (Optional)
                </label>
                <span className="text-[10.5px] text-[#64748B] font-mono">
                  {whatsappConfig.custom_footer.length}/240
                </span>
              </div>
              <input
                type="text"
                maxLength={240}
                value={whatsappConfig.custom_footer}
                onChange={(e) =>
                  setWhatsappConfig((prev) => ({
                    ...prev,
                    custom_footer: e.target.value.slice(0, 240),
                  }))
                }
                placeholder="Thank you for your business and continued support!"
                className="w-full h-10 px-3 rounded-xl border border-[#CBD5E1] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>

            <div className="rounded-xl bg-[#ECFDF5]/60 border border-emerald-200/80 p-3.5">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-emerald-800 mb-2">
                Live B2B Slip Preview
              </p>
              <pre className="whitespace-pre-wrap break-words font-sans text-[11.5px] leading-relaxed text-[#0F172A] bg-white rounded-xl border border-emerald-200/70 p-3 shadow-2xs max-h-56 overflow-y-auto">
                {generateWhatsAppSlipMessage({
                  slip: {
                    invoiceNumber: "SLIP-1042",
                    date: new Date().toISOString().split("T")[0],
                    customerName: "Sample Partner Cafe",
                    customerPhone: "9876543210",
                    totalAmount: 1200,
                    paidAmount: 0,
                    balanceDue: 1200,
                    status: "unpaid",
                    items: [
                      { name: "Sourdough Loaf", qty: 4, rate: 200, amount: 800 },
                      { name: "Butter Croissant", qty: 8, rate: 50, amount: 400 },
                    ],
                  },
                  business: {
                    id: business?.id,
                    name: name || business?.name || "Your Business",
                    phone: phone || "",
                    upi_id: upiId || "",
                    gpay_number: gpayNumber || "",
                    enabled_modules: {
                      whatsapp_config: normalizeWhatsAppConfig(whatsappConfig),
                    },
                  },
                }).message}
              </pre>
            </div>
          </div>
        </section>

        {/* Sticky Bottom Primary Save Bar */}
        <div className="sticky bottom-3 sm:bottom-4 z-30 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-lg shadow-slate-900/10">
            <p className="text-xs text-[#64748B] font-medium hidden sm:block">
              Save your store, billing, loyalty, and geofence settings.
            </p>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto h-11 px-6 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-xs transition cursor-pointer shrink-0"
            >
              {saving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>Save All Changes</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Interactive Image Cropper Modal */}
      <ImageCropperModal
        isOpen={cropperState.isOpen}
        imageSrc={cropperState.imageSrc}
        cropType={cropperState.cropType}
        aspectRatio={cropperState.aspectRatio}
        title={cropperState.title}
        minSize={cropperState.minSize}
        onClose={() => setCropperState(prev => ({ ...prev, isOpen: false }))}
        onCropComplete={handleCropComplete}
      />
    </div>
  );
}
