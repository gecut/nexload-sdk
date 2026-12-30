import assert from "node:assert/strict";
import test from "node:test";

import { MAX_RECONCILE_DELAY_MS, nextReconcile, WINDOW_MARGIN_MS, windowEnd } from "../../dist/payload/attempts/clock.js";

const MINUTE = 60_000;
const timing = { reconcileAfterMs: MINUTE, verifyDeadlineMs: 20 * MINUTE };
const NOW = Date.parse("2026-01-01T12:00:00.000Z");
const at = (ms) => new Date(NOW + ms).toISOString();
/** An attempt whose customer was sent to the provider `ago` ms before now. */
const redirected = (ago, reconcileTries = 0) => ({ expiresAt: at(10 * MINUTE), redirectedAt: at(-ago), reconcileTries });

test("the window starts at the last redirect", () => {
  assert.equal(windowEnd(redirected(5 * MINUTE), timing), NOW + 15 * MINUTE);
});

test("without a time of the redirect the window starts at the latest time it could have been given out", () => {
  for (const redirectedAt of [null, undefined]) {
    assert.equal(windowEnd({ expiresAt: at(10 * MINUTE), redirectedAt, reconcileTries: 0 }, timing), NOW + 30 * MINUTE);
  }
});

test("inside the window and its margin the attempt is asked at the pace of its adapter", () => {
  for (const ago of [0, 20 * MINUTE, 20 * MINUTE + WINDOW_MARGIN_MS]) {
    assert.deepEqual(nextReconcile(redirected(ago, 2), timing, NOW), { nextReconcileAt: at(MINUTE), reconcileTries: 2 });
  }
  assert.equal(nextReconcile(redirected(0, null), timing, NOW).reconcileTries, 0);
});

test("after the window the delay doubles up to six hours", () => {
  const past = 20 * MINUTE + WINDOW_MARGIN_MS + 1;

  for (const [tries, delay] of [
    [0, MINUTE],
    [3, 8 * MINUTE],
    [50, MAX_RECONCILE_DELAY_MS],
    [5_000, MAX_RECONCILE_DELAY_MS],
  ]) {
    assert.deepEqual(nextReconcile(redirected(past, tries), timing, NOW), { nextReconcileAt: at(delay), reconcileTries: tries + 1 });
  }
  for (const tries of [null, undefined]) {
    assert.deepEqual(nextReconcile({ ...redirected(past), reconcileTries: tries }, timing, NOW), { nextReconcileAt: at(MINUTE), reconcileTries: 1 });
  }
  assert.equal(MAX_RECONCILE_DELAY_MS, 6 * 60 * MINUTE);
});

test("the delay is never shorter than the adapter asks for", () => {
  const month = 30 * 24 * 60 * MINUTE;

  assert.equal(nextReconcile(redirected(60 * MINUTE, 7), { ...timing, reconcileAfterMs: month }, NOW).nextReconcileAt, at(month));
});

test("a delay beyond the last date a database holds gives that date", () => {
  const next = nextReconcile(redirected(0), { ...timing, reconcileAfterMs: Number.MAX_VALUE }, NOW);

  assert.equal(next.nextReconcileAt, "9999-12-31T23:59:59.999Z");
});
