import { NextResponse } from "next/server";
import {
  authenticateRequest,
  checkRateLimit,
  SOLE_SUPER_ADMIN_EMAIL,
  verifySuperAdminLiveTotp,
} from "@/lib/auth/serverAuth";
import { validatePasswordPolicy } from "@/lib/utils/passwordPolicy";
import { logAuditEvent, extractClientMetadata } from "@/lib/services/auditLogger";
import { sendTransactionalEmail } from "@/lib/email/emailService";
import { buildPasswordChangedAlertEmail } from "@/lib/email/templates/passwordResetEmail";

export const dynamic = "force-dynamic";

/**
 * POST /api/super-admin/account/password
 * Hardened server-side password update for the sole Super Admin (support@countercub.com):
 * - Enforces AAL2 + platform_admin host + CSRF + strict rate limiting
 * - Explicitly forbids any email change (SUPER_ADMIN_EMAIL_IMMUTABLE)
 * - Enforces server-side Super Admin password policy
 * - Requires a fresh live 6-digit TOTP Authenticator code
 * - Audits the change and dispatches an immediate security alert email
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticateRequest(request, {
      requireSuperAdmin: true,
      requireAAL2: true,
    });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { supa, user: caller, accessToken } = auth;

    if (caller.email.toLowerCase() !== SOLE_SUPER_ADMIN_EMAIL) {
      return NextResponse.json(
        {
          error: "Forbidden: Only support@countercub.com holds Super Admin credentials.",
          code: "SOLE_SUPER_ADMIN_ENFORCED",
        },
        { status: 403 }
      );
    }

    if (!checkRateLimit(`sa_self_pw_change:${caller.id}`, 5, 15 * 60_000)) {
      return NextResponse.json(
        { error: "Too many password change attempts. Please wait 15 minutes." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));

    // Immutable email lock: reject any payload attempting to change email
    if (body?.email !== undefined || body?.newEmail !== undefined) {
      return NextResponse.json(
        {
          error: "Platform Super Admin email (support@countercub.com) is locked and cannot be changed.",
          code: "SUPER_ADMIN_EMAIL_IMMUTABLE",
        },
        { status: 403 }
      );
    }

    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
    const totpCode = typeof body?.totpCode === "string" ? body.totpCode : "";

    const policy = validatePasswordPolicy(newPassword, "super_admin");
    if (!policy.valid) {
      return NextResponse.json(
        { error: policy.errors[0] || "Password does not meet Super Admin security requirements." },
        { status: 400 }
      );
    }

    const clientMeta = extractClientMetadata(request);

    const totpCheck = await verifySuperAdminLiveTotp({
      userId: caller.id,
      sessionJwt: accessToken,
      totpCode,
    });
    if (!totpCheck.ok) {
      await logAuditEvent({
        businessId: null,
        actorId: caller.id,
        actorEmail: SOLE_SUPER_ADMIN_EMAIL,
        action: "SUPER_ADMIN_MFA_FAILED",
        targetType: "super_admin_password_change",
        targetId: caller.id,
        details: { reason: totpCheck.error || "Invalid step-up 2FA code" },
        ...clientMeta,
      });
      return NextResponse.json(
        {
          error: totpCheck.error || "Valid 6-digit 2FA Authenticator code is required.",
          code: "STEP_UP_MFA_REQUIRED",
        },
        { status: 403 }
      );
    }

    // Update password ONLY — email is strictly immutable
    const { error: updateErr } = await supa.auth.admin.updateUserById(caller.id, {
      password: newPassword,
    });
    if (updateErr) {
      return NextResponse.json(
        { error: updateErr.message || "Could not update Super Admin password." },
        { status: 500 }
      );
    }

    const timestampIso = new Date().toISOString();
    await logAuditEvent({
      businessId: null,
      actorId: caller.id,
      actorEmail: SOLE_SUPER_ADMIN_EMAIL,
      action: "PASSWORD_CHANGED",
      targetType: "super_admin_account",
      targetId: caller.id,
      details: {
        mfaStepUpVerified: true,
        immutableEmail: SOLE_SUPER_ADMIN_EMAIL,
      },
      ...clientMeta,
    });

    if (process.env.RESEND_API_KEY?.trim()) {
      const alertEmail = buildPasswordChangedAlertEmail({
        portalLabel: "CounterCub Command Center",
        isSuperAdmin: true,
        ipAddress: clientMeta.ipAddress,
        userAgent: clientMeta.userAgent,
        timestampIso,
      });
      await sendTransactionalEmail({
        to: SOLE_SUPER_ADMIN_EMAIL,
        subject: alertEmail.subject,
        html: alertEmail.html,
        text: alertEmail.text,
        tags: [
          { name: "category", value: "password_changed_alert" },
          { name: "role", value: "super_admin" },
        ],
      }).catch(() => {});
    }

    return NextResponse.json(
      { ok: true, message: "Super Admin password updated securely." },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch (err: unknown) {
    console.error("[SuperAdminAccountPassword] Unexpected error:", err);
    return NextResponse.json(
      { error: "Failed to update password." },
      { status: 500 }
    );
  }
}
