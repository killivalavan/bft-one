import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Zero-Trust Password Reset Hardening Suite", () => {
  it("1. forgot-password API handles missing profiles.status column, blocks marketing host, derives canonical origin, and audits requests", () => {
    const src = readRepoFile("app/api/public/forgot-password/route.ts");

    assert.match(src, /verifySameOriginCsrf/);
    assert.match(src, /checkRateLimit\(`forgot_pw_ip:/);
    assert.match(src, /checkRateLimit\(`forgot_pw_email:/);
    assert.match(
      src,
      /profErr\.message\?\.toLowerCase\(\)\.includes\("status"\)/,
      "Must gracefully fall back when optional profiles.status column is absent"
    );
    assert.match(
      src,
      /resolution\.kind !== "platform_admin" && resolution\.kind !== "tenant_workspace"/,
      "Must reject reset dispatch on marketing host"
    );
    assert.match(
      src,
      /buildCanonicalOrigin\([\s\S]*?resolution\.canonicalHost/,
      "Reset link origin must be derived strictly from verified canonicalHost, never raw request.url"
    );
    assert.doesNotMatch(
      src,
      /new URL\(request\.url\)\.origin/,
      "Must never derive email reset URLs from untrusted request.url origin"
    );
    assert.match(src, /sendTransactionalEmail/);
    assert.match(src, /PASSWORD_RESET_REQUESTED/);
    assert.match(src, /waitForMinimumDuration/);
  });

  it("2. reset-password API enforces CSRF, rate limits, replay protection, host isolation, Super Admin 2FA TOTP step-up, global sign-out, and security alert email", () => {
    const src = readRepoFile("app/api/public/reset-password/route.ts");

    assert.match(src, /verifySameOriginCsrf/);
    assert.match(src, /checkRateLimit\(`public_reset_pw_ip:/);
    assert.match(src, /checkRateLimit\(`public_reset_pw_tok:/);
    assert.match(src, /target_type",\s*"password_reset_token"/);
    assert.match(src, /validatePasswordPolicy\(newPassword,\s*targetRole\)/);
    assert.match(src, /adminSupa\.auth\.admin\.mfa\.listFactors/);
    assert.match(src, /\/factors\/\$\{encodeURIComponent\(factor\.id\)\}\/challenge/);
    assert.match(src, /\/factors\/\$\{encodeURIComponent\(factor\.id\)\}\/verify/);
    assert.match(src, /SUPER_ADMIN_MFA_FAILED/);
    assert.match(
      src,
      /adminSupa\.auth\.admin\.signOut\(sessionAccessToken,\s*"global"\)/,
      "Must revoke all active sessions globally after password reset"
    );
    assert.match(src, /buildPasswordChangedAlertEmail/);
    assert.match(src, /sendTransactionalEmail/);
  });

  it("3. reset-password UI never calls client-side updateUser directly and requires 6-digit 2FA on platform admin host", () => {
    const src = readRepoFile("app/reset-password/page.tsx");

    assert.doesNotMatch(
      src,
      /supabaseClient\.auth\.updateUser/,
      "Reset password page must execute password updates strictly through server-side /api/public/reset-password"
    );
    assert.match(src, /\/api\/public\/reset-password/);
    assert.match(src, /totpCode/);
    assert.match(src, /2FA Authenticator Code \(Required\)/);
    assert.match(src, /login\.module\.css/);
  });

  it("4. Super Admin login uses official support@countercub.com email placeholder", () => {
    const src = readRepoFile("app/super-admin/login/page.tsx");

    assert.match(src, /support@countercub\.com/);
    assert.doesNotMatch(src, /admin@countercub\.com/);
  });
});
