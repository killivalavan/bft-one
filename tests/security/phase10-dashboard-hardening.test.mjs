import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getTrustedClientIp } from "../../lib/security/csrf.ts";
import { sanitizeCsvCell } from "../../lib/utils/csv.ts";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Phase 10 Security Suite — Dashboard, RLS, API RBAC, SSRF, Rate-Limit & UI Hardening", () => {
  it("1. verifies migration 202611290001 up/down exist, are transactional, and pin search_path", () => {
    const upSql = readRepoFile("supabase/migrations/202611290001_dashboard_security_hardening.up.sql");
    const downSql = readRepoFile("supabase/migrations/202611290001_dashboard_security_hardening.down.sql");

    assert.ok(upSql.includes("BEGIN;") && upSql.includes("COMMIT;"));
    assert.ok(downSql.includes("BEGIN;") && downSql.includes("COMMIT;"));
    assert.match(upSql, /CREATE TRIGGER trg_enforce_business_update_invariants/);
    assert.match(upSql, /SET search_path = ''/);
    assert.match(upSql, /CREATE POLICY "profiles_select_same_tenant"[\s\S]*is_current_tenant_admin\(\)/);
    assert.match(upSql, /CREATE POLICY "timesheets_insert_tenant"[\s\S]*work_date >= \(CURRENT_DATE - 2\)/);
    assert.match(upSql, /'salary_entries', 'salary_settlements'/);
    assert.match(upSql, /products_insert_tenant/);
    assert.match(upSql, /expense_price_list_insert_tenant/);
  });

  it("2. verifies getTrustedClientIp ignores spoofed leftmost X-Forwarded-For values", () => {
    const req1 = new Request("https://shop.countercub.com/api/public/login", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 198.51.100.42",
        "x-vercel-forwarded-for": "203.0.113.9",
      },
    });
    assert.equal(getTrustedClientIp(req1), "203.0.113.9");

    const req2 = new Request("https://shop.countercub.com/api/public/login", {
      headers: {
        "x-forwarded-for": "10.0.0.1, 198.51.100.77",
      },
    });
    assert.equal(getTrustedClientIp(req2), "198.51.100.77");
  });

  it("3. verifies serverAuth gates isSuperAdmin on AAL2 and uses getTrustedClientIp", () => {
    const src = readRepoFile("lib/auth/serverAuth.ts");
    assert.match(src, /const ip = getTrustedClientIp\(request\);/);
    assert.match(src, /isSuperAdmin: Boolean\(isSuperAdmin && aal === "aal2"\)/);
  });

  it("4. verifies RBAC options across orders, smart-import, inventory, B2B/B2C, and invoices routes", () => {
    assert.match(
      readRepoFile("app/api/orders/cancel/route.ts"),
      /authenticateRequest\(req,\s*\{\s*requiredPermission:\s*"orders:cancel"\s*\}\)/
    );

    for (const rel of [
      "app/api/smart-import/analyze/route.ts",
      "app/api/smart-import/execute/route.ts",
      "app/api/smart-import/history/route.ts",
      "app/api/smart-import/rollback/route.ts",
    ]) {
      assert.match(
        readRepoFile(rel),
        /authenticateRequest\(req,\s*\{\s*requiredPermission:\s*"imports:manage"\s*\}\)/,
        `${rel} must enforce imports:manage`
      );
    }

    for (const rel of [
      "app/api/inventory/adjust/route.ts",
      "app/api/inventory/audit/route.ts",
      "app/api/inventory/items/route.ts",
      "app/api/inventory/purchase-orders/route.ts",
      "app/api/inventory/recipes/route.ts",
      "app/api/inventory/suppliers/route.ts",
      "app/api/inventory/waste/route.ts",
    ]) {
      assert.match(
        readRepoFile(rel),
        /authenticateRequest\(req,\s*\{\s*requiredPermission:\s*"inventory:write"\s*\}\)/,
        `${rel} must enforce inventory:write on mutating handlers`
      );
    }

    assert.match(
      readRepoFile("app/api/b2c/products/route.ts"),
      /authenticateRequest\(req,\s*\{\s*requireAdmin:\s*true\s*\}\)/
    );
    assert.match(
      readRepoFile("app/api/b2b/products/route.ts"),
      /authenticateRequest\(req,\s*\{\s*requireAdmin:\s*true\s*\}\)/
    );
    assert.match(
      readRepoFile("app/api/b2c/customers/route.ts"),
      /DELETE[\s\S]*authenticateRequest\(req,\s*\{\s*requireAdmin:\s*true\s*\}\)/
    );
    assert.match(
      readRepoFile("app/api/b2b/clients/route.ts"),
      /DELETE[\s\S]*authenticateRequest\(req,\s*\{\s*requireAdmin:\s*true\s*\}\)/
    );
    assert.match(
      readRepoFile("app/api/b2b/expenses/route.ts"),
      /DELETE[\s\S]*authenticateRequest\(req,\s*\{\s*requireAdmin:\s*true\s*\}\)/
    );
    assert.match(
      readRepoFile("app/api/invoices/route.ts"),
      /DELETE[\s\S]*authenticateRequest\(req,\s*\{\s*requireAdmin:\s*true\s*\}\)/
    );
  });

  it("5. verifies SSRF manual redirect validation, asset URL validation, and public/me hardening", () => {
    const mapsSrc = readRepoFile("app/api/business/resolve-maps-url/route.ts");
    assert.match(mapsSrc, /redirect:\s*"manual"/);
    assert.match(mapsSrc, /isSafeGoogleMapsUrl\(nextUrl\)/);

    const storeSrc = readRepoFile("components/admin/StoreSettings.tsx");
    assert.match(storeSrc, /const headers = await getAuthHeaders\(\);[\s\S]*\/api\/business\/resolve-maps-url/);

    const profileApiSrc = readRepoFile("app/api/business/profile/route.ts");
    assert.match(profileApiSrc, /function sanitizeAssetUrl/);
    assert.match(profileApiSrc, /Math\.min\(5000,\s*Math\.max\(25/);

    const meSrc = readRepoFile("app/api/user/me/route.ts");
    assert.match(meSrc, /rawAccountStatus === "suspended"/);
    assert.match(meSrc, /delete rawMods\._b2b_data/);

    const setPwSrc = readRepoFile("app/api/public/set-password/route.ts");
    assert.match(setPwSrc, /verifySameOriginCsrf\(request\)/);
    assert.match(setPwSrc, /validatePasswordPolicy\(newPassword,\s*"super_admin"\)/);
    assert.doesNotMatch(setPwSrc, /return NextResponse\.json\(\{\s*valid:\s*true,\s*used:\s*false\s*\}\)/);
  });

  it("6. verifies UI admin route protection, removal of email admin heuristics, sandboxed preview, and CSV formula sanitization", () => {
    const layoutSrc = readRepoFile("app/(protected)/layout.tsx");
    assert.match(layoutSrc, /\/b2b\/users/);
    assert.match(layoutSrc, /\/b2b\/store/);
    assert.match(layoutSrc, /\/smart-import/);

    const sidebarSrc = readRepoFile("components/admin-dashboard/AdminSidebar.tsx");
    assert.doesNotMatch(sidebarSrc, /includes\("admin"\)/);

    const presentSrc = readRepoFile("components/timesheet/PresentStaffModal.tsx");
    assert.doesNotMatch(presentSrc, /includes\("admin"\)/);

    const alertsSrc = readRepoFile("components/super-admin/SubscriptionAlertsPanel.tsx");
    assert.doesNotMatch(alertsSrc, /dangerouslySetInnerHTML/);
    assert.match(alertsSrc, /sandbox=""/);

    assert.equal(sanitizeCsvCell("=CMD('calc')"), "'=CMD('calc')");
    assert.equal(sanitizeCsvCell("  +1+1"), "'  +1+1");
    assert.equal(sanitizeCsvCell("-100"), "'-100");
    assert.equal(sanitizeCsvCell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
    assert.equal(sanitizeCsvCell("Normal, Store"), '"Normal, Store"');
  });
});
