import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Client Activity Monitor — Security, Privacy & Migration Invariants", () => {
  it("1. /api/super-admin/activity enforces Super Admin + AAL2 MFA and never exposes merchant financial columns", () => {
    const src = readRepoFile("app/api/super-admin/activity/route.ts");

    assert.match(src, /requireSuperAdmin:\s*true/);
    assert.match(src, /requireAAL2:\s*true/);

    // Must never query merchant sales/expense tables or monetary columns
    assert.doesNotMatch(src, /from\("daily_sales"\)/);
    assert.doesNotMatch(src, /from\("daily_expenses"\)/);
    assert.doesNotMatch(src, /from\("b2b_expenses"\)/);
    assert.doesNotMatch(src, /total_amount/);
    assert.doesNotMatch(src, /price_cents/);
    assert.doesNotMatch(src, /net_profit/);
  });

  it("2. /api/activity/heartbeat blocks Super Admin & Support Access impersonation and clamps deltas", () => {
    const src = readRepoFile("app/api/activity/heartbeat/route.ts");

    assert.match(src, /user\.isSuperAdmin \|\| user\.isImpersonating/);
    assert.match(src, /Math\.min\(90,/);
    assert.match(src, /record_tenant_activity_heartbeat/);
  });

  it("3. WorkspaceActivityTracker skips Super Admin and Support Access impersonation sessions", () => {
    const src = readRepoFile("components/activity/WorkspaceActivityTracker.tsx");

    assert.match(src, /!flags\?\.isSuperAdmin/);
    assert.match(src, /!impersonationSession/);
    assert.match(src, /visibilityState/);
    assert.match(src, /IDLE_CUTOFF_MS/);
  });

  it("4. paired up/down SQL migrations are transactional, pin search_path, and enforce zero-trust grants", () => {
    const upSql = readRepoFile("supabase/migrations/202612300001_client_activity_monitor.up.sql");
    const downSql = readRepoFile("supabase/migrations/202612300001_client_activity_monitor.down.sql");

    assert.ok(upSql.includes("BEGIN;") && upSql.includes("COMMIT;"));
    assert.ok(downSql.includes("BEGIN;") && downSql.includes("COMMIT;"));
    assert.match(upSql, /SECURITY DEFINER[\s\S]*SET search_path = ''/);
    assert.match(upSql, /REVOKE ALL ON public\.tenant_followups FROM PUBLIC, anon, authenticated/);
    assert.match(upSql, /REVOKE ALL ON FUNCTION public\.record_tenant_activity_heartbeat/);
    assert.match(upSql, /TENANT_ISOLATION_VIOLATION/);
  });
});
