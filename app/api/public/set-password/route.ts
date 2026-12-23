import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { checkRateLimit, getTrustedClientIp, verifySameOriginCsrf } from "@/lib/security/csrf";
import { validatePasswordPolicy } from "@/lib/utils/passwordPolicy";
import { extractClientMetadata, logAuditEvent } from "@/lib/services/auditLogger";

export const dynamic = "force-dynamic";

function fingerprintToken(tokenHash: string): string {
  return crypto.createHash("sha256").update(tokenHash).digest("hex");
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const tokenHash = (searchParams.get("token_hash") || "").trim();
    const type = (searchParams.get("type") || "").trim();

    if (!tokenHash || type !== "recovery" || tokenHash.length < 16) {
      return NextResponse.json({ valid: false, used: false });
    }

    const adminSupa = supabaseAdmin();
    const fingerprint = fingerprintToken(tokenHash);

    const { data: existing } = await adminSupa
      .from("audit_logs")
      .select("id")
      .eq("target_type", "set_password_token")
      .eq("target_id", fingerprint)
      .limit(1)
      .maybeSingle();

    return NextResponse.json({
      valid: !existing,
      used: Boolean(existing),
    });
  } catch {
    return NextResponse.json({ valid: false, used: false });
  }
}

export async function POST(request: Request) {
  try {
    const csrfCheck = verifySameOriginCsrf(request);
    if (!csrfCheck.ok) {
      return NextResponse.json(
        { error: csrfCheck.reason || "Forbidden: Cross-origin request rejected.", code: "CSRF_ORIGIN_MISMATCH" },
        { status: 403 }
      );
    }

    const ip = getTrustedClientIp(request);
    const rate = checkRateLimit(`public_set_password:${ip}`, 10, 10 * 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const tokenHash = typeof body?.tokenHash === "string" ? body.tokenHash.trim() : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    if (!tokenHash) {
      return NextResponse.json(
        { error: "Missing or invalid password setup token." },
        { status: 400 }
      );
    }

    const policy = validatePasswordPolicy(newPassword, "admin");
    if (!policy.valid) {
      return NextResponse.json(
        { error: policy.errors[0] || "Password does not meet security requirements." },
        { status: 400 }
      );
    }

    const adminSupa = supabaseAdmin();
    const fingerprint = fingerprintToken(tokenHash);

    const { data: alreadyUsed } = await adminSupa
      .from("audit_logs")
      .select("id")
      .eq("target_type", "set_password_token")
      .eq("target_id", fingerprint)
      .limit(1)
      .maybeSingle();

    if (alreadyUsed) {
      return NextResponse.json(
        { error: "This password setup link has already been used or has expired." },
        { status: 400 }
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
      return NextResponse.json({ error: "Auth service not configured." }, { status: 500 });
    }

    // Ephemeral server-side client (no browser storage/locks) to consume the one-time token
    const tempSupa = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: otpData, error: otpErr } = await tempSupa.auth.verifyOtp({
      token_hash: tokenHash,
      type: "recovery",
    });

    if (otpErr || !otpData?.user?.id) {
      return NextResponse.json(
        { error: "This password setup link has already been used or has expired." },
        { status: 400 }
      );
    }

    const { data: targetProfile } = await adminSupa
      .from("profiles")
      .select("is_admin, is_super_admin")
      .eq("id", otpData.user.id)
      .maybeSingle();

    if (targetProfile?.is_super_admin) {
      const superPolicy = validatePasswordPolicy(newPassword, "super_admin");
      if (!superPolicy.valid) {
        return NextResponse.json(
          { error: superPolicy.errors[0] || "Password does not meet Super Admin security requirements." },
          { status: 400 }
        );
      }
    }

    const { error: updateErr } = await adminSupa.auth.admin.updateUserById(otpData.user.id, {
      password: newPassword,
      email_confirm: true,
    });

    if (updateErr) {
      return NextResponse.json(
        { error: updateErr.message || "Unable to save your password." },
        { status: 500 }
      );
    }

    // Mark newly setup Store Admins for the first-login welcome & interactive workspace demo
    if (targetProfile?.is_admin && !targetProfile?.is_super_admin) {
      try {
        await adminSupa
          .from("profiles")
          .update({
            onboarding_completed_at: null,
            onboarding_state: {
              first_login_cohort: true,
              page_tips_dismissed: false,
              seen_pages: [],
            },
          })
          .eq("id", otpData.user.id);
      } catch {
        // Non-blocking fallback when onboarding columns are not yet migrated
      }
    }

    const clientMeta = extractClientMetadata(request);
    await logAuditEvent({
      businessId: null,
      actorId: otpData.user.id,
      actorEmail: otpData.user.email || "support@countercub.com",
      action: "PASSWORD_RESET",
      targetType: "set_password_token",
      targetId: fingerprint,
      details: { flow: "store_admin_first_time_setup" },
      ...clientMeta,
    });

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to set password." },
      { status: 500 }
    );
  }
}
