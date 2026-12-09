/**
 * Live Supabase Verification: Staff Financial Lockdown & Form Security
 * Run after applying 202612090001_staff_financial_lockdown.up.sql and
 * 202612090002_form_security_hardening.up.sql.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

function loadEnv() {
  try {
    const raw = fs.readFileSync(".env.local", "utf8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx !== -1) process.env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
    }
  } catch {}
}
loadEnv();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  console.error("Missing Supabase environment variables in .env.local");
  process.exit(1);
}

const adminSupa = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let passed = 0;
let failed = 0;
function check(ok, msg) {
  if (ok) {
    console.log(`  [PASS] ${msg}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${msg}`);
    failed++;
  }
}

async function run() {
  const suffix = `${Date.now()}`;
  const staffEmail = `lockdown-staff-${suffix}@test.local`;
  const adminEmail = `lockdown-admin-${suffix}@test.local`;
  const password = `TestPass!${suffix}`;
  let bizId = null;
  let staffId = null;
  let adminId = null;

  try {
    const { data: biz, error: bizErr } = await adminSupa
      .from("businesses")
      .insert({ name: `Lockdown Test ${suffix}`, slug: `lockdown-${suffix}`, is_active: true })
      .select("id")
      .single();
    if (bizErr) throw bizErr;
    bizId = biz.id;

    const [sRes, aRes] = await Promise.all([
      adminSupa.auth.admin.createUser({ email: staffEmail, password, email_confirm: true }),
      adminSupa.auth.admin.createUser({ email: adminEmail, password, email_confirm: true }),
    ]);
    if (sRes.error || aRes.error) throw sRes.error || aRes.error;
    staffId = sRes.data.user.id;
    adminId = aRes.data.user.id;

    await adminSupa.from("profiles").upsert([
      { id: staffId, email: staffEmail, business_id: bizId, is_admin: false, is_super_admin: false, status: "active" },
      { id: adminId, email: adminEmail, business_id: bizId, is_admin: true, is_super_admin: false, status: "active" },
    ]);

    await adminSupa.from("daily_sales").insert({
      business_id: bizId,
      sale_date: "2026-12-09",
      total_cash_cents: 10000,
      upi_amount_cents: 50000,
    });
    await adminSupa.from("b2b_products").insert({
      id: `prod-${suffix}`,
      business_id: bizId,
      name: "Test Bun",
      rate: 50,
      selling_price: 50,
      making_cost: 20,
      unit_profit: 30,
      profit_margin_pct: 60,
    });

    const staffClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
    await staffClient.auth.signInWithPassword({ email: staffEmail, password });

    const adminClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
    await adminClient.auth.signInWithPassword({ email: adminEmail, password });

    const { data: staffSales } = await staffClient.from("daily_sales").select("*").eq("business_id", bizId);
    check((staffSales || []).length === 0, "Staff cannot SELECT daily_sales");

    const { data: adminSales } = await adminClient.from("daily_sales").select("*").eq("business_id", bizId);
    check((adminSales || []).length === 1, "Admin can SELECT daily_sales");

    const { error: staffCostErr } = await staffClient.from("b2b_products").select("id, making_cost").eq("business_id", bizId);
    check(Boolean(staffCostErr), "Staff cannot SELECT b2b_products.making_cost");

    const { data: adminCostSheet, error: rpcErr } = await adminClient.rpc("get_tenant_cost_sheet", { p_kind: "b2b_products" });
    check(!rpcErr && Array.isArray(adminCostSheet) && adminCostSheet.length === 1, "Admin can read get_tenant_cost_sheet RPC");

    const { error: staffRpcErr } = await staffClient.rpc("get_tenant_cost_sheet", { p_kind: "b2b_products" });
    check(Boolean(staffRpcErr), "Staff blocked from get_tenant_cost_sheet RPC");

    const { error: staffStatusErr } = await staffClient.from("profiles").update({ status: "suspended" }).eq("id", staffId);
    check(Boolean(staffStatusErr), "Staff cannot modify profiles.status directly");

    console.log(`\nSummary: ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    if (bizId) {
      await adminSupa.from("b2b_products").delete().eq("business_id", bizId);
      await adminSupa.from("daily_sales").delete().eq("business_id", bizId);
      await adminSupa.from("profiles").delete().eq("business_id", bizId);
      await adminSupa.from("businesses").delete().eq("id", bizId);
    }
    if (staffId) await adminSupa.auth.admin.deleteUser(staffId).catch(() => {});
    if (adminId) await adminSupa.auth.admin.deleteUser(adminId).catch(() => {});
  }
}

run();
