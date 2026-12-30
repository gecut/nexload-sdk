import assert from "node:assert/strict";
import test from "node:test";
import { canTransitionAttempt, canTransitionInvoice, sourcesOf } from "../../dist/index.js";

test("attempt transitions", () => {
  assert.equal(canTransitionAttempt("created", "redirected"), true);
  assert.equal(canTransitionAttempt("created", "awaiting-review"), true);
  assert.equal(canTransitionAttempt("redirected", "verifying"), true);
  assert.equal(canTransitionAttempt("verifying", "verifying"), true); // pending re-check
  assert.equal(canTransitionAttempt("verifying", "paid"), true);
  // The reconciler records results straight from `redirected`.
  assert.equal(canTransitionAttempt("redirected", "paid"), true);
  assert.equal(canTransitionAttempt("redirected", "failed"), true);
  assert.equal(canTransitionAttempt("redirected", "cancelled"), true);
  assert.equal(canTransitionAttempt("awaiting-review", "rejected"), true);
  assert.equal(canTransitionAttempt("paid", "failed"), false);
  assert.equal(canTransitionAttempt("rejected", "paid"), false);
  // A provider success after the attempt ended is still a payment (money moved).
  assert.equal(canTransitionAttempt("failed", "paid"), true);
  assert.equal(canTransitionAttempt("cancelled", "paid"), true);
  assert.equal(canTransitionAttempt("expired", "paid"), true);
  assert.equal(canTransitionAttempt("failed", "cancelled"), false);
});

test("invoice transitions", () => {
  assert.equal(canTransitionInvoice("open", "awaiting-review"), true);
  assert.equal(canTransitionInvoice("awaiting-review", "open"), true);
  assert.equal(canTransitionInvoice("paid", "partially-refunded"), true);
  assert.equal(canTransitionInvoice("partially-refunded", "refunded"), true);
  assert.equal(canTransitionInvoice("cancelled", "paid"), false); // late success keeps cancelled (§7.5)
  assert.equal(canTransitionInvoice("refunded", "open"), false);
});

test("sourcesOf matches every from-list the operations used to hard-code", () => {
  const same = (actual, expected) => assert.deepEqual([...actual].sort(), [...expected].sort());

  // begin/record verification and the reconciler: what a provider result can still change.
  same(sourcesOf("verifying"), ["redirected", "verifying"]);
  // settle: live statuses plus the ended ones a provider success still settles.
  same(sourcesOf("paid"), ["redirected", "verifying", "awaiting-review", "failed", "cancelled", "expired"]);
  // failAttempt takes only `created`; the others may be paid already and fail through recordVerification.
  same(sourcesOf("failed"), ["created", "redirected", "verifying"]);
  same(sourcesOf("rejected"), ["awaiting-review"]);
  same(sourcesOf("created"), []);

  for (const target of ["created", "redirected", "verifying", "paid", "failed", "cancelled", "expired", "awaiting-review", "rejected"]) {
    for (const source of sourcesOf(target)) assert.equal(canTransitionAttempt(source, target), true, `${source} -> ${target}`);
  }
});
