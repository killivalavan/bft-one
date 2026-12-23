import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { createUserScopedServerClient } from "@/lib/supabaseUserServer";
import {
  authorizeTenantContext,
  type TenantPermission,
} from "@/lib/auth/authorization";
import {
  extractAccessTokenFromRequest,
  parseJwtPayload,
  resolveBusinessByHostname,
  resolveImpersonationGrantFromRequest,
} from "@/lib/data/serverDal";
import { resolveRequestHostname } from "@/lib/tenant/hostnameResolver";
import { verifySameOriginCsrf, getTrustedClientIp } from "@/lib/security/csrf";

/** Sole immutable Platform Super Admin identity */
export const SOLE_SUPER_ADMIN_EMAIL = "support@countercub.com";

export interface AuthenticatedUser {
  id: string;
  email: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isStockManager: boolean;
  businessId: string;
  aal?: "aal1" | "aal2";
  isImpersonating?: boolean;
  impersonationSessionId?: string | null;
}

export interface AuthSuccess {
  user: AuthenticatedUser;
  /** Verified Bearer/Cookie JWT for downstream MFA step-up checks */
  accessToken: string;
  /**
   * For ordinary tenant routes (`!options.requireSuperAdmin`), `supa` is a
   * user-scoped Supabase client bound to the caller's JWT that enforces PostgreSQL RLS.
   * `supabaseAdmin()` (service-role) is returned ONLY when `options.requireSuperAdmin === true`.
   */
  supa: SupabaseClient;
}

export interface AuthFailure {
  errorResponse: NextResponse;
}

export interface AuthenticateRequestOptions {
  requireAdmin?: boolean;
  requireStockManager?: boolean;
  requiredPermission?: TenantPermission;
  requireSuperAdmin?: boolean;
  requireAAL2?: boolean;
  requireRecentAuthMinutes?: number;
  requestedBusinessId?: string | null;
  /** Allow active support-session endpoints (/api/super-admin/impersonation) to validate Super Admin on tenant hosts */
  allowTenantHost?: boolean;
}

/**
 * Verifies a fresh 6-digit TOTP code live against the Super Admin's enrolled verified MFA devices.
 * Used as a hardware/authenticator step-up check on destructive operations.
 */
export async function verifySuperAdminLiveTotp(params: {
  userId: string;
  sessionJwt: string;
  totpCode: string;
}): Promise<{ ok: boolean; error?: string; upgradedToken?: string }> {
  const cleanCode = String(params.totpCode || "").replace(/\D/g, "");
  if (cleanCode.length !== 6) {
    return {
      ok: false,
      error: "A valid 6-digit 2FA Authenticator code is required to confirm this action.",
    };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return { ok: false, error: "Authentication service is not configured." };
  }

  const adminSupa = supabaseAdmin();
  const { data: factorList, error: factorErr } = await adminSupa.auth.admin.mfa.listFactors({
    userId: params.userId,
  });
  if (factorErr) {
    return { ok: false, error: "Unable to query enrolled 2FA devices." };
  }

  const verifiedTotpFactors = (factorList?.factors || []).filter(
    (f) => f.factor_type === "totp" && f.status === "verified"
  );
  if (verifiedTotpFactors.length === 0) {
    return { ok: false, error: "No verified 2FA Authenticator device is enrolled on this account." };
  }

  const authBaseUrl = `${url.replace(/\/+$/, "")}/auth/v1`;
  const mfaHeaders = {
    "Content-Type": "application/json",
    apikey: anonKey,
    Authorization: `Bearer ${params.sessionJwt}`,
  };

  for (const factor of verifiedTotpFactors) {
    try {
      const challengeRes = await fetch(
        `${authBaseUrl}/factors/${encodeURIComponent(factor.id)}/challenge`,
        {
          method: "POST",
          headers: mfaHeaders,
          body: JSON.stringify({}),
        }
      );
      if (!challengeRes.ok) continue;
      const challengeJson = (await challengeRes.json().catch(() => ({}))) as { id?: string };
      if (!challengeJson.id) continue;

      const verifyRes = await fetch(
        `${authBaseUrl}/factors/${encodeURIComponent(factor.id)}/verify`,
        {
          method: "POST",
          headers: mfaHeaders,
          body: JSON.stringify({
            challenge_id: challengeJson.id,
            code: cleanCode,
          }),
        }
      );
      if (verifyRes.ok) {
        const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
          access_token?: string;
        };
        return { ok: true, upgradedToken: verifyJson.access_token };
      }
    } catch {
      // Try next enrolled factor
    }
  }

  return {
    ok: false,
    error: "Invalid 6-digit 2FA code. Please check your Authenticator app and try again.",
  };
}

