import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { SOLE_SUPER_ADMIN_EMAIL } from "@/lib/auth/serverAuth";
import { extractAccessTokenFromRequest, parseJwtPayload } from "@/lib/data/serverDal";

export const dynamic = "force-dynamic";

/**
 * Returns the authenticated user's authoritative profile and role flags.
 * Directly validates the Supabase JWT without requiring tenant matching,
 * allowing Super Admins to resolve their profile from platform admin or marketing hosts.
 */
export async function GET(request: NextRequest) {
  try {
    const token = extractAccessTokenFromRequest(request);
    if (!token) {
      return NextResponse.json({ error: "Unauthorized: Missing access token" }, { status: 401 });
    }

    const supa = supabaseAdmin();
    const { data: authData, error: authErr } = await supa.auth.getUser(token);
    if (authErr || !authData?.user) {
      return NextResponse.json({ error: "Unauthorized: Invalid session" }, { status: 401 });
    }

    const userId = authData.user.id;
    const jwtPayload = parseJwtPayload(token);
    const aal = jwtPayload?.aal === "aal2" ? "aal2" : "aal1";

    let { data: profile, error } = await supa
      .from("profiles")
      .select("id, email, full_name, is_admin, is_stock_manager, is_super_admin, business_id, status")
      .eq("id", userId)
      .maybeSingle();

    if (error && error.message?.toLowerCase().includes("status")) {
      const fallbackRes = await supa
        .from("profiles")
        .select("id, email, full_name, is_admin, is_stock_manager, is_super_admin, business_id")
        .eq("id", userId)
        .maybeSingle();
      profile = fallbackRes.data as typeof profile;
      error = fallbackRes.error;
    }

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const rawAccountStatus = String((profile as { status?: string | null } | null)?.status || "active").toLowerCase();
    if (rawAccountStatus === "suspended" || rawAccountStatus === "disabled" || rawAccountStatus === "revoked") {
      return NextResponse.json({ error: "Forbidden: Your user account is suspended or disabled." }, { status: 403 });
    }

    let homeBusiness: { id: string; name: string; slug: string; is_active: boolean } | null = null;
    let fullBusiness: Record<string, unknown> | null = null;
    if (profile?.business_id) {
      const { data: biz } = await supa
        .from("businesses")
        .select("*")
        .eq("id", profile.business_id)
        .maybeSingle();
      if (biz) {
        const rawMods = (biz.enabled_modules && typeof biz.enabled_modules === "object")
          ? { ...(biz.enabled_modules as Record<string, unknown>) }
          : {};
        delete rawMods._b2b_data;
        delete rawMods._b2b_clients;
        delete rawMods._b2c_data;
        delete rawMods._b2c_clients;
        delete rawMods._invoices;
        delete rawMods._smart_imports;

        fullBusiness = {
          ...biz,
          enabled_modules: rawMods,
        };
        homeBusiness = {
          id: biz.id,
          name: biz.name,
          slug: biz.slug,
          is_active: biz.is_active !== false,
        };
      }
    }

    const effectiveEmail = (authData.user.email || profile?.email || "").toLowerCase();
    const verifiedSuperAdmin =
      Boolean(profile?.is_super_admin) &&
      effectiveEmail === SOLE_SUPER_ADMIN_EMAIL &&
      String(profile?.email || "").toLowerCase() === SOLE_SUPER_ADMIN_EMAIL;

    return NextResponse.json(
      {
        user: {
          id: userId,
          email: authData.user.email || profile?.email || "",
          aal,
        },
        profile: profile ? { ...profile, is_super_admin: verifiedSuperAdmin } : null,
        homeBusiness,
        business: fullBusiness,
        flags: {
          isAdmin: Boolean(profile?.is_admin),
          isStockManager: Boolean(profile?.is_stock_manager),
          isSuperAdmin: verifiedSuperAdmin,
          businessId: profile?.business_id || null,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Internal server error" },
      { status: 500 }
    );
  }
}
