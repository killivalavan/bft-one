import { NextResponse } from "next/server";
import {
  authenticateRequest,
  checkRateLimit,
  verifySuperAdminLiveTotp,
} from "@/lib/auth/serverAuth";
import { formatCafeName } from "@/lib/utils/bakerUtils";
import { validateTenantSlug } from "@/lib/utils/slugValidator";
import {
  generateStoreReferenceId,
  isValidEmployeeLoginId,
  normalizeStorePrefix,
  resolveLoginIdentifierToEmail,
} from "@/lib/utils/storeIdGenerator";
import { addCalendarMonths, normalizeLegacyPlanKey } from "@/lib/subscription/plans";
import { dispatchStoreWelcomeEmail } from "@/lib/email/storeWelcomeService";
import {
  isValidB2CPresetKey,
  seedB2CVendorPresetForBusiness,
  type B2COnboardingPresetSelection,
} from "@/lib/services/b2cPresetSeeder";

export const dynamic = "force-dynamic";

function validateSinglePrimaryModule(mods: Record<string, any>): string | null {
  const activeCount =
    (mods.billing === true ? 1 : 0) +
    (mods.baker_mode === true ? 1 : 0) +
    (mods.b2c_mode === true ? 1 : 0);
  if (activeCount > 1) {
    return "Only one business module can be enabled at a time (Cafe / Retail POS, B2B Supply, or B2C Mobile).";
  }
  if (activeCount === 0) {
    return "Please select one business module (Cafe / Retail POS, B2B Supply, or B2C Mobile).";
  }
  return null;
}

/**
 * Strips private tenant business records (invoices, B2B/B2C customer lists,
 * delivery ledgers, smart imports) from enabled_modules before sending over the wire.
 */
function sanitizeEnabledModulesForControlPlane(raw: unknown): {
  sanitizedModules: Record<string, unknown>;
  b2cVendorPreset: string | null;
} {
  const mods =
    raw && typeof raw === "object"
      ? { ...(raw as Record<string, any>) }
      : {};
  const b2cVendorPreset =
    typeof mods?._b2c_data?.vendorPreset === "string"
      ? mods._b2c_data.vendorPreset
      : null;

  delete mods._b2b_data;
  delete mods._b2b_clients;
  delete mods._b2c_data;
  delete mods._b2c_clients;
  delete mods._invoices;
  delete mods._smart_imports;

  return { sanitizedModules: mods, b2cVendorPreset };
}

