import test from "node:test";
import assert from "node:assert/strict";
import { ADMIN_ONLY_ROUTE_PREFIXES, isAdminOnlyPath } from "../lib/auth/adminAccess.ts";

test("isAdminOnlyPath matches every admin-only route across Cafe, B2B, and B2C", () => {
  for (const prefix of ADMIN_ONLY_ROUTE_PREFIXES) {
    assert.equal(isAdminOnlyPath(prefix), true, `Expected ${prefix} to be admin-only`);
    assert.equal(isAdminOnlyPath(`${prefix}/subpage`), true, `Expected ${prefix}/subpage to be admin-only`);
    assert.equal(isAdminOnlyPath(`${prefix}?tab=materials`), true, `Expected ${prefix}?tab=materials to be admin-only`);
  }
});

test("isAdminOnlyPath allows staff-accessible operational routes", () => {
  const allowed = [
    "/",
    "/billing",
    "/sales",
    "/expenses",
    "/timesheet",
    "/mysalary",
    "/b2b",
    "/b2b/dispatch",
    "/b2b/payments",
    "/b2c",
    "/b2c/sell",
    "/b2c/customers",
  ];
  for (const route of allowed) {
    assert.equal(isAdminOnlyPath(route), false, `Expected ${route} to be allowed for staff`);
  }
});
