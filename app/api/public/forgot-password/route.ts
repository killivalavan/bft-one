import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { checkRateLimit, getTrustedClientIp, verifySameOriginCsrf } from "@/lib/security/csrf";
import { resolveRequestHostname } from "@/lib/tenant/hostnameResolver";
import { validateEmailFormat } from "@/lib/utils/passwordPolicy";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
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

    const resolution = resolveRequestHostname(request);
    if (!resolution.valid) {
      return NextResponse.json({ error: "Invalid request host." }, { status: 400 });
    }

    const adminSupa = supabaseAdmin();
    const { data: profile } = await adminSupa
      .from("profiles")
      .select("id, email, business_id, is_super_admin, status")
      .eq("email", email)
      .maybeSingle();

    let shouldSend = false;
    if (profile && String(profile.status || "active").toLowerCase() === "active") {
      if (resolution.kind === "platform_admin") {
        shouldSend = Boolean(profile.is_super_admin);
      } else if (resolution.kind === "tenant_workspace" && resolution.tenantSlug && profile.business_id) {
        const { data: biz } = await adminSupa
          .from("businesses")
          .select("id, slug, is_active")
          .eq("id", profile.business_id)
          .maybeSingle();
        if (
          biz &&
          biz.is_active !== false &&
          biz.slug?.toLowerCase() === resolution.tenantSlug.toLowerCase()
        ) {
          shouldSend = true;
        }
      } else if (resolution.kind === "marketing") {
        shouldSend = true;
      }
    }

    // Always return generic ok:true so callers cannot enumerate whether an email exists
    if (shouldSend) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (url && anonKey) {
        const origin = new URL(request.url).origin;
        const anonSupa = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        await anonSupa.auth.resetPasswordForEmail(email, {
          redirectTo: `${origin}/reset-password`,
        });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process password reset." },
      { status: 500 }
    );
  }
}
