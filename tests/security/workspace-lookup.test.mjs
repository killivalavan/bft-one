import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { evaluateWildcardTenantRoute } from "../../lib/tenant/wildcardRouter.ts";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function runRoute(urlStr, headersObj = {}, options = { allowLocalhost: false }) {
  const url = new URL(urlStr);
  const headers = new Headers({
    host: url.host,
    ...headersObj,
  });
  return evaluateWildcardTenantRoute({
    url,
    headers,
    options,
  });
}

describe("Landing Page Workspace Subdomain Validation", () => {
  it("allows /api/public/workspace-lookup on marketing hosts (countercub.com & www.countercub.com)", () => {
    for (const host of ["countercub.com", "www.countercub.com"]) {
      const res = runRoute(`https://${host}/api/public/workspace-lookup`, {
        host,
      });
      assert.equal(res.action, "next");
      assert.equal(res.status, 200);
      assert.equal(res.responseHeaders["x-verified-host-kind"], "marketing");
    }
  });

  it("enforces marketing host, CSRF same-origin, rate limiting, slug validation, and minimal column selection in workspace-lookup API", () => {
    const src = readRepoFile("app/api/public/workspace-lookup/route.ts");

    assert.match(src, /resolveRequestHostname\(request\)/);
    assert.match(src, /hostResolution\.kind !== "marketing"/);
    assert.match(src, /verifySameOriginCsrf\(request\)/);
    assert.match(src, /checkRateLimit\(\s*`workspace_lookup_\$\{ip\}`/);
    assert.match(src, /!rateLimit\.allowed/);
    assert.match(src, /validateTenantSlug\(/);
    assert.match(src, /\.select\("slug, is_active"\)/);
    assert.match(src, /TENANT_NOT_FOUND/);
    assert.match(src, /TENANT_RETIRED/);
    assert.match(src, /TENANT_SUSPENDED/);
    assert.doesNotMatch(src, /enabled_modules/);
    assert.doesNotMatch(src, /logo_url/);
    assert.doesNotMatch(src, /plan_type/);
  });

  it("verifies store availability via /api/public/workspace-lookup before redirecting in CounterCubLandingPage", () => {
    const src = readRepoFile("components/marketing/CounterCubLandingPage.tsx");

    const lookupIdx = src.indexOf('fetch("/api/public/workspace-lookup"');
    const redirectIdx = src.indexOf('window.location.assign(getTenantUrl(data.slug, "/login"))');

    assert.ok(lookupIdx > -1, "Expected landing page to call /api/public/workspace-lookup");
    assert.ok(redirectIdx > -1, "Expected landing page to redirect using verified data.slug");
    assert.ok(lookupIdx < redirectIdx, "Lookup must happen before redirecting");
    assert.doesNotMatch(
      src,
      /window\.location\.assign\(getTenantUrl\(check\.normalizedSlug/,
      "Must not redirect directly from unverified client slug"
    );
  });
});
