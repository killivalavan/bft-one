import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { checkRateLimit, getTrustedClientIp, verifySameOriginCsrf } from "@/lib/security/csrf";
import { resolveRequestHostname } from "@/lib/tenant/hostnameResolver";
import { validateEmailFormat } from "@/lib/utils/passwordPolicy";
import { sendTransactionalEmail } from "@/lib/email/emailService";
import { buildPasswordResetEmail } from "@/lib/email/templates/passwordResetEmail";
import { extractClientMetadata, logAuditEvent } from "@/lib/services/auditLogger";

export const dynamic = "force-dynamic";

const MIN_RESPONSE_MS = 400;

function getAdditionalApprovedRootDomains(): string[] {
  const raw = process.env.NEXT_PUBLIC_ADDITIONAL_ROOT_DOMAINS || "";
  if (!raw.trim()) return [];
  return raw
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function buildCanonicalOrigin(
  canonicalHost: string,
  isLocalhost: boolean
): string {
  const protocol = isLocalhost ? "http" : "https";
  return `${protocol}://${canonicalHost}`;
}

async function waitForMinimumDuration(startedAt: number): Promise<void> {
  const elapsed = Date.now() - startedAt;
  const remaining = MIN_RESPONSE_MS - elapsed;
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const csrfCheck = verifySameOriginCsrf(request);
    if (!csrfCheck.ok) {
      return NextResponse.json(
        { error: csrfCheck.reason || "Forbidden: Cross-origin request rejected." },
        { status: 403 }
      );
    }

    const ip = getTrustedClientIp(request);
    const ipRate = checkRateLimit(`forgot_pw_ip:${ip}`, 5, 15 * 60_000);
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: "Too many reset requests. Please wait 15 minutes before trying again." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || !validateEmailFormat(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    const emailRate = checkRateLimit(`forgot_pw_email:${email}`, 3, 15 * 60_000);
    if (!emailRate.allowed) {
      return NextResponse.json(
        { error: "Too many reset requests for this email. Please wait 15 minutes." },
        { status: 429 }
      );
    }

    const resolution = resolveRequestHostname(request, {
      additionalApprovedRootDomains: getAdditionalApprovedRootDomains(),
    });
    if (!resolution.valid || !resolution.canonicalHost) {
      return NextResponse.json({ error: "Invalid request host." }, { status: 400 });
    }

    // Password resets are strictly scoped to platform_admin (app.countercub.com)
    // or tenant_workspace (<slug>.countercub.com) — never the public marketing host.
    if (resolution.kind !== "platform_admin" && resolution.kind !== "tenant_workspace") {
      await waitForMinimumDuration(startedAt);
      return NextResponse.json({ ok: true });
    }

    const adminSupa = supabaseAdmin();

    // Support both schemas (with or without optional profiles.status column)
    let { data: profile, error: profErr } = await adminSupa
      .from("profiles")
      .select("id, email, business_id, is_super_admin, status")
      .eq("email", email)
      .maybeSingle();

    if (profErr && profErr.message?.toLowerCase().includes("status")) {
      const fallbackRes = await adminSupa
        .from("profiles")
        .select("id, email, business_id, is_super_admin")
        .eq("email", email)
        .maybeSingle();
      profile = fallbackRes.data as typeof profile;
      profErr = fallbackRes.error;
    }

    let shouldSend = false;
    let portalLabel = "CounterCub Workspace";

    if (!profErr && profile) {
      const rawStatus = String((profile as { status?: string | null }).status || "active").toLowerCase();
      const isActiveStatus =
        rawStatus !== "suspended" && rawStatus !== "disabled" && rawStatus !== "revoked";

      if (isActiveStatus) {
        if (resolution.kind === "platform_admin") {
          if (profile.is_super_admin) {
            shouldSend = true;
            portalLabel = "CounterCub Command Center";
          }
        } else if (resolution.kind === "tenant_workspace" && resolution.tenantSlug && profile.business_id) {
          const { data: biz } = await adminSupa
            .from("businesses")
            .select("id, name, slug, is_active")
            .eq("id", profile.business_id)
            .maybeSingle();
          if (
            biz &&
            biz.is_active !== false &&
            biz.slug?.toLowerCase() === resolution.tenantSlug.toLowerCase()
          ) {
            shouldSend = true;
            portalLabel = biz.name || resolution.tenantSlug;
          }
        }
      }
    }

    // Verify user is not banned in auth.users before issuing a reset link
    if (shouldSend && profile) {
      const { data: authUserData } = await adminSupa.auth.admin.getUserById(profile.id);
      const bannedUntil = (authUserData?.user as { banned_until?: string | null } | undefined)?.banned_until;
      if (!authUserData?.user || (bannedUntil && Date.parse(bannedUntil) > Date.now())) {
        shouldSend = false;
      }
    }

    // Always return generic ok:true so callers cannot enumerate whether an email exists
    if (shouldSend && profile) {
      const canonicalOrigin = buildCanonicalOrigin(
        resolution.canonicalHost,
        resolution.isLocalhost
      );
      const baseResetUrl = `${canonicalOrigin}/reset-password`;
      const clientMeta = extractClientMetadata(request);
      const timestampIso = new Date().toISOString();

      let dispatchedViaResend = false;

      if (process.env.RESEND_API_KEY?.trim()) {
        const { data: linkData, error: linkErr } = await adminSupa.auth.admin.generateLink({
          type: "recovery",
          email,
          options: { redirectTo: baseResetUrl },
        });
        const hashedToken = linkData?.properties?.hashed_token;
        if (!linkErr && hashedToken) {
          const resetUrl = `${baseResetUrl}?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`;
          const emailPayload = buildPasswordResetEmail({
            resetUrl,
            portalLabel,
            isSuperAdmin: Boolean(profile.is_super_admin),
            ipAddress: clientMeta.ipAddress || ip,
            userAgent: clientMeta.userAgent,
            timestampIso,
          });

          const sendRes = await sendTransactionalEmail({
            to: email,
            subject: emailPayload.subject,
            html: emailPayload.html,
            text: emailPayload.text,
            tags: [
              { name: "category", value: "password_reset" },
              { name: "role", value: profile.is_super_admin ? "super_admin" : "tenant_user" },
            ],
          });

          dispatchedViaResend = sendRes.ok;
          if (!sendRes.ok) {
            console.error("[ForgotPassword] Resend dispatch failed:", sendRes.error);
          }
        } else {
          console.error("[ForgotPassword] generateLink failed:", linkErr?.message || "Missing hashed_token");
        }
      }

      // Fallback to Supabase built-in recovery mailer only when Resend is unconfigured or unavailable
      if (!dispatchedViaResend) {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (url && anonKey) {
          const anonSupa = createClient(url, anonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          await anonSupa.auth.resetPasswordForEmail(email, {
            redirectTo: baseResetUrl,
          });
        }
      }

      await logAuditEvent({
        businessId: profile.business_id || null,
        actorId: profile.id,
        actorEmail: email,
        action: "PASSWORD_RESET_REQUESTED",
        targetType: profile.is_super_admin ? "super_admin_account" : "user_account",
        targetId: profile.id,
        details: {
          hostKind: resolution.kind,
          canonicalHost: resolution.canonicalHost,
          transport: dispatchedViaResend ? "resend" : "supabase_fallback",
          mfaRequired: Boolean(profile.is_super_admin),
        },
        ipAddress: clientMeta.ipAddress || ip,
        userAgent: clientMeta.userAgent,
      });
    }

    await waitForMinimumDuration(startedAt);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    console.error("[ForgotPassword] Unexpected error:", err);
    return NextResponse.json(
      { error: "Unable to process password reset request. Please try again later." },
      { status: 500 }
    );
  }
}
