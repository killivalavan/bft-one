import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { verifySameOriginCsrf } from "../../lib/security/csrf.ts";
import { computeB2BPaymentAllocations } from "../../lib/utils/bakerUtils.ts";
import { persistUpdatedMaterials } from "../../lib/services/serverChannelInventory.ts";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("CSRF blocks cookie-authenticated mutating requests without Origin or Referer", () => {
  const req = new Request("https://shop-a.countercub.com/api/b2b/payments", {
    method: "POST",
    headers: {
      host: "shop-a.countercub.com",
      cookie: "sb-access-token=abc",
    },
  });
  const res = verifySameOriginCsrf(req);
  assert.equal(res.ok, false);
  assert.match(res.reason || "", /Origin or Referer/i);
});

test("CSRF allows Bearer-authenticated mutating calls without Origin or Referer", () => {
  const req = new Request("https://shop-a.countercub.com/api/b2b/payments", {
    method: "POST",
    headers: {
      host: "shop-a.countercub.com",
      authorization: "Bearer test-jwt",
    },
  });
  assert.equal(verifySameOriginCsrf(req).ok, true);
});

test("Auth, tickets, clients, payments, and CSP hardening checks", () => {
  const serverAuthSrc = readRepoFile("lib/auth/serverAuth.ts");
  assert.match(serverAuthSrc, /status/);
  assert.match(serverAuthSrc, /ACCOUNT_SUSPENDED/);

  const ticketsSrc = readRepoFile("app/api/support/tickets/route.ts");
  assert.match(ticketsSrc, /GET[\s\S]*authenticateRequest\(request,\s*\{\s*requireAdmin:\s*true\s*\}\)/);

  const clientsSrc = readRepoFile("app/api/b2b/clients/route.ts");
  assert.match(clientsSrc, /PUT[\s\S]*authenticateRequest\(req,\s*\{\s*requireAdmin:\s*true\s*\}\)/);
  assert.match(clientsSrc, /Only store administrators can bulk-sync clients/);

  const paymentsSrc = readRepoFile("app/api/b2b/payments/route.ts");
  assert.match(paymentsSrc, /A valid non-zero payment amount is required/);
  assert.doesNotMatch(paymentsSrc, /body\.updatedInvoices/);

  const nextCfgSrc = readRepoFile("next.config.ts");
  assert.doesNotMatch(nextCfgSrc, /api\.qrserver\.com/);
  assert.match(nextCfgSrc, /NODE_ENV !== "production"/);

  const b2cDelSrc = readRepoFile("app/api/b2c/deliveries/route.ts");
  assert.match(b2cDelSrc, /Walk-in sales must be paid via Cash or UPI/);
  assert.match(b2cDelSrc, /positive quantity and non-negative rate/);

  const b2bDispSrc = readRepoFile("app/api/b2b/dispatches/route.ts");
  assert.match(b2bDispSrc, /Dispatches must include between 1 and 200 line items/);
  assert.match(b2bDispSrc, /Paid amount cannot be negative/);

  const chgPwSrc = readRepoFile("app/api/user/change-password/route.ts");
  assert.match(chgPwSrc, /requireSuperAdmin:\s*true/);
  assert.match(chgPwSrc, /chg_pw:/);

  const mktPrefSrc = readRepoFile("app/api/marketing/preferences/route.ts");
  assert.match(mktPrefSrc, /verifySameOriginCsrf/);
  assert.match(mktPrefSrc, /mkt_pref:/);

  const forgotPwSrc = readRepoFile("app/api/public/forgot-password/route.ts");
  assert.match(forgotPwSrc, /verifySameOriginCsrf/);
  assert.match(forgotPwSrc, /forgot_pw_ip:/);

  const formMigSrc = readRepoFile("supabase/migrations/202612090002_form_security_hardening.up.sql");
  assert.match(formMigSrc, /daily_expenses_update_admin/);
  assert.match(formMigSrc, /orders_delete_admin/);
  assert.match(formMigSrc, /external_contacts_delete_admin/);
  assert.match(formMigSrc, /is_super_admin\(\)[\s\S]*'aal'[\s\S]*'aal2'/);

  const impSrc = readRepoFile("app/api/super-admin/impersonation/route.ts");
  assert.match(impSrc, /PATCH[\s\S]*requireAAL2:\s*true/);
});

test("computeB2BPaymentAllocations caps slip deductions by payment amount", () => {
  const slips = [
    { id: "s1", slip_number: "SLIP-1", client_name: "Cafe A", total_amount: 500, paid_amount: 0, balance_due: 500 },
    { id: "s2", slip_number: "SLIP-2", client_name: "Cafe A", total_amount: 400, paid_amount: 0, balance_due: 400 },
  ];
  const allocs = computeB2BPaymentAllocations({ slips, amount: 650, clientName: "Cafe A" });
  assert.equal(allocs.length, 2);
  assert.equal(allocs[0].amount, 500);
  assert.equal(allocs[1].amount, 150);
  const totalApplied = allocs.reduce((sum, a) => sum + a.amount, 0);
  assert.equal(totalApplied, 650);
});

test("persistUpdatedMaterials updates current_stock without overwriting cost_per_unit", async () => {
  const updatedPayloads = [];
  const fakeSupa = {
    from() {
      return {
        update(payload) {
          updatedPayloads.push(payload);
          return { eq() { return this; } };
        },
      };
    },
  };
  await persistUpdatedMaterials({
    supa: fakeSupa,
    businessId: "biz-1",
    channel: "b2b",
    snapshot: {
      enabled: true,
      source: "relational_tables",
      materials: [],
      recipes: [],
      wasteLogs: [],
      enabledModules: {},
    },
    updatedMaterials: [
      {
        id: "m1",
        channel: "b2b",
        name: "Flour",
        kind: "ingredient",
        unit: "kg",
        cost_per_unit: 0,
        current_stock: 8,
        low_stock_level: 5,
        is_active: true,
      },
    ],
    changedIds: ["m1"],
  });
  assert.equal(updatedPayloads.length, 1);
  assert.equal(updatedPayloads[0].current_stock, 8);
  assert.equal("cost_per_unit" in updatedPayloads[0], false);
});
