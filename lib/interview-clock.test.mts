import assert from "node:assert/strict";
import test from "node:test";
import { foldUntil, projectClock, type ClockSnap } from "./interview-clock.ts";

const running: ClockSnap = {
  state: "active",
  durationMs: 300_000,
  activeMs: 0,
  activeSince: 1_000,
  lastActivityAt: 1_000,
};

test("active time counts only while the session is running", () => {
  const clock = projectClock(running, 11_000, 60_000);
  assert.equal(clock.remainingMs, 290_000);
  assert.equal(clock.changed, false);
  assert.equal(clock.state, "active");
});

test("idle time pauses at the threshold and does not count further", () => {
  const clock = projectClock(running, 81_000, 60_000);
  assert.equal(clock.state, "paused");
  assert.equal(clock.activeMs, 60_000);
  assert.equal(clock.remainingMs, 240_000);
  assert.equal(clock.changed, true);
});

test("a stopped clock does not move while the model is working", () => {
  const clock = projectClock({ ...running, activeSince: null, activeMs: 12_000 }, 500_000, 60_000);
  assert.equal(clock.activeMs, 12_000);
  assert.equal(clock.changed, false);
  assert.equal(clock.timedOut, false);
});

test("the limit caps active time and signals timeout", () => {
  const clock = projectClock({ ...running, activeSince: 0, lastActivityAt: 290_000 }, 310_000, 60_000);
  assert.equal(clock.timedOut, true);
  assert.equal(clock.activeMs, 300_000);
  assert.equal(clock.remainingMs, 0);
  assert.equal(clock.activeSince, null);
});

test("explicit pause folds time up to now", () => {
  assert.equal(foldUntil(running, 21_000), 20_000);
  assert.equal(foldUntil({ ...running, activeSince: null, activeMs: 4_000 }, 99_000), 4_000);
});
