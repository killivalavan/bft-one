import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildFollowupWhatsAppMessage,
  classifyFeatureArea,
  evaluateClientEngagementHealth,
  formatActiveDuration,
  formatRelativeActivityTime,
} from "../../lib/services/clientActivityEngine.ts";

describe("Client Activity & Churn-Risk Engine", () => {
  const NOW = Date.parse("2026-12-30T12:00:00.000Z");
  const daysAgoIso = (days) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

  it("classifies POS, B2B, and B2C routes into clean feature areas", () => {
    assert.equal(classifyFeatureArea("/"), "dashboard");
    assert.equal(classifyFeatureArea("/billing"), "pos_billing");
    assert.equal(classifyFeatureArea("/b2b/dispatch"), "b2b_dispatch");
    assert.equal(classifyFeatureArea("/b2b/payments"), "b2b_ledgers");
    assert.equal(classifyFeatureArea("/b2c"), "b2c_route");
    assert.equal(classifyFeatureArea("/b2c/products"), "products_inventory");
    assert.equal(classifyFeatureArea("/products?tab=materials"), "products_inventory");
    assert.equal(classifyFeatureArea("/b2b/reports"), "finance_reports");
    assert.equal(classifyFeatureArea("/admin/users"), "team_staff");
    assert.equal(classifyFeatureArea("/admin/store"), "workspace_settings");
  });

  it("formats active screen durations cleanly", () => {
    assert.equal(formatActiveDuration(0), "0m");
    assert.equal(formatActiveDuration(25), "< 1m");
    assert.equal(formatActiveDuration(180), "3m");
    assert.equal(formatActiveDuration(3600), "1h");
    assert.equal(formatActiveDuration(5400), "1h 30m");
  });

  it("formats relative activity timestamps", () => {
    assert.equal(formatRelativeActivityTime(null, NOW), "Never");
    assert.equal(formatRelativeActivityTime(new Date(NOW - 30_000).toISOString(), NOW), "Just now");
    assert.equal(formatRelativeActivityTime(daysAgoIso(1), NOW), "Yesterday");
    assert.equal(formatRelativeActivityTime(daysAgoIso(5), NOW), "5d ago");
  });

  it("flags Free-plan workspace that never logged in as never_used with high risk", () => {
    const res = evaluateClientEngagementHealth({
      planType: "free",
      primaryMode: "pos",
      createdAt: daysAgoIso(4),
      lastSeenAt: null,
      lastActionAt: null,
      activeSecondsToday: 0,
      activeSeconds7d: 0,
      activeSecondsPrior7d: 0,
      activeSeconds30d: 0,
      activeDays30d: 0,
      sessions30d: 0,
      actions7d: 0,
      actions30d: 0,
      actionsTotal: 0,
      productsCount: 0,
      customersCount: 0,
      staffCount: 0,
      completedOnboarding: false,
      hasSignedIn: false,
      nowMs: NOW,
    });

    assert.equal(res.healthStatus, "never_used");
    assert.equal(res.needsFollowup, true);
    assert.ok(res.churnRiskScore >= 85);
    assert.equal(res.adoptionScore, 0);
  });

  it("flags logged-in client with screen time but zero real transactions as browsing_only", () => {
    const res = evaluateClientEngagementHealth({
      planType: "free",
      primaryMode: "b2b",
      createdAt: daysAgoIso(3),
      lastSeenAt: daysAgoIso(1),
      lastActionAt: null,
      activeSecondsToday: 0,
      activeSeconds7d: 480,
      activeSecondsPrior7d: 0,
      activeSeconds30d: 480,
      activeDays30d: 2,
      sessions30d: 2,
      actions7d: 0,
      actions30d: 0,
      actionsTotal: 0,
      productsCount: 3,
      customersCount: 0,
      staffCount: 0,
      completedOnboarding: true,
      hasSignedIn: true,
      nowMs: NOW,
    });

    assert.equal(res.healthStatus, "browsing_only");
    assert.equal(res.needsFollowup, true);
    assert.equal(res.adoptionMilestones.signedIn, true);
    assert.equal(res.adoptionMilestones.addedCatalog, true);
    assert.equal(res.adoptionMilestones.recordedFirstTransaction, false);
    assert.match(res.reasonSummary, /0 dispatches/);
  });

  it("flags previously active workspace with 9 days inactivity as at_risk", () => {
    const res = evaluateClientEngagementHealth({
      planType: "pro",
      primaryMode: "pos",
      createdAt: daysAgoIso(40),
      lastSeenAt: daysAgoIso(9),
      lastActionAt: daysAgoIso(9),
      activeSecondsToday: 0,
      activeSeconds7d: 0,
      activeSecondsPrior7d: 1800,
      activeSeconds30d: 5400,
      activeDays30d: 8,
      sessions30d: 12,
      actions7d: 0,
      actions30d: 25,
      actionsTotal: 90,
      productsCount: 18,
      customersCount: 10,
      staffCount: 2,
      completedOnboarding: true,
      hasSignedIn: true,
      nowMs: NOW,
    });

    assert.equal(res.healthStatus, "at_risk");
    assert.equal(res.needsFollowup, true);
  });

  it("flags workspace inactive for 16+ days as dormant", () => {
    const res = evaluateClientEngagementHealth({
      planType: "free",
      primaryMode: "b2c",
      createdAt: daysAgoIso(30),
      lastSeenAt: daysAgoIso(16),
      lastActionAt: daysAgoIso(16),
      activeSecondsToday: 0,
      activeSeconds7d: 0,
      activeSecondsPrior7d: 0,
      activeSeconds30d: 600,
      activeDays30d: 2,
      sessions30d: 2,
      actions7d: 0,
      actions30d: 4,
      actionsTotal: 4,
      productsCount: 4,
      customersCount: 5,
      staffCount: 0,
      completedOnboarding: true,
      hasSignedIn: true,
      nowMs: NOW,
    });

    assert.equal(res.healthStatus, "dormant");
    assert.equal(res.needsFollowup, true);
    assert.ok(res.churnRiskScore >= 85);
  });

  it("classifies actively billing store in last 7d as healthy", () => {
    const res = evaluateClientEngagementHealth({
      planType: "pro",
      primaryMode: "pos",
      createdAt: daysAgoIso(45),
      lastSeenAt: daysAgoIso(0),
      lastActionAt: daysAgoIso(0),
      activeSecondsToday: 1200,
      activeSeconds7d: 9600,
      activeSecondsPrior7d: 8400,
      activeSeconds30d: 36000,
      activeDays30d: 24,
      sessions30d: 35,
      actions7d: 48,
      actions30d: 210,
      actionsTotal: 450,
      productsCount: 30,
      customersCount: 40,
      staffCount: 4,
      completedOnboarding: true,
      hasSignedIn: true,
      nowMs: NOW,
    });

    assert.equal(res.healthStatus, "healthy");
    assert.equal(res.needsFollowup, false);
    assert.equal(res.adoptionScore, 4);
  });

  it("builds context-aware WhatsApp follow-up messages", () => {
    const msg = buildFollowupWhatsAppMessage({
      storeName: "Royal Baker",
      healthStatus: "browsing_only",
      primaryMode: "b2b",
      planType: "free",
    });
    assert.match(msg, /Royal Baker/);
    assert.match(msg, /B2B dispatch/);
  });
});
