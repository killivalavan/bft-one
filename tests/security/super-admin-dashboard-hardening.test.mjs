import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Super Admin Command Center — Privacy, Shimmer, Sole Identity & Step-Up 2FA Hardening", () => {
  it("1. enforces support@countercub.com as sole immutable Super Admin across serverAuth, user/me, bootstrap CLI, and SQL trigger migration", () => {
    const serverAuthSrc = readRepoFile("lib/auth/serverAuth.ts");
    assert.match(serverAuthSrc, /export const SOLE_SUPER_ADMIN_EMAIL = "support@countercub\.com"/);
    assert.match(serverAuthSrc, /userEmail\.toLowerCase\(\) === SOLE_SUPER_ADMIN_EMAIL/);
    assert.match(serverAuthSrc, /SUPER_ADMIN_HOST_REQUIRED/);

    const meSrc = readRepoFile("app/api/user/me/route.ts");
    assert.match(meSrc, /SOLE_SUPER_ADMIN_EMAIL/);

    const bootstrapSrc = readRepoFile("scripts/bootstrap-super-admin.mjs");
    assert.match(bootstrapSrc, /SOLE_SUPER_ADMIN_EMAIL = "support@countercub\.com"/);
    assert.match(bootstrapSrc, /if \(email !== SOLE_SUPER_ADMIN_EMAIL\)/);

    const migUp = readRepoFile("supabase/migrations/202612220001_lock_sole_super_admin_email.up.sql");
    assert.match(migUp, /SUPER_ADMIN_EMAIL_IMMUTABLE/);
    assert.match(migUp, /SOLE_SUPER_ADMIN_ENFORCED/);
    assert.match(migUp, /SUPER_ADMIN_DELETE_BLOCKED/);
    assert.match(migUp, /SUPER_ADMIN_DEMOTE_BLOCKED/);
  });

  it("2. strips private tenant blobs and merchant sales/expenses/profits from GET /api/super-admin/businesses", () => {
    const bizApiSrc = readRepoFile("app/api/super-admin/businesses/route.ts");

    assert.match(bizApiSrc, /delete mods\._b2b_data/);
    assert.match(bizApiSrc, /delete mods\._b2b_clients/);
    assert.match(bizApiSrc, /delete mods\._b2c_data/);
    assert.match(bizApiSrc, /delete mods\._b2c_clients/);
    assert.match(bizApiSrc, /delete mods\._invoices/);
    assert.match(bizApiSrc, /delete mods\._smart_imports/);

    // GET handler must not aggregate or expose tenant daily_sales / daily_expenses / get_platform_business_metrics
    const getSection = bizApiSrc.slice(
      bizApiSrc.indexOf("export async function GET"),
      bizApiSrc.indexOf("export async function POST")
    );
    assert.doesNotMatch(getSection, /from\("daily_sales"\)/);
    assert.doesNotMatch(getSection, /from\("daily_expenses"\)/);
    assert.doesNotMatch(getSection, /get_platform_business_metrics/);
    assert.doesNotMatch(getSection, /total_sales:/);
    assert.doesNotMatch(getSection, /net_profit:/);
  });

  it("3. requires live 6-digit TOTP step-up on store deletion, tenant admin password reset, and Super Admin self password change (with immutable email lock)", () => {
    const bizApiSrc = readRepoFile("app/api/super-admin/businesses/route.ts");
    const delSection = bizApiSrc.slice(bizApiSrc.indexOf("export async function DELETE"));
    assert.match(delSection, /verifySuperAdminLiveTotp/);
    assert.match(delSection, /confirmName/);
    assert.match(delSection, /STEP_UP_MFA_REQUIRED/);

    const resetTenantPwSrc = readRepoFile("app/api/super-admin/reset-password/route.ts");
    assert.match(resetTenantPwSrc, /verifySuperAdminLiveTotp/);
    assert.match(resetTenantPwSrc, /STEP_UP_MFA_REQUIRED/);

    const selfPwSrc = readRepoFile("app/api/super-admin/account/password/route.ts");
    assert.match(selfPwSrc, /requireSuperAdmin:\s*true/);
    assert.match(selfPwSrc, /requireAAL2:\s*true/);
    assert.match(selfPwSrc, /SUPER_ADMIN_EMAIL_IMMUTABLE/);
    assert.match(selfPwSrc, /verifySuperAdminLiveTotp/);
    assert.match(selfPwSrc, /buildPasswordChangedAlertEmail/);
  });

  it("4. Super Admin UI renders shimmer skeletons, masks PII by default, auto-locks after 15m idle, and removes direct client DB/password bypasses", () => {
    const pageSrc = readRepoFile("app/(protected)/super-admin/page.tsx");

    assert.match(pageSrc, /KpiStripShimmer/);
    assert.match(pageSrc, /StoreTableShimmer/);
    assert.match(pageSrc, /StoreCardsShimmer/);
    assert.match(pageSrc, /TopRefreshShimmerBar/);
    assert.match(pageSrc, /maskEmailAddress/);
    assert.match(pageSrc, /IDLE_LOCK_MS = 15 \* 60 \* 1000/);
    assert.match(pageSrc, /\/api\/super-admin\/account\/password/);
    assert.match(pageSrc, /Immutable · Locked/);

    assert.doesNotMatch(pageSrc, /supabaseClient\.auth\.updateUser/);
    assert.doesNotMatch(pageSrc, /supabaseClient\.from\("daily_sales"\)/);
    assert.doesNotMatch(pageSrc, /supabaseClient\.from\("daily_expenses"\)/);
    assert.doesNotMatch(pageSrc, /Gross Platform Sales/);
    assert.doesNotMatch(pageSrc, /Net Platform Margin/);

    const navbarSrc = readRepoFile("components/Navbar.tsx");
    assert.doesNotMatch(navbarSrc, /includes\("admin"\)/);
  });
});
