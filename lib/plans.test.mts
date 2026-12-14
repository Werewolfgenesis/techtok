import assert from "node:assert/strict";
import test from "node:test";
import {
  canResumeSession,
  interviewsLeft,
  invoiceEffect,
  netRevenueEur,
  pickCase,
  startAllowance,
  usageCostEur,
} from "./plans.ts";

test("free trial is one session and only at five minutes", () => {
  assert.deepEqual(startAllowance({ plan: "junior", trialUsed: false, paidLimit: 0, paidUsed: 0, durationMinutes: 5 }), { ok: true, kind: "trial" });
  assert.equal(startAllowance({ plan: "junior", trialUsed: true, paidLimit: 0, paidUsed: 0, durationMinutes: 5 }).ok, false);
  assert.deepEqual(startAllowance({ plan: "junior", trialUsed: false, paidLimit: 0, paidUsed: 0, durationMinutes: 10 }), { ok: false, reason: "duration" });
});

test("paid quota and duration follow the plan", () => {
  assert.deepEqual(startAllowance({ plan: "mid", trialUsed: true, paidLimit: 4, paidUsed: 3, durationMinutes: 20 }), { ok: true, kind: "paid" });
  assert.deepEqual(startAllowance({ plan: "mid", trialUsed: false, paidLimit: 4, paidUsed: 4, durationMinutes: 5 }), { ok: false, reason: "quota" });
  assert.deepEqual(startAllowance({ plan: "senior", trialUsed: true, paidLimit: 8, paidUsed: 0, durationMinutes: 45 }), { ok: true, kind: "paid" });
  assert.equal(canResumeSession("senior", { kind: "paid", durationMinutes: 45 }), true);
  assert.equal(canResumeSession("junior", { kind: "paid", durationMinutes: 20 }), false);
  assert.equal(canResumeSession("junior", { kind: "trial", durationMinutes: 5 }), true);
});

test("an upgrade keeps interviews already used", () => {
  assert.equal(interviewsLeft(8, 3), 5);
  assert.equal(interviewsLeft(4, 4), 0);
});

test("case picking avoids the last case and prefers a fresh one", () => {
  const cases = [
    { id: "a", criteriaKeys: ["depth"] },
    { id: "b", criteriaKeys: ["reasoning"] },
  ];
  assert.equal(pickCase(cases, [{ caseId: "a", weakKeys: ["reasoning"] }])?.id, "b");
  assert.equal(pickCase(cases, [{ caseId: "b", weakKeys: [] }, { caseId: "a", weakKeys: [] }])?.id, "a");
});

test("invoice reasons open a period or only raise the limit", () => {
  assert.equal(invoiceEffect("subscription_create"), "open_period");
  assert.equal(invoiceEffect("subscription_cycle"), "open_period");
  assert.equal(invoiceEffect("subscription_update"), "raise_limit");
  assert.equal(invoiceEffect("subscription_threshold"), "ignore");
});

test("cost and net revenue use the paid rate card", () => {
  assert.equal(usageCostEur({ inputTokens: 1_000_000, outputTokens: 0 }), 0.27);
  assert.ok(netRevenueEur(9.9) > 0);
  assert.ok(netRevenueEur(9.9) < 9.9);
});
