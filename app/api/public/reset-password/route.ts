import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { checkRateLimit, getTrustedClientIp, verifySameOriginCsrf } from "@/lib/security/csrf";
import { resolveRequestHostname } from "@/lib/tenant/hostnameResolver";
import { validatePasswordPolicy, type UserRoleType } from "@/lib/utils/passwordPolicy";
import { extractClientMetadata, logAuditEvent } from "@/lib/services/auditLogger";
import { sendTransactionalEmail } from "@/lib/email/emailService";
import { buildPasswordChangedAlertEmail } from "@/lib/email/templates/passwordResetEmail";

export const dynamic = "force-dynamic";

function fingerprintToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function getAdditionalApprovedRootDomains(): string[] {
  const raw = process.env.NEXT_PUBLIC_ADDITIONAL_ROOT_DOMAINS || "";
  if (!raw.trim()) return [];
  return raw
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * GET /api/public/reset-password?token_hash=...&type=recovery
 * Non-destructive preflight check: verifies token format and checks our replay ledger
 * without consuming the Supabase one-time token (protecting against email link scanners).
 */
export async function GET(request: Request) {
  try {
    const resolution = resolveRequestHostname(request, {
      additionalApprovedRootDomains: getAdditionalApprovedRootDomains(),
    });
    if (
      !resolution.valid ||
      (resolution.kind !== "platform_admin" && resolution.kind !== "tenant_workspace")
    ) {
      return NextResponse.json({ valid: false, used: false, requiresMfa: false });
    }

    const { searchParams } = new URL(request.url);
    const tokenHash = (searchParams.get("token_hash") || "").trim();
    const type = (searchParams.get("type") || "").trim();

    if (!tokenHash || type !== "recovery" || tokenHash.length < 16) {
      return NextResponse.json({
        valid: false,
        used: false,
        requiresMfa: resolution.kind === "platform_admin",
      });
    }

    const adminSupa = supabaseAdmin();
    const fingerprint = fingerprintToken(tokenHash);

    const { data: existing } = await adminSupa
      .from("audit_logs")
      .select("id")
      .eq("target_type", "password_reset_token")
      .eq("target_id", fingerprint)
      .limit(1)
      .maybeSingle();

    return NextResponse.json({
      valid: !existing,
      used: Boolean(existing),
      requiresMfa: resolution.kind === "platform_admin",
    });
  } catch {
    return NextResponse.json({ valid: false, used: false, requiresMfa: false });
  }
}

/**
 * POST /api/public/reset-password
 * Hardened server-side password reset completion:
 * - Same-origin CSRF + IP & per-token rate limiting
 * - Host-boundary isolation (platform_admin only resets Super Admins; tenant host only resets its own users)
 * - Server-side role-aware password policy enforcement
 * - Mandatory live 6-digit TOTP 2FA verification for Super Admin accounts with enrolled MFA
 * - One-time token replay ledger
 * - Global session revocation across all devices after password change
 * - Immutable audit logging + immediate security alert email
 */
export async function POST(request: Request) {
  try {
    const csrfCheck = verifySameOriginCsrf(request);
    if (!csrfCheck.ok) {
      return NextResponse.json(
        {
          error: csrfCheck.reason || "Forbidden: Cross-origin request rejected.",
          code: "CSRF_ORIGIN_MISMATCH",
        },
        { status: 403 }
      );
    }

    const ip = getTrustedClientIp(request);
    const ipRate = checkRateLimit(`public_reset_pw_ip:${ip}`, 8, 15 * 60_000);
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: "Too many reset attempts. Please wait 15 minutes and try again." },
        { status: 429 }
      );
    }

    const resolution = resolveRequestHostname(request, {
      additionalApprovedRootDomains: getAdditionalApprovedRootDomains(),
    });
    if (
      !resolution.valid ||
      (resolution.kind !== "platform_admin" && resolution.kind !== "tenant_workspace")
    ) {
      return NextResponse.json(
        { error: "Password reset is not available on this host." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const tokenHash = typeof body?.tokenHash === "string" ? body.tokenHash.trim() : "";
    const accessToken = typeof body?.accessToken === "string" ? body.accessToken.trim() : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
    const rawTotpCode = typeof body?.totpCode === "string" ? body.totpCode.replace(/\D/g, "") : "";

    if (!tokenHash && !accessToken) {
      return NextResponse.json(
        { error: "Missing or invalid password reset token." },
        { status: 400 }
      );
    }

    // Pre-validate password strength BEFORE consuming one-time recovery token
    const preRole: UserRoleType = resolution.kind === "platform_admin" ? "super_admin" : "admin";
    const prePolicy = validatePasswordPolicy(newPassword, preRole);
    if (!prePolicy.valid) {
      return NextResponse.json(
        { error: prePolicy.errors[0] || "Password does not meet security requirements." },
        { status: 400 }
      );
    }

    // On platform_admin host, validate 6-digit 2FA format BEFORE consuming one-time token
    if (resolution.kind === "platform_admin" && rawTotpCode.length !== 6) {
      return NextResponse.json(
        {
          error:
            "A valid 6-digit 2FA code from your Authenticator app is required to reset a Super Admin password.",
          code: "MFA_REQUIRED",
        },
        { status: 400 }
      );
    }

    const tokenMaterial = tokenHash || accessToken;
    const fingerprint = fingerprintToken(tokenMaterial);

    const tokenRate = checkRateLimit(`public_reset_pw_tok:${fingerprint}`, 5, 15 * 60_000);
    if (!tokenRate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts for this reset link. Please request a fresh link." },
        { status: 429 }
      );
    }

    const adminSupa = supabaseAdmin();

    // Replay protection check
    const { data: alreadyUsed } = await adminSupa
      .from("audit_logs")
      .select("id")
      .eq("target_type", "password_reset_token")
      .eq("target_id", fingerprint)
      .limit(1)
      .maybeSingle();

    if (alreadyUsed) {
      return NextResponse.json(
        { error: "This password reset link has already been used or has expired." },
        { status: 400 }
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
      return NextResponse.json({ error: "Auth service not configured." }, { status: 500 });
    }

    const clientMeta = extractClientMetadata(request);

    // Ephemeral server-side client (never persisted) to verify recovery credentials
    const tempSupa = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let userId = "";
    let userEmail = "";
    let sessionAccessToken = "";

    if (tokenHash) {
      const { data: otpData, error: otpErr } = await tempSupa.auth.verifyOtp({
        token_hash: tokenHash,
        type: "recovery",
      });
      if (otpErr || !otpData?.user?.id) {
        return NextResponse.json(
          { error: "This password reset link is invalid, already used, or has expired." },
          { status: 400 }
        );
      }
      userId = otpData.user.id;
      userEmail = otpData.user.email || "";
      sessionAccessToken = otpData.session?.access_token || "";
    } else {
      const { data: userData, error: userErr } = await adminSupa.auth.getUser(accessToken);
      if (userErr || !userData?.user?.id) {
        return NextResponse.json(
          { error: "Your recovery session has expired. Please request a new password reset link." },
          { status: 401 }
        );
      }
      userId = userData.user.id;
      userEmail = userData.user.email || "";
      sessionAccessToken = accessToken;
    }

    // Load authoritative profile & enforce strict host/tenant boundary
    const { data: profile } = await adminSupa
      .from("profiles")
      .select("id, email, is_super_admin, is_admin, business_id")
      .eq("id", userId)
      .maybeSingle();

    const isSuperAdmin = Boolean(profile?.is_super_admin);
    let portalLabel = "CounterCub Workspace";

    if (resolution.kind === "platform_admin") {
      if (!isSuperAdmin) {
        if (sessionAccessToken) {
          await adminSupa.auth.admin.signOut(sessionAccessToken, "local").catch(() => {});
        }
        return NextResponse.json(
          { error: "Access Denied: Only Platform Super Admin accounts can reset passwords on this host." },
          { status: 403 }
        );
      }
      portalLabel = "CounterCub Command Center";
    } else if (resolution.kind === "tenant_workspace") {
      // Super Admins must NEVER reset via a tenant store subdomain
      if (isSuperAdmin) {
        if (sessionAccessToken) {
          await adminSupa.auth.admin.signOut(sessionAccessToken, "local").catch(() => {});
        }
        return NextResponse.json(
          { error: "Platform Super Admin passwords must be reset through app.countercub.com." },
          { status: 403 }
        );
      }
      if (!profile?.business_id || !resolution.tenantSlug) {
        if (sessionAccessToken) {
          await adminSupa.auth.admin.signOut(sessionAccessToken, "local").catch(() => {});
        }
        return NextResponse.json(
          { error: "Account does not belong to this workspace." },
          { status: 403 }
        );
      }
      const { data: biz } = await adminSupa
        .from("businesses")
        .select("id, name, slug, is_active")
        .eq("id", profile.business_id)
        .maybeSingle();

      if (
        !biz ||
        biz.is_active === false ||
        biz.slug?.toLowerCase() !== resolution.tenantSlug.toLowerCase()
      ) {
        if (sessionAccessToken) {
          await adminSupa.auth.admin.signOut(sessionAccessToken, "local").catch(() => {});
        }
        return NextResponse.json(
          { error: "Account does not belong to this workspace." },
          { status: 403 }
        );
      }
      portalLabel = biz.name || resolution.tenantSlug;
    }

    // Enforce exact role-specific password policy server-side
    const targetRole: UserRoleType = isSuperAdmin
      ? "super_admin"
      : profile?.is_admin
        ? "admin"
        : "staff";
    const finalPolicy = validatePasswordPolicy(newPassword, targetRole);
    if (!finalPolicy.valid) {
      return NextResponse.json(
        { error: finalPolicy.errors[0] || "Password does not meet security requirements." },
        { status: 400 }
      );
    }

    // MANDATORY 2FA STEP-UP FOR SUPER ADMIN PASSWORD RESETS:
    // Email compromise alone cannot reset a Super Admin account that has enrolled TOTP 2FA.
    if (isSuperAdmin) {
      const { data: factorList, error: factorErr } = await adminSupa.auth.admin.mfa.listFactors({
        userId,
      });
      if (factorErr) {
        return NextResponse.json(
          { error: "Unable to verify 2FA security state. Please try again." },
          { status: 500 }
        );
      }

      const verifiedTotpFactors = (factorList?.factors || []).filter(
        (f) => f.factor_type === "totp" && f.status === "verified"
      );

      if (verifiedTotpFactors.length > 0) {
        if (rawTotpCode.length !== 6) {
          if (sessionAccessToken) {
            await adminSupa.auth.admin.signOut(sessionAccessToken, "local").catch(() => {});
          }
          return NextResponse.json(
            {
              error: "A valid 6-digit 2FA Authenticator code is required to reset this Super Admin password.",
              code: "MFA_REQUIRED",
            },
            { status: 403 }
          );
        }

        // Verify 6-digit TOTP directly against GoTrue MFA endpoints using the recovery JWT
        // (works identically for both token_hash and accessToken recovery flows)
        let totpVerified = false;
        const authBaseUrl = `${url.replace(/\/+$/, "")}/auth/v1`;
        const mfaHeaders = {
          "Content-Type": "application/json",
          apikey: anonKey,
          Authorization: `Bearer ${sessionAccessToken}`,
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
                  code: rawTotpCode,
                }),
              }
            );
            if (verifyRes.ok) {
              const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
                access_token?: string;
              };
              if (verifyJson.access_token) {
                sessionAccessToken = verifyJson.access_token;
              }
              totpVerified = true;
              break;
            }
          } catch {
            // Try next enrolled factor if any
          }
        }

        if (!totpVerified) {
          if (sessionAccessToken) {
            await adminSupa.auth.admin.signOut(sessionAccessToken, "local").catch(() => {});
          }
          await logAuditEvent({
            businessId: null,
            actorId: userId,
            actorEmail: userEmail || profile?.email || "support@countercub.com",
            action: "SUPER_ADMIN_MFA_FAILED",
            targetType: "password_reset_mfa",
            targetId: userId,
            details: {
              reason: "Invalid 6-digit TOTP code during Super Admin password reset",
              host: resolution.canonicalHost,
            },
            ipAddress: clientMeta.ipAddress || ip,
            userAgent: clientMeta.userAgent,
          });
          return NextResponse.json(
            {
              error:
                "Invalid 2FA code. For your security, this one-time link has been invalidated — please request a new reset link and verify your Authenticator code.",
              code: "INVALID_MFA_CODE",
            },
            { status: 403 }
          );
        }
      }
    }

    // Update password atomically via service-role admin API
    const { error: updateErr } = await adminSupa.auth.admin.updateUserById(userId, {
      password: newPassword,
      email_confirm: true,
    });

    if (updateErr) {
      return NextResponse.json(
        { error: updateErr.message || "Unable to update password." },
        { status: 500 }
      );
    }

    // Revoke ALL active sessions across every device immediately
    if (sessionAccessToken) {
      await adminSupa.auth.admin.signOut(sessionAccessToken, "global").catch(() => {});
    }

    const resolvedEmail = userEmail || profile?.email || "support@countercub.com";
    const timestampIso = new Date().toISOString();

    // Mark token consumed in replay ledger & write immutable audit entry
    await logAuditEvent({
      businessId: profile?.business_id || null,
      actorId: userId,
      actorEmail: resolvedEmail,
      action: "PASSWORD_RESET",
      targetType: "password_reset_token",
      targetId: fingerprint,
      details: {
        flow: isSuperAdmin ? "super_admin_2fa_verified_reset" : "tenant_password_reset",
        mfaVerified: isSuperAdmin,
        globalSessionsRevoked: true,
        host: resolution.canonicalHost,
      },
      ipAddress: clientMeta.ipAddress || ip,
      userAgent: clientMeta.userAgent,
    });

    // Send immediate security alert email confirming the password change
    if (process.env.RESEND_API_KEY?.trim() && resolvedEmail.includes("@")) {
      const alertEmail = buildPasswordChangedAlertEmail({
        portalLabel,
        isSuperAdmin,
        ipAddress: clientMeta.ipAddress || ip,
        userAgent: clientMeta.userAgent,
        timestampIso,
      });
      await sendTransactionalEmail({
        to: resolvedEmail,
        subject: alertEmail.subject,
        html: alertEmail.html,
        text: alertEmail.text,
        tags: [
          { name: "category", value: "password_changed_alert" },
          { name: "role", value: isSuperAdmin ? "super_admin" : "tenant_user" },
        ],
      }).catch(() => {});
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    console.error("[ResetPassword] Unexpected error:", err);
    return NextResponse.json(
      { error: "Unable to complete password reset. Please try again." },
      { status: 500 }
    );
  }
}
