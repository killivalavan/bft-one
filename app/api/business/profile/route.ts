import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { normalizeLoyaltyConfig } from "@/lib/services/customerLoyaltyEngine";
import { normalizeWhatsAppConfig } from "@/lib/whatsapp/whatsappConfig";

export const dynamic = "force-dynamic";

const MAX_ASSET_DATA_URI_CHARS = 700_000; // ~512 KB binary

function sanitizeAssetUrl(raw: unknown, fallbackPath: string): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === null || raw === "") return { ok: true, value: fallbackPath };
  if (typeof raw !== "string") return { ok: false, error: "Invalid asset URL." };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: fallbackPath };
  if (trimmed === "/dummy-logo.svg" || trimmed === "/default-signature.svg") {
    return { ok: true, value: trimmed };
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    if (trimmed.length > MAX_ASSET_DATA_URI_CHARS) {
      return { ok: false, error: "Asset image exceeds maximum 512 KB size limit." };
    }
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" && trimmed.length <= 2048) {
      return { ok: true, value: trimmed };
    }
  } catch {}
  return { ok: false, error: "Asset URL must be an HTTPS URL or PNG/JPG/WEBP image." };
}

export async function POST(request: Request) {
  try {
    const auth = await authenticateRequest(request, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = await request.json();
    const {
      businessId,
      name,
      logo_url,
      signature_url,
      address,
      phone,
      store_email,
      gstin,
      upi_id,
      gpay_number,
      upi_qr_url,
      timesheet_enabled,
      loyalty_config,
      whatsapp_config,
      geofence_lat,
      geofence_lng,
      geofence_radius_meters,
      geofence_enabled,
    } = body;

    if (businessId && businessId !== "default" && businessId !== caller.businessId) {
      return NextResponse.json({ error: "Unauthorized for this business" }, { status: 403 });
    }

    const targetBizId = caller.businessId;
    if (!targetBizId) {
      return NextResponse.json({ error: "businessId required" }, { status: 400 });
    }

    // Prepare update payloads - ONLY use columns that exist in public.businesses table
    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (logo_url !== undefined) {
      const logoCheck = sanitizeAssetUrl(logo_url, "");
      if (!logoCheck.ok) {
        return NextResponse.json({ error: logoCheck.error }, { status: 400 });
      }
      updatePayload.logo_url = logoCheck.value;
    }
    if (signature_url !== undefined) {
      const sigCheck = sanitizeAssetUrl(signature_url, "");
      if (!sigCheck.ok) {
        return NextResponse.json({ error: sigCheck.error }, { status: 400 });
      }
      updatePayload.signature_url = sigCheck.value;
    }
    if (address !== undefined) {
      updatePayload.address = typeof address === "string" ? address.trim().slice(0, 500) : "";
    }
    if (phone !== undefined) {
      updatePayload.phone = typeof phone === "string" ? phone.trim().slice(0, 40) : "";
    }
    if (gstin !== undefined) {
      updatePayload.gstin = typeof gstin === "string" ? gstin.trim().slice(0, 32) : "";
    }

    if (
      store_email !== undefined ||
      upi_id !== undefined ||
      gpay_number !== undefined ||
      upi_qr_url !== undefined ||
      timesheet_enabled !== undefined ||
      loyalty_config !== undefined ||
      whatsapp_config !== undefined
    ) {
      const { data: currentBiz } = await supa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", targetBizId)
        .maybeSingle();

      const nextModules: Record<string, unknown> = {
        ...((currentBiz?.enabled_modules as Record<string, unknown> | null) || {}),
      };

      if (store_email !== undefined && caller.isSuperAdmin) {
        const trimmedEmail = typeof store_email === "string" ? store_email.trim().toLowerCase().slice(0, 160) : "";
        if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
          return NextResponse.json({ error: "Please enter a valid Store Mail ID." }, { status: 400 });
        }
        nextModules.store_email = trimmedEmail;
      }
      if (upi_id !== undefined) {
        nextModules.upi_id = typeof upi_id === "string" ? upi_id.trim().slice(0, 100) : "";
      }
      if (gpay_number !== undefined) {
        nextModules.gpay_number = typeof gpay_number === "string" ? gpay_number.trim().slice(0, 40) : "";
      }
      if (upi_qr_url !== undefined) {
        const qrCheck = sanitizeAssetUrl(upi_qr_url, "");
        if (!qrCheck.ok) {
          return NextResponse.json({ error: qrCheck.error }, { status: 400 });
        }
        nextModules.upi_qr_url = qrCheck.value;
      }
      if (timesheet_enabled !== undefined) {
        nextModules.timesheet = Boolean(timesheet_enabled);
      }
      if (loyalty_config !== undefined) {
        nextModules.loyalty_config = normalizeLoyaltyConfig(loyalty_config);
      }
      if (whatsapp_config !== undefined) {
        nextModules.whatsapp_config = normalizeWhatsAppConfig(whatsapp_config);
      }

      updatePayload.enabled_modules = nextModules;
    }

    // SECURITY RULE: Store / Business name CANNOT be changed by regular clients/tenants.
    // Only SeyalPro Super Admin is permitted to change store names to prevent tenant spoofing or subscription hijacking.
    if (caller.isSuperAdmin && name?.trim()) {
      updatePayload.name = name.trim().slice(0, 120);
    }

    if (geofence_lat !== undefined) updatePayload.geofence_lat = geofence_lat !== null ? Number(geofence_lat) : null;
    if (geofence_lng !== undefined) updatePayload.geofence_lng = geofence_lng !== null ? Number(geofence_lng) : null;
    if (geofence_radius_meters !== undefined) {
      const rawRad = Number(geofence_radius_meters);
      updatePayload.geofence_radius_meters = Number.isFinite(rawRad)
        ? Math.min(5000, Math.max(25, Math.round(rawRad)))
        : 150;
    }
    if (geofence_enabled !== undefined) updatePayload.geofence_enabled = !!geofence_enabled;

    // Try updating with validated columns
    const { data: initialBiz, error: updateErr } = await supa
      .from("businesses")
      .update(updatePayload)
      .eq("id", targetBizId)
      .select("*")
      .maybeSingle();

    let updatedBiz = initialBiz;

    if (updateErr) {
      console.warn("Business profile update failed, falling back to minimal payload:", updateErr.message);
      // Fallback: preserve logo, geofence, phone, and enabled_modules (upi_id, gpay_number, whatsapp_config)
      const minimalPayload: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (logo_url !== undefined) minimalPayload.logo_url = logo_url || "";
      if (updatePayload.phone !== undefined) minimalPayload.phone = updatePayload.phone;
      if (updatePayload.enabled_modules !== undefined) minimalPayload.enabled_modules = updatePayload.enabled_modules;
      if (caller.isSuperAdmin && name?.trim()) minimalPayload.name = name.trim();
      if (geofence_lat !== undefined) minimalPayload.geofence_lat = geofence_lat !== null ? Number(geofence_lat) : null;
      if (geofence_lng !== undefined) minimalPayload.geofence_lng = geofence_lng !== null ? Number(geofence_lng) : null;

      const { data: minBiz, error: minErr } = await supa
        .from("businesses")
        .update(minimalPayload)
        .eq("id", targetBizId)
        .select("*")
        .maybeSingle();

      if (minErr) {
        return NextResponse.json({ error: minErr.message }, { status: 500 });
      }
      updatedBiz = minBiz;
    }

    if (updatedBiz) {
      updatedBiz = {
        ...updatedBiz,
        store_email:
          store_email !== undefined && caller.isSuperAdmin
            ? (typeof store_email === "string" ? store_email.trim().toLowerCase() : "")
            : (updatedBiz.enabled_modules?.store_email ?? updatedBiz.store_email ?? ""),
        upi_id: upi_id !== undefined ? upi_id : (updatedBiz.enabled_modules?.upi_id ?? updatedBiz.upi_id ?? ""),
        gpay_number:
          gpay_number !== undefined
            ? (typeof gpay_number === "string" ? gpay_number.trim() : "")
            : (updatedBiz.enabled_modules?.gpay_number ?? updatedBiz.gpay_number ?? ""),
      };
    }

    // Log Audit Event
    try {
      const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
      const clientMeta = extractClientMetadata(request);
      await logAuditEvent({
        businessId: targetBizId,
        actorId: caller.id,
        actorEmail: caller.email,
        action: "BUSINESS_UPDATED",
        targetType: "business",
        targetId: targetBizId,
        details: { name, logo_url: logo_url ? "updated" : "none", signature_url: signature_url ? "updated" : "none" },
        ...clientMeta,
      });
    } catch { }

    return NextResponse.json({ ok: true, business: updatedBiz });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Internal server error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
