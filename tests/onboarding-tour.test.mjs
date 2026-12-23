import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

function extractNavIdsFromSection(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  const end = src.indexOf(endMarker, start);
  assert.ok(start !== -1 && end !== -1, `Could not find section ${startMarker} .. ${endMarker}`);
  const section = src.slice(start, end);
  const matches = [...section.matchAll(/id:\s*"([^"]+)"/g)];
  return matches.map((m) => m[1]);
}

describe("First-Login Store Admin Welcome & Interactive Workspace Demo", () => {
  it("1. covers every Store Admin sidebar entry across Cafe POS, B2B Supply, and B2C Delivery in tourCatalog.ts", () => {
    const sidebarSrc = readRepoFile("components/admin-dashboard/AdminSidebar.tsx");
    const catalogSrc = readRepoFile("lib/onboarding/tourCatalog.ts");

    const cafeIds = extractNavIdsFromSection(
      sidebarSrc,
      "const navItems: NavItemConfig[] = [",
      "const bakerNavItems: NavItemConfig[] = ["
    ).filter((id) => id !== "salary"); // salary is staff-only (!isAdmin)

    const b2bIds = extractNavIdsFromSection(
      sidebarSrc,
      "const bakerNavItems: NavItemConfig[] = [",
      "const b2cNavItems: NavItemConfig[] = ["
    );

    const b2cIds = extractNavIdsFromSection(
      sidebarSrc,
      "const b2cNavItems: NavItemConfig[] = [",
      "// Resolve active mode cleanly"
    );

    const missing = [];
    for (const id of [...cafeIds, ...b2bIds, ...b2cIds]) {
      if (!catalogSrc.includes(`navId: "${id}"`)) {
        missing.push(id);
      }
    }

    assert.deepEqual(missing, [], `Missing tour catalog entries for nav IDs: ${missing.join(", ")}`);
    assert.match(catalogSrc, /navId:\s*"__mode_switcher__"/);
    assert.match(catalogSrc, /navId:\s*"profile"/);
  });

  it("2. migration pair adds onboarding columns, backfills existing profiles, and cleanly rolls back", () => {
    const upSql = readRepoFile(
      "supabase/migrations/202612230002_store_admin_onboarding_tour.up.sql"
    );
    const downSql = readRepoFile(
      "supabase/migrations/202612230002_store_admin_onboarding_tour.down.sql"
    );

    assert.match(upSql, /ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ DEFAULT NULL/);
    assert.match(upSql, /ADD COLUMN IF NOT EXISTS onboarding_state JSONB NOT NULL DEFAULT '\{\}'::jsonb/);
    assert.match(upSql, /UPDATE public\.profiles\s+SET onboarding_completed_at = NOW\(\)\s+WHERE onboarding_completed_at IS NULL/);

    assert.match(downSql, /DROP COLUMN IF EXISTS onboarding_state/);
    assert.match(downSql, /DROP COLUMN IF EXISTS onboarding_completed_at/);
  });

  it("3. /api/user/onboarding enforces CSRF, auth, Store Admin check, and user-self scoping", () => {
    const apiSrc = readRepoFile("app/api/user/onboarding/route.ts");

    assert.match(apiSrc, /verifySameOriginCsrf\(request\)/);
    assert.match(apiSrc, /authenticateRequest\(request\)/);
    assert.match(apiSrc, /if \(!caller\.isAdmin \|\| caller\.isSuperAdmin\)/);
    assert.match(apiSrc, /\.eq\("id",\s*caller\.id\)/);
    assert.match(apiSrc, /checkRateLimit\(`onboarding:\$\{caller\.id\}`/);
  });

  it("4. newly onboarded Store Admins and first-time password setups initialize fresh onboarding state", () => {
    const bizApiSrc = readRepoFile("app/api/super-admin/businesses/route.ts");
    const setPwSrc = readRepoFile("app/api/public/set-password/route.ts");
    const meSrc = readRepoFile("app/api/user/me/route.ts");

    assert.match(bizApiSrc, /onboarding_completed_at:\s*null/);
    assert.match(bizApiSrc, /first_login_cohort:\s*true/);
    assert.match(setPwSrc, /onboarding_completed_at:\s*null/);
    assert.match(setPwSrc, /first_login_cohort:\s*true/);
    assert.match(meSrc, /onboarding_completed_at/);
    assert.match(meSrc, /onboarding_state/);
    assert.match(meSrc, /onboarding,/);
  });

  it("5. AppShell and AdminSidebar wire tour anchors, replay controls, and impersonation guard", () => {
    const appShellSrc = readRepoFile("components/layout/AppShell.tsx");
    const sidebarSrc = readRepoFile("components/admin-dashboard/AdminSidebar.tsx");
    const contextSrc = readRepoFile("components/onboarding/OnboardingTourContext.tsx");

    assert.match(appShellSrc, /OnboardingTourProvider/);
    assert.match(appShellSrc, /ClientWelcomeModal/);
    assert.match(appShellSrc, /SidebarSpotlightTour/);
    assert.match(appShellSrc, /PageFirstVisitBanner/);

    assert.match(sidebarSrc, /data-tour-nav-id=/);
    assert.match(sidebarSrc, /data-tour-mode-switcher=/);
    assert.match(sidebarSrc, /Replay Workspace Tour/);
    assert.doesNotMatch(sidebarSrc, /includes\("admin"\)/);

    assert.match(contextSrc, /!impersonationSession/);
    assert.match(contextSrc, /bootSplashDone/);
  });
});