// In-memory rate limiter for traffic control on sensitive endpoints with automatic eviction
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();

export function checkRateLimit(
  key: string,
  limit = 60,
  windowMs = 60000
): boolean {
  const now = Date.now();

  if (rateLimitMap.size > 200) {
    for (const [k, v] of rateLimitMap.entries()) {
      if (now > v.resetTime) {
        rateLimitMap.delete(k);
      }
    }
  }

  const record = rateLimitMap.get(key);

  if (!record || now > record.resetTime) {
    rateLimitMap.set(key, { count: 1, resetTime: now + windowMs });
    return true;
  }

  if (record.count >= limit) {
    return false;
  }

  record.count += 1;
  return true;
}

/**
 * Validates request authentication, canonical hostname tenant context,
 * independent tenant membership, role permissions, and returns a user-scoped
 * RLS Supabase client for ordinary tenant operations.
 */
export async function authenticateRequest(
  request: Request,
  options: AuthenticateRequestOptions = {}
): Promise<AuthSuccess | AuthFailure> {
  const ip = getTrustedClientIp(request);

  if (!checkRateLimit(`ip_${ip}`, 120, 60000)) {
    return {
      errorResponse: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429 }
      ),
    };
  }

  // 0. CSRF & Same-Origin Verification on Mutating Requests
  const csrfCheck = verifySameOriginCsrf(request);
  if (!csrfCheck.ok) {
    return {
      errorResponse: NextResponse.json(
        {
          error: csrfCheck.reason || "Forbidden: Cross-origin mutating request rejected.",
          code: "CSRF_ORIGIN_MISMATCH",
        },
        { status: 403 }
      ),
    };
  }

  // 1. Extract Bearer or Cookie token
  const token = extractAccessTokenFromRequest(request);
  if (!token) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required. Missing token." },
        { status: 401 }
      ),
    };
  }

  const adminSupa = supabaseAdmin();

  // 2. Verify token with Supabase Auth
  const { data: authData, error: authErr } = await adminSupa.auth.getUser(token);
  if (authErr || !authData?.user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Invalid or expired session. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  const userId = authData.user.id;
  const userEmail = authData.user.email || "";

  // Extract JWT claims for MFA Assurance Level (AAL)
  const jwtPayload = parseJwtPayload(token);
  const aal: "aal1" | "aal2" = jwtPayload?.aal === "aal2" ? "aal2" : "aal1";
  const amr = Array.isArray(jwtPayload?.amr) ? jwtPayload.amr : [];

  // 3. Resolve profile, role flags, status, and business_id from authoritative DB record
  let { data: profile, error: profErr } = await adminSupa
    .from("profiles")
    .select("id, email, is_admin, is_stock_manager, is_super_admin, business_id, status")
    .eq("id", userId)
    .maybeSingle();

  if (profErr && profErr.message?.toLowerCase().includes("status")) {
    const fallbackRes = await adminSupa
      .from("profiles")
      .select("id, email, is_admin, is_stock_manager, is_super_admin, business_id")
      .eq("id", userId)
      .maybeSingle();
    profile = fallbackRes.data as typeof profile;
    profErr = fallbackRes.error;
  }

  if (profErr || !profile) {
    return {
      errorResponse: NextResponse.json(
        { error: "User profile not found." },
        { status: 403 }
      ),
    };
  }

  const rawAccountStatus = String((profile as { status?: string | null }).status || "active").toLowerCase();
  if (rawAccountStatus === "suspended" || rawAccountStatus === "disabled" || rawAccountStatus === "revoked") {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: Your user account is suspended or disabled.", code: "ACCOUNT_SUSPENDED" },
        { status: 403 }
      ),
    };
  }

  const isAdmin = Boolean(profile.is_admin);
  // Super Admin status requires BOTH the authoritative DB flag AND the sole locked Super Admin email
  const isCanonicalSuperAdminEmail =
    userEmail.toLowerCase() === SOLE_SUPER_ADMIN_EMAIL &&
    String(profile.email || "").toLowerCase() === SOLE_SUPER_ADMIN_EMAIL;
  const isSuperAdmin = Boolean(profile.is_super_admin) && isCanonicalSuperAdminEmail;
  const isStockManager = Boolean(profile.is_stock_manager);

  // 4. Platform Super Admin Route Path (`options.requireSuperAdmin === true`)
  if (options.requireSuperAdmin) {
    if (!isSuperAdmin) {
      return {
        errorResponse: NextResponse.json(
          { error: "Forbidden: Super Admin access required." },
          { status: 403 }
        ),
      };
    }

    // Defense-in-depth hostname boundary: Super Admin APIs only execute on app.countercub.com
    // unless explicitly opted in for cross-domain support impersonation session status/teardown.
    const saHostRes = resolveRequestHostname(request);
    if (saHostRes.valid && saHostRes.kind !== "platform_admin" && !options.allowTenantHost) {
      return {
        errorResponse: NextResponse.json(
          {
            error: "Forbidden: Platform administration APIs are restricted to app.countercub.com.",
            code: "SUPER_ADMIN_HOST_REQUIRED",
          },
          { status: 403 }
        ),
      };
    }

    const shouldRequireAAL2 = options.requireAAL2 !== false;
    if (shouldRequireAAL2 && aal !== "aal2") {
      return {
        errorResponse: NextResponse.json(
          {
            error:
              "Forbidden: Super Admin access requires MFA Authenticator Assurance Level 2 (AAL2).",
            mfaRequired: true,
          },
          { status: 403 }
        ),
      };
    }

    if (
      options.requireRecentAuthMinutes &&
      options.requireRecentAuthMinutes > 0
    ) {
      const nowSec = Math.floor(Date.now() / 1000);
      const maxAgeSec = options.requireRecentAuthMinutes * 60;
      const latestAuthTime = amr.reduce((latest: number, entry: any) => {
        const ts = Number(entry?.timestamp || 0);
        return ts > latest ? ts : latest;
      }, Number(jwtPayload?.iat || 0));

      if (latestAuthTime > 0 && nowSec - latestAuthTime > maxAgeSec) {
        return {
          errorResponse: NextResponse.json(
            {
              error: `Security Requirement: Recent re-authentication required (${options.requireRecentAuthMinutes} minutes limit exceeded).`,
              reauthRequired: true,
            },
            { status: 403 }
          ),
        };
      }
    }

    return {
      user: {
        id: userId,
        email: userEmail,
        isAdmin,
        isSuperAdmin,
        isStockManager,
        businessId: profile.business_id || "",
        aal,
        isImpersonating: false,
        impersonationSessionId: null,
      },
      accessToken: token,
      supa: adminSupa,
    };
  }

  // 5. Ordinary Tenant Route Path:
  //    - Resolve canonical hostname & business (if on `<slug>.countercub.com`)
  //    - Check active support impersonation grant if caller is Super Admin
  //    - Verify independent tenant membership & permissions
  //    - Return user-scoped RLS Supabase client (NEVER service-role!)
  const { hostnameResolution, hostnameBusiness } =
    await resolveBusinessByHostname(request);

  if (
    !hostnameResolution.valid &&
    hostnameResolution.errorCode !== "EMPTY_HOSTNAME"
  ) {
    return {
      errorResponse: NextResponse.json(
        {
          error:
            hostnameResolution.errorMessage || "Invalid or untrusted hostname.",
          code: hostnameResolution.errorCode,
        },
        { status: 400 }
      ),
    };
  }

  const impersonationGrant = isSuperAdmin
    ? await resolveImpersonationGrantFromRequest(request, userId)
    : null;

  const authz = authorizeTenantContext({
    identity: {
      userId,
      email: userEmail,
      aal,
    },
    profile,
    hostnameResolution,
    hostnameBusiness,
    requestedBusinessId: options.requestedBusinessId,
    impersonationGrant,
    requiredPermission: options.requiredPermission,
    requireAdmin: options.requireAdmin,
    requireStockManager: options.requireStockManager,
  });

  if (!authz.authorized || !authz.businessId || !authz.membership) {
    return {
      errorResponse: NextResponse.json(
        {
          error: authz.errorMessage || "Forbidden",
          code: authz.errorCode,
        },
        { status: authz.status }
      ),
    };
  }

  const userScopedSupa = createUserScopedServerClient(token, {
    impersonationSessionId: authz.impersonationGrant?.sessionId || null,
  });

  return {
    user: {
      id: userId,
      email: userEmail,
      isAdmin: authz.membership.isTenantAdmin,
      isSuperAdmin: Boolean(isSuperAdmin && aal === "aal2"),
      isStockManager: authz.membership.isStockManager,
      businessId: authz.businessId,
      aal,
      isImpersonating: Boolean(authz.isImpersonating),
      impersonationSessionId: authz.impersonationGrant?.sessionId || null,
    },
    accessToken: token,
    supa: userScopedSupa,
  };
}