// GET: List all registered customer businesses (SaaS control-plane metadata only — zero private merchant financials)
export async function GET(request: Request) {
  try {
    const auth = await authenticateRequest(request, { requireSuperAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { supa } = auth;

    // Fetch businesses, deleted store archive, current subscriptions, product counts, and profile seat counts
    // NOTE: Never query tenant daily_sales, daily_expenses, or orders — merchant financials are strictly private.
    const [
      { data: businesses, error },
      { data: deletedLogs },
      { data: currentSubs },
      { data: posProductsRows },
      { data: b2bProductsRows },
      { data: tenantProfiles },
    ] = await Promise.all([
      supa.from("businesses").select("*").order("created_at", { ascending: false }),
      supa
        .from("audit_logs")
        .select("id, target_id, details, actor_email, created_at")
        .eq("action", "BUSINESS_DELETED")
        .order("created_at", { ascending: false })
        .limit(100),
      supa.from("tenant_subscriptions").select("*").eq("is_current", true),
      supa.from("products").select("business_id").or("active.is.null,active.eq.true"),
      supa.from("b2b_products").select("business_id").or("is_active.is.null,is_active.eq.true"),
      supa
        .from("profiles")
        .select("id, email, is_admin, is_super_admin, business_id")
        .or("is_super_admin.is.null,is_super_admin.eq.false"),
    ]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const countsByBiz: Record<string, { totalUsers: number; employeeSeats: number; adminEmail?: string }> = {};
    let platformTotalUsers = 0;

    for (const p of tenantProfiles || []) {
      if (!p?.business_id) continue;
      if (!countsByBiz[p.business_id]) {
        countsByBiz[p.business_id] = { totalUsers: 0, employeeSeats: 0 };
      }
      countsByBiz[p.business_id].totalUsers += 1;
      platformTotalUsers += 1;
      if (p.is_admin) {
        if (!countsByBiz[p.business_id].adminEmail && p.email) {
          countsByBiz[p.business_id].adminEmail = p.email;
        }
      } else {
        countsByBiz[p.business_id].employeeSeats += 1;
      }
    }

    const subByBiz: Record<string, any> = {};
    for (const s of currentSubs || []) {
      if (s?.business_id) subByBiz[s.business_id] = s;
    }
    const posProductsByBiz: Record<string, number> = {};
    for (const p of posProductsRows || []) {
      if (p?.business_id) posProductsByBiz[p.business_id] = (posProductsByBiz[p.business_id] || 0) + 1;
    }
    const b2bProductsByBiz: Record<string, number> = {};
    for (const bp of b2bProductsRows || []) {
      if (bp?.business_id) b2bProductsByBiz[bp.business_id] = (b2bProductsByBiz[bp.business_id] || 0) + 1;
    }

    const enriched = (businesses || []).map((b: any) => {
      let b2bCount = b2bProductsByBiz[b.id] || 0;
      if (b2bCount === 0 && Array.isArray(b?.enabled_modules?._b2b_data?.products)) {
        b2bCount = b.enabled_modules._b2b_data.products.filter(
          (p: any) => p?.is_active !== false
        ).length;
      }
      if (Array.isArray(b?.enabled_modules?._b2c_data?.products) && b2bCount === 0) {
        b2bCount += b.enabled_modules._b2c_data.products.filter(
          (p: any) => p?.is_active !== false
        ).length;
      }

      const { sanitizedModules, b2cVendorPreset } = sanitizeEnabledModulesForControlPlane(
        b.enabled_modules
      );

      return {
        ...b,
        enabled_modules: sanitizedModules,
        b2c_vendor_preset: b2cVendorPreset,
        user_count: countsByBiz[b.id]?.totalUsers || 0,
        admin_email: countsByBiz[b.id]?.adminEmail || "None",
        subscription: subByBiz[b.id] || null,
        active_products_count: (posProductsByBiz[b.id] || 0) + b2bCount,
        employee_seats_count: countsByBiz[b.id]?.employeeSeats || 0,
      };
    });

    const deletedBusinesses = (deletedLogs || []).map((log: any) => ({
      id: log.target_id || log.id,
      name: log.details?.businessName || "Deleted Store",
      slug: log.details?.slug || "",
      store_id: log.details?.storeId || "",
      admin_email: log.details?.adminEmail || "N/A",
      plan_type: log.details?.planType || "pro",
      deleted_by: log.details?.deletedBy || log.actor_email || "Super Admin",
      deleted_at: log.created_at,
    }));

    return NextResponse.json(
      {
        businesses: enriched,
        deletedBusinesses,
        analytics: {
          totalUsers: platformTotalUsers,
          totalBusinesses: (businesses || []).length,
          activeTenants: (businesses || []).filter((b: any) => b.is_active).length,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
        },
      }
    );
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Internal server error" }, { status: 500 });
  }
}

// POST: Onboard a new business tenant and create their initial Admin account
export async function POST(request: Request) {
  try {
    const auth = await authenticateRequest(request, { requireSuperAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { supa } = auth;
    const body = await request.json().catch(() => ({}));
    const {
      name,
      slug,
      storeId: rawStoreId,
      storePrefix: rawStorePrefix,
      adminEmail,
      adminContactEmail,
      adminPassword,
      planId,
      planType = "free",
      maxUsers = 0,
      billingDurationMonths = 1,
      startDate,
      expiryDate,
      subscriptionStatus = "active",
      customOverrides,
      currencySymbol = "₹",
      timezone = "Asia/Kolkata",
      geofenceLat,
      geofenceLng,
      geofenceRadiusMeters = 150,
      geofenceEnabled = false,
      b2cVendorPreset: rawB2cPreset,
      enabledModules = {
        billing: true,
        invoices: true,
        sales: true,
        expenses: true,
        timesheet: true,
        stock: true,
        salary: true,
        contacts: true,
        b2b_bridge: false,
        baker_mode: false,
        b2c_mode: false,
      },
    } = body;

    if (!name?.trim()) return NextResponse.json({ error: "Business name is required" }, { status: 400 });
    if (!slug?.trim()) return NextResponse.json({ error: "Subdomain slug is required" }, { status: 400 });
    if (!adminEmail?.trim()) return NextResponse.json({ error: "Owner/Admin email is required" }, { status: 400 });

    const { randomBytes } = await import("node:crypto");
    const effectiveAdminPassword =
      typeof adminPassword === "string" && adminPassword.trim().length > 0
        ? adminPassword
        : `${randomBytes(18).toString("base64url")}Aa1!`;

    // Authoritative DNS-safe & reserved subdomain validation (SEC-12)
    const slugValidation = validateTenantSlug(slug);
    if (!slugValidation.valid) {
      return NextResponse.json(
        {
          error: slugValidation.error || "Invalid subdomain slug.",
          code: slugValidation.code,
        },
        { status: 400 }
      );
    }

    const normalizedSlug = slugValidation.normalizedSlug;
    const rawAdminIdentifier = adminEmail.trim();
    const isEmailIdentifier = rawAdminIdentifier.includes("@");
    const emailFormatRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    // Resolve & validate Store Reference ID and Prefix (e.g., BFT32523, KBS74713)
    const generatedRef = generateStoreReferenceId(name.trim(), rawStorePrefix?.trim() || undefined);
    const finalStorePrefix = rawStorePrefix?.trim()
      ? normalizeStorePrefix(rawStorePrefix)
      : generatedRef.prefix;
    let finalStoreId = rawStoreId?.trim()
      ? rawStoreId.toUpperCase().replace(/[^A-Z0-9]/g, "")
      : generatedRef.storeId;

    // Check active businesses & retired_slugs for conflicts before insert
    const [{ data: existingBiz }, { data: retiredSlug }, { data: allBizIds }] = await Promise.all([
      supa.from("businesses").select("id").eq("slug", normalizedSlug).maybeSingle(),
      supa.from("retired_slugs").select("slug").eq("slug", normalizedSlug).maybeSingle(),
      supa.from("businesses").select("id, enabled_modules"),
    ]);

    const usedStoreIds = new Set(
      (allBizIds || [])
        .map((b: any) => String(b?.enabled_modules?.store_id || "").toUpperCase())
        .filter(Boolean)
    );
    if (usedStoreIds.has(finalStoreId)) {
      // Regenerate if there is an accidental collision
      let attempts = 0;
      while (usedStoreIds.has(finalStoreId) && attempts < 10) {
        finalStoreId = generateStoreReferenceId(name.trim(), finalStorePrefix).storeId;
        attempts++;
      }
    }

    let contactEmail = "";
    let adminLoginId = "";

    if (isEmailIdentifier) {
      const lowerEmail = rawAdminIdentifier.toLowerCase();
      if (!emailFormatRegex.test(lowerEmail)) {
        return NextResponse.json({ error: "Please enter a valid Store Admin Mail ID." }, { status: 400 });
      }
      contactEmail = lowerEmail;
      adminLoginId = finalStoreId;
    } else if (typeof adminContactEmail === "string" && adminContactEmail.trim()) {
      if (!isValidEmployeeLoginId(rawAdminIdentifier)) {
        return NextResponse.json(
          { error: "Custom Admin ID must be 2-49 alphanumeric characters (letters, numbers, ., _, -)." },
          { status: 400 }
        );
      }
      const lowerContact = adminContactEmail.trim().toLowerCase();
      if (!emailFormatRegex.test(lowerContact)) {
        return NextResponse.json(
          { error: "Please enter a valid Store Admin Mail ID." },
          { status: 400 }
        );
      }
      contactEmail = lowerContact;
      adminLoginId = rawAdminIdentifier.toLowerCase();
    } else {
      return NextResponse.json(
        { error: "Please enter a valid Store Admin Mail ID." },
        { status: 400 }
      );
    }

    const normalizedEmail = isEmailIdentifier
      ? contactEmail
      : resolveLoginIdentifierToEmail(rawAdminIdentifier, normalizedSlug);

    if (existingBiz) {
      return NextResponse.json(
        {
          error: `Subdomain slug '${normalizedSlug}' is already registered by an active store.`,
          code: "SLUG_CONFLICT",
        },
        { status: 409 }
      );
    }

    // Allow Super Admin to re-provision a slug from a previously deleted store
    if (retiredSlug) {
      await supa.from("retired_slugs").delete().eq("slug", normalizedSlug);
    }

    // Enforce Industry Standard Password Policy when a password is explicitly provided
    if (typeof adminPassword === "string" && adminPassword.trim().length > 0) {
      const { validatePasswordPolicy } = await import("@/lib/utils/passwordPolicy");
      const policy = validatePasswordPolicy(adminPassword, "admin");
      if (!policy.valid) {
        return NextResponse.json({ error: policy.errors.join(" ") }, { status: 400 });
      }
    }

    const normalizedModules: Record<string, any> = {
      ...(enabledModules || {}),
      billing: Boolean(enabledModules?.billing),
      baker_mode: Boolean(enabledModules?.baker_mode),
      b2c_mode: Boolean(enabledModules?.b2c_mode),
    };
    normalizedModules.b2b_bridge = normalizedModules.baker_mode
      ? Boolean(enabledModules?.b2b_bridge ?? true)
      : false;

    const moduleError = validateSinglePrimaryModule(normalizedModules);
    if (moduleError) {
      return NextResponse.json({ error: moduleError }, { status: 400 });
    }

    const isB2cEnabled = normalizedModules.b2c_mode;
    const resolvedB2cPreset: B2COnboardingPresetSelection =
      rawB2cPreset === "custom"
        ? "custom"
        : isValidB2CPresetKey(rawB2cPreset)
          ? rawB2cPreset
          : "water_can";

    const normalizedPlanKey = normalizeLegacyPlanKey(planType);
    const { data: selectedPlan } = await supa
      .from("subscription_plans")
      .select("*")
      .eq(planId ? "id" : "plan_key", planId || normalizedPlanKey)
      .maybeSingle();

    const effectivePlanKey = selectedPlan?.plan_key || normalizedPlanKey;

    const enrichedModules: Record<string, any> = {
      ...normalizedModules,
      payment_analytics:
        enabledModules?.payment_analytics !== undefined
          ? Boolean(enabledModules.payment_analytics)
          : effectivePlanKey !== "free",
      store_id: finalStoreId,
      store_prefix: finalStorePrefix,
      store_email: contactEmail,
    };

    if (isB2cEnabled) {
      enrichedModules._b2c_data = {
        ...(enabledModules?._b2c_data || {}),
        vendorPreset: resolvedB2cPreset === "custom" ? null : resolvedB2cPreset,
      };
    }
    const effectiveEmployeeLimit =
      customOverrides?.max_employee_seats !== undefined && customOverrides?.max_employee_seats !== ""
        ? Math.max(0, Number(customOverrides.max_employee_seats))
        : effectivePlanKey === "free"
          ? 0
          : maxUsers !== undefined && maxUsers !== null
            ? Math.max(0, Number(maxUsers))
            : (selectedPlan?.max_employee_seats ?? 25);

    const effectiveProductLimit =
      customOverrides?.is_unlimited_products === true
        ? null
        : customOverrides?.max_active_products !== undefined && customOverrides?.max_active_products !== ""
          ? Math.max(0, Number(customOverrides.max_active_products))
          : (selectedPlan ? selectedPlan.max_active_products : 250);

    const effectivePrice =
      customOverrides?.monthly_price !== undefined && customOverrides?.monthly_price !== ""
        ? Math.max(0, Number(customOverrides.monthly_price))
        : Number(selectedPlan?.monthly_price ?? 0);

    const effectiveSupportLevel =
      customOverrides?.support_level === "priority" || customOverrides?.support_level === "standard"
        ? customOverrides.support_level
        : (selectedPlan?.support_level || "standard");

    const parsedGeofenceLat =
      geofenceLat !== null && geofenceLat !== undefined && String(geofenceLat).trim() !== "" && !Number.isNaN(Number(geofenceLat))
        ? Number(geofenceLat)
        : null;
    const parsedGeofenceLng =
      geofenceLng !== null && geofenceLng !== undefined && String(geofenceLng).trim() !== "" && !Number.isNaN(Number(geofenceLng))
        ? Number(geofenceLng)
        : null;

    // 1. Create Business Record
    const { data: newBiz, error: bizErr } = await supa
      .from("businesses")
      .insert({
        name: name.trim(),
        slug: normalizedSlug,
        plan_type: effectivePlanKey,
        max_users: effectiveEmployeeLimit,
        currency_symbol: currencySymbol,
        timezone: timezone,
        phone: "",
        address: "",
        logo_url: "",
        signature_url: "",
        geofence_lat: parsedGeofenceLat,
        geofence_lng: parsedGeofenceLng,
        geofence_radius_meters: Number(geofenceRadiusMeters) || 150,
        geofence_enabled: Boolean(geofenceEnabled && parsedGeofenceLat !== null && parsedGeofenceLng !== null),
        enabled_modules: enrichedModules,
        is_active: true,
      })
      .select("*")
      .single();

    if (bizErr) {
      const isConflict =
        bizErr.code === "23505" ||
        bizErr.message?.toLowerCase().includes("duplicate") ||
        bizErr.message?.toLowerCase().includes("retired");
      if (isConflict) {
        return NextResponse.json(
          { error: `Subdomain slug '${normalizedSlug}' is already taken or retired.`, code: "SLUG_CONFLICT" },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: `Failed to create business: ${bizErr.message}` }, { status: 500 });
    }

    const businessId = newBiz.id;

    // 2. Create Initial Owner Auth User (or reclaim orphaned auth account from a deleted store)
    let newUserId: string | undefined;
    const { data: userAuth, error: authErr } = await supa.auth.admin.createUser({
      email: normalizedEmail,
      password: effectiveAdminPassword,
      email_confirm: true,
    });

    if (authErr) {
      const alreadyExists =
        authErr.message?.toLowerCase().includes("already") ||
        authErr.message?.toLowerCase().includes("exists");

      if (alreadyExists) {
        const { data: existingProf } = await supa
          .from("profiles")
          .select("id, business_id, is_super_admin")
          .eq("email", normalizedEmail)
          .maybeSingle();

        let belongsToActiveBiz = false;
        if (existingProf?.is_super_admin) {
          belongsToActiveBiz = true;
        } else if (existingProf?.business_id) {
          const { data: activeOwnerBiz } = await supa
            .from("businesses")
            .select("id")
            .eq("id", existingProf.business_id)
            .maybeSingle();
          belongsToActiveBiz = Boolean(activeOwnerBiz);
        }

        if (belongsToActiveBiz) {
          await supa.from("businesses").delete().eq("id", businessId);
          return NextResponse.json(
            { error: `Admin email '${normalizedEmail}' is already assigned to an active store.` },
            { status: 409 }
          );
        }

        // Reclaim orphaned auth user (from a previously deleted store or failed onboarding)
        const { data: listData } = await supa.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const orphanAuth = (listData?.users || []).find(
          (u: any) => u.email?.toLowerCase() === normalizedEmail
        );
        if (orphanAuth) {
          const { error: upErr } = await supa.auth.admin.updateUserById(orphanAuth.id, {
            password: effectiveAdminPassword,
            email_confirm: true,
          });
          if (!upErr) {
            newUserId = orphanAuth.id;
          }
        }
      }

      if (!newUserId) {
        await supa.from("businesses").delete().eq("id", businessId);
        return NextResponse.json({ error: `Failed to create admin user: ${authErr.message}` }, { status: 500 });
      }
    } else {
      newUserId = userAuth.user.id;
    }

    // 3. Create Admin Profile in profiles table with business_id, contact_email, and fresh first-login onboarding state
    const baseProfilePayload = {
      id: newUserId,
      email: normalizedEmail,
      contact_email: contactEmail,
      is_admin: true,
      is_stock_manager: true,
      business_id: businessId,
    };
    let { error: profErr } = await supa.from("profiles").upsert({
      ...baseProfilePayload,
      onboarding_completed_at: null,
      onboarding_state: {
        first_login_cohort: true,
        page_tips_dismissed: false,
        seen_pages: [],
      },
    });

    if (
      profErr &&
      (profErr.message?.toLowerCase().includes("onboarding_completed_at") ||
        profErr.message?.toLowerCase().includes("onboarding_state"))
    ) {
      const fallbackRes = await supa.from("profiles").upsert(baseProfilePayload);
      profErr = fallbackRes.error;
    }

    if (profErr) {
      // Rollback auth user and business record so no orphaned tenant remains
      await supa.auth.admin.deleteUser(newUserId).catch(() => {});
      await supa.from("businesses").delete().eq("id", businessId);
      return NextResponse.json({ error: `Failed to set profile: ${profErr.message}` }, { status: 500 });
    }

    // 3b. Create initial Tenant Subscription snapshot & audit event
    let createdSubscription: any = null;
    if (selectedPlan) {
      const startDt = startDate ? new Date(startDate) : new Date();
      const validStart = Number.isNaN(startDt.getTime()) ? new Date() : startDt;
      const duration = effectivePlanKey === "free" ? null : (Number(billingDurationMonths) || 1);
      let computedExpiry: string | null = null;
      if (expiryDate) {
        const expDt = new Date(expiryDate);
        if (!Number.isNaN(expDt.getTime())) computedExpiry = expDt.toISOString();
      } else if (effectivePlanKey !== "free" && duration) {
        computedExpiry = addCalendarMonths(validStart, duration).toISOString();
      }

      const validStatus = ["active", "pending", "suspended", "expired"].includes(subscriptionStatus)
        ? subscriptionStatus
        : "active";

      const { data: createdSub } = await supa
        .from("tenant_subscriptions")
        .insert({
          business_id: businessId,
          plan_id: selectedPlan.id,
          plan_key_snapshot: effectivePlanKey,
          plan_name_snapshot: selectedPlan.plan_name,
          subscription_status: validStatus,
          start_date: validStart.toISOString(),
          expiry_date: computedExpiry,
          billing_duration_months: duration,
          price_snapshot: effectivePrice,
          product_limit_snapshot: effectiveProductLimit,
          employee_limit_snapshot: effectiveEmployeeLimit,
          support_level_snapshot: effectiveSupportLevel,
          custom_limit_overrides: customOverrides && typeof customOverrides === "object" ? customOverrides : {},
          is_current: true,
          created_by: auth.user.id,
        })
        .select("*")
        .single();

      if (createdSub) {
        createdSubscription = createdSub;
        await supa.from("subscription_events").insert({
          business_id: businessId,
          subscription_id: createdSub.id,
          event_type: "SUBSCRIPTION_CREATED",
          previous_values: {},
          new_values: {
            plan_key: effectivePlanKey,
            status: validStatus,
            expiry_date: computedExpiry,
            price: effectivePrice,
            product_limit: effectiveProductLimit,
            employee_limit: effectiveEmployeeLimit,
          },
          admin_id: auth.user.id,
          admin_email: auth.user.email,
          reason: "Initial client onboarding subscription assignment",
        });
      }
    }

    // 3c. Seed starter B2C catalog & persist vendor preset if B2C mode is enabled
    if (isB2cEnabled) {
      const seedResult = await seedB2CVendorPresetForBusiness({
        supa,
        businessId,
        presetKey: resolvedB2cPreset,
        seedProducts: resolvedB2cPreset !== "custom",
        maxActiveProductsOverride: effectiveProductLimit,
      });
      if (seedResult.ok && newBiz.enabled_modules) {
        newBiz.enabled_modules = {
          ...newBiz.enabled_modules,
          _b2c_data: {
            ...(newBiz.enabled_modules._b2c_data || {}),
            vendorPreset: seedResult.vendorPreset,
          },
        };
      }
    }

    // 4. Audit Log
    const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
    const clientMeta = extractClientMetadata(request);
    await logAuditEvent({
      businessId,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "BUSINESS_CREATED",
      targetType: "business",
      targetId: businessId,
      details: {
        businessName: name,
        slug: normalizedSlug,
        storeId: finalStoreId,
        storePrefix: finalStorePrefix,
        adminEmail: normalizedEmail,
        adminLoginId,
        contactEmail,
        b2cVendorPreset: isB2cEnabled ? resolvedB2cPreset : null,
      },
      ...clientMeta,
    });

    // 5. Idempotently dispatch Store Admin Welcome Email (never rolls back store creation)
    const fallbackStartIso = startDate
      ? (Number.isNaN(new Date(startDate).getTime()) ? new Date().toISOString() : new Date(startDate).toISOString())
      : new Date().toISOString();

    const welcomeEmailResult = await dispatchStoreWelcomeEmail(
      supa,
      {
        businessId,
        userId: newUserId,
        storeName: newBiz.name,
        slug: normalizedSlug,
        storeId: finalStoreId,
        storePrefix: finalStorePrefix,
        adminLoginId,
        authEmail: normalizedEmail,
        contactEmail,
        planName: createdSubscription?.plan_name_snapshot || selectedPlan?.plan_name || effectivePlanKey,
        planAmount: Number(createdSubscription?.price_snapshot ?? effectivePrice ?? 0),
        currencySymbol: newBiz.currency_symbol || currencySymbol || "₹",
        billingDurationMonths:
          createdSubscription?.billing_duration_months !== undefined
            ? createdSubscription.billing_duration_months
            : effectivePlanKey === "free"
              ? null
              : Number(billingDurationMonths) || 1,
        productLimit:
          createdSubscription?.product_limit_snapshot !== undefined
            ? createdSubscription.product_limit_snapshot
            : effectiveProductLimit,
        employeeLimit: Number(createdSubscription?.employee_limit_snapshot ?? effectiveEmployeeLimit ?? 0),
        activationDateIso: createdSubscription?.start_date || fallbackStartIso,
        expiryDateIso: createdSubscription?.expiry_date ?? null,
      },
      { id: auth.user.id, email: auth.user.email },
      request
    );

    return NextResponse.json({
      ok: true,
      business: newBiz,
      adminUser: {
        id: newUserId,
        email: normalizedEmail,
        loginId: adminLoginId,
        contactEmail,
      },
      welcomeEmail: welcomeEmailResult,
      subdomainUrl: `https://${normalizedSlug}.countercub.com`,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Internal server error" }, { status: 500 });
  }
}

// PATCH: Update business profile, settings, geofencing, or module feature gates
export async function PATCH(request: Request) {
  try {
    const auth = await authenticateRequest(request, { requireSuperAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { supa, user: caller } = auth;
    const body = await request.json().catch(() => ({}));
    const {
      id,
      name,
      slug,
      is_active,
      plan_type,
      max_users,
      currency_symbol,
      timezone,
      geofence_lat,
      geofence_lng,
      geofence_radius_meters,
      geofence_enabled,
      enabled_modules,
      b2cVendorPreset,
      seedB2cPresetProducts,
    } = body;

    if (!id) return NextResponse.json({ error: "Business ID required" }, { status: 400 });

    const { data: currentBiz, error: currentBizErr } = await supa
      .from("businesses")
      .select("id, name, slug, enabled_modules")
      .eq("id", id)
      .maybeSingle();

    if (currentBizErr || !currentBiz) {
      return NextResponse.json({ error: "Business not found" }, { status: 404 });
    }

    const updates: any = { updated_at: new Date().toISOString() };
    if (name?.trim()) updates.name = formatCafeName(name.trim());

    let previousSlug: string | null = null;
    if (slug !== undefined && slug !== null && String(slug).trim() !== "") {
      const slugValidation = validateTenantSlug(slug);
      if (!slugValidation.valid) {
        return NextResponse.json(
          {
            error: slugValidation.error || "Invalid subdomain slug.",
            code: slugValidation.code,
          },
          { status: 400 }
        );
      }
      const nextSlug = slugValidation.normalizedSlug;
      if (nextSlug !== currentBiz.slug) {
        const [{ data: conflictBiz }, { data: retiredSlug }] = await Promise.all([
          supa.from("businesses").select("id").eq("slug", nextSlug).neq("id", id).maybeSingle(),
          supa.from("retired_slugs").select("slug").eq("slug", nextSlug).maybeSingle(),
        ]);

        if (conflictBiz || retiredSlug) {
          return NextResponse.json(
            {
              error: `Subdomain slug '${nextSlug}' is already registered or permanently retired.`,
              code: "SLUG_CONFLICT",
            },
            { status: 409 }
          );
        }
        previousSlug = currentBiz.slug;
        updates.slug = nextSlug;
      }
    }

    if (typeof is_active === "boolean") updates.is_active = is_active;
    if (plan_type) updates.plan_type = plan_type;
    if (max_users) updates.max_users = Number(max_users);
    if (currency_symbol) updates.currency_symbol = currency_symbol;
    if (timezone) updates.timezone = timezone;
    if (geofence_lat !== undefined) updates.geofence_lat = geofence_lat !== null ? Number(geofence_lat) : null;
    if (geofence_lng !== undefined) updates.geofence_lng = geofence_lng !== null ? Number(geofence_lng) : null;
    if (geofence_radius_meters !== undefined) updates.geofence_radius_meters = Number(geofence_radius_meters) || 150;
    if (typeof geofence_enabled === "boolean") updates.geofence_enabled = geofence_enabled;
    if (enabled_modules || b2cVendorPreset !== undefined) {
      const existingMods =
        currentBiz.enabled_modules && typeof currentBiz.enabled_modules === "object"
          ? (currentBiz.enabled_modules as Record<string, any>)
          : {};
      const incomingMods =
        enabled_modules && typeof enabled_modules === "object"
          ? (enabled_modules as Record<string, any>)
          : {};
      const mergedMods: Record<string, any> = {
        ...existingMods,
        ...incomingMods,
      };
      if (enabled_modules && typeof enabled_modules === "object") {
        mergedMods.billing = Boolean(mergedMods.billing);
        mergedMods.baker_mode = Boolean(mergedMods.baker_mode);
        mergedMods.b2c_mode = Boolean(mergedMods.b2c_mode);
        if (!mergedMods.baker_mode) {
          mergedMods.b2b_bridge = false;
        }
        const moduleError = validateSinglePrimaryModule(mergedMods);
        if (moduleError) {
          return NextResponse.json({ error: moduleError }, { status: 400 });
        }
      }
      if (existingMods._b2c_data || incomingMods._b2c_data || b2cVendorPreset !== undefined) {
        const prevB2c =
          existingMods._b2c_data && typeof existingMods._b2c_data === "object"
            ? existingMods._b2c_data
            : {};
        const nextPreset =
          b2cVendorPreset === "custom"
            ? null
            : isValidB2CPresetKey(b2cVendorPreset)
              ? b2cVendorPreset
              : prevB2c.vendorPreset ?? null;
        mergedMods._b2c_data = {
          ...prevB2c,
          ...(incomingMods._b2c_data && typeof incomingMods._b2c_data === "object"
            ? incomingMods._b2c_data
            : {}),
          ...(Boolean(mergedMods.b2c_mode) && b2cVendorPreset !== undefined
            ? { vendorPreset: nextPreset }
            : {}),
        };
      }
      updates.enabled_modules = mergedMods;
    }

    const { data, error } = await supa
      .from("businesses")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      const isConflict =
        error.code === "23505" ||
        error.message?.toLowerCase().includes("duplicate") ||
        error.message?.toLowerCase().includes("retired");
      if (isConflict) {
        return NextResponse.json({ error: error.message, code: "SLUG_CONFLICT" }, { status: 409 });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Non-destructively seed B2C starter products if requested when enabling/updating B2C preset
    if (
      Boolean(data?.enabled_modules?.b2c_mode) &&
      seedB2cPresetProducts &&
      isValidB2CPresetKey(b2cVendorPreset)
    ) {
      const seedRes = await seedB2CVendorPresetForBusiness({
        supa,
        businessId: id,
        presetKey: b2cVendorPreset,
        seedProducts: true,
      });
      if (seedRes.ok && data.enabled_modules) {
        const { data: refreshedBiz } = await supa
          .from("businesses")
          .select("enabled_modules")
          .eq("id", id)
          .maybeSingle();
        if (refreshedBiz?.enabled_modules) {
          data.enabled_modules = refreshedBiz.enabled_modules;
        }
      }
    }

    // Log Audit Event
    const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
    const clientMeta = extractClientMetadata(request);
    await logAuditEvent({
      businessId: id,
      actorId: caller.id,
      actorEmail: caller.email,
      action: previousSlug ? "BUSINESS_SLUG_CHANGED" : "BUSINESS_UPDATED",
      targetType: "business",
      targetId: id,
      details: previousSlug
        ? { previousSlug, newSlug: updates.slug, updates }
        : { updates },
      ...clientMeta,
    });

    const sanitizedPatchBiz = data
      ? {
          ...data,
          enabled_modules: sanitizeEnabledModulesForControlPlane(data.enabled_modules)
            .sanitizedModules,
        }
      : data;

    return NextResponse.json({ ok: true, business: sanitizedPatchBiz });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Internal server error" }, { status: 500 });
  }
}

// DELETE: Offboard and completely delete a client business & clean up all associated data
export async function DELETE(request: Request) {
  try {
    const auth = await authenticateRequest(request, {
      requireSuperAdmin: true,
      requireRecentAuthMinutes: 30,
    });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { supa, user: caller, accessToken } = auth;

    if (!checkRateLimit(`sa_delete_tenant:${caller.id}`, 3, 15 * 60_000)) {
      return NextResponse.json(
        { error: "Too many store deletion attempts. Please wait 15 minutes." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { businessId, confirmName, totpCode } = body;

    if (!businessId) {
      return NextResponse.json({ error: "businessId is required" }, { status: 400 });
    }

    // Safety guard: Protect default template business from accidental deletion
    const protectedIds = [
      "a0000000-0000-0000-0000-000000000001",
    ];
    if (protectedIds.includes(businessId)) {
      return NextResponse.json(
        { error: "This is the primary root business and cannot be deleted." },
        { status: 403 }
      );
    }

    // 1. Fetch business details for audit logging and name confirmation
    const { data: targetBiz, error: findErr } = await supa
      .from("businesses")
      .select("id, name, slug, plan_type, enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    if (findErr || !targetBiz) {
      return NextResponse.json({ error: "Business not found." }, { status: 404 });
    }

    // Server-side store-name confirmation check
    if (
      typeof confirmName !== "string" ||
      confirmName.trim().toLowerCase() !== String(targetBiz.name || "").trim().toLowerCase()
    ) {
      return NextResponse.json(
        { error: `Please type "${targetBiz.name}" exactly to confirm permanent deletion.` },
        { status: 400 }
      );
    }

    // Mandatory live 6-digit TOTP Authenticator step-up before wiping 30 tenant tables
    const totpCheck = await verifySuperAdminLiveTotp({
      userId: caller.id,
      sessionJwt: accessToken,
      totpCode: String(totpCode || ""),
    });
    if (!totpCheck.ok) {
      const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
      const clientMeta = extractClientMetadata(request);
      await logAuditEvent({
        businessId,
        actorId: caller.id,
        actorEmail: caller.email,
        action: "SUPER_ADMIN_MFA_FAILED",
        targetType: "business_delete_mfa",
        targetId: businessId,
        details: {
          businessName: targetBiz.name,
          reason: totpCheck.error || "Invalid step-up 2FA code",
        },
        ...clientMeta,
      });
      return NextResponse.json(
        {
          error: totpCheck.error || "Valid 6-digit 2FA Authenticator code is required to delete a store.",
          code: "STEP_UP_MFA_REQUIRED",
        },
        { status: 403 }
      );
    }

    // 2. Fetch all user profile IDs belonging to this business
    const { data: profiles } = await supa
      .from("profiles")
      .select("id, email, is_admin, is_super_admin")
      .eq("business_id", businessId);

    const primaryAdminEmail =
      (profiles || []).find((p: any) => p.is_admin)?.email ||
      (profiles || [])[0]?.email ||
      "None";

    const userIds = (profiles || [])
      .filter((p) => !p.is_super_admin && p.id !== caller.id)
      .map((p) => p.id);

    // 3. Cascade wipe tenant operational records across retail, B2B wholesale, and inventory
    await Promise.allSettled([
      supa.from("salary_entries").delete().eq("business_id", businessId),
      supa.from("salary_settlements").delete().eq("business_id", businessId),
      supa.from("employee_increments").delete().eq("business_id", businessId),
      supa.from("employee_achievements").delete().eq("business_id", businessId),
      supa.from("employee_notices").delete().eq("business_id", businessId),
      supa.from("leaves").delete().eq("business_id", businessId),
      supa.from("timesheets").delete().eq("business_id", businessId),
      supa.from("daily_sales").delete().eq("business_id", businessId),
      supa.from("daily_expenses").delete().eq("business_id", businessId),
      supa.from("expense_price_list").delete().eq("business_id", businessId),
      supa.from("orders").delete().eq("business_id", businessId),
      supa.from("products").delete().eq("business_id", businessId),
      supa.from("product_stocks").delete().eq("business_id", businessId),
      supa.from("categories").delete().eq("business_id", businessId),
      supa.from("external_contacts").delete().eq("business_id", businessId),
      supa.from("shifts").delete().eq("business_id", businessId),
      supa.from("notifications").delete().eq("business_id", businessId),
      supa.from("invoices").delete().eq("business_id", businessId),
      supa.from("b2b_dispatches").delete().eq("business_id", businessId),
      supa.from("b2b_products").delete().eq("business_id", businessId),
      supa.from("b2b_clients").delete().eq("business_id", businessId),
      supa.from("b2b_payments").delete().eq("business_id", businessId),
      supa.from("b2b_expenses").delete().eq("business_id", businessId),
      supa.from("b2b_broadcasts").delete().eq("business_id", businessId),
      supa.from("inventory_items").delete().eq("business_id", businessId),
      supa.from("item_recipes").delete().eq("business_id", businessId),
      supa.from("stock_ledger").delete().eq("business_id", businessId),
      supa.from("suppliers").delete().eq("business_id", businessId),
      supa.from("purchase_orders").delete().eq("business_id", businessId),
      supa.from("audit_logs").delete().eq("business_id", businessId),
    ]);

    // 4. Delete user profiles and auth accounts
    if (userIds.length > 0) {
      await supa.from("profiles").delete().in("id", userIds);
      for (const uid of userIds) {
        try {
          await supa.auth.admin.deleteUser(uid);
        } catch (_) {}
      }
    }

    // 5. Delete the business record itself
    const { error: delBizErr } = await supa
      .from("businesses")
      .delete()
      .eq("id", businessId);

    if (delBizErr) {
      return NextResponse.json({ error: `Failed to remove business: ${delBizErr.message}` }, { status: 500 });
    }

    // Free up the deleted store's slug so Super Admin can re-onboard it if needed
    if (targetBiz.slug) {
      await supa.from("retired_slugs").delete().eq("slug", targetBiz.slug.toLowerCase().trim());
    }

    // 6. Log Audit Event (use null businessId so FK ON DELETE SET NULL does not block archiving)
    const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
    const clientMeta = extractClientMetadata(request);
    await logAuditEvent({
      businessId: null as any,
      actorId: caller.id,
      actorEmail: caller.email,
      action: "BUSINESS_DELETED",
      targetType: "business",
      targetId: businessId,
      details: {
        businessName: targetBiz.name,
        slug: targetBiz.slug,
        storeId: (targetBiz as any)?.enabled_modules?.store_id || "",
        adminEmail: primaryAdminEmail,
        planType: (targetBiz as any)?.plan_type || "pro",
        deletedUserCount: userIds.length,
        deletedBy: caller.email,
      },
      ...clientMeta,
    });

    return NextResponse.json({
      ok: true,
      message: `Successfully deleted ${targetBiz.name} and purged all associated store records.`,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Internal server error" }, { status: 500 });
  }
}
