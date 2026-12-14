import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { paymentContract } from "../../dist/index.js";

const ops = paymentContract.payment;
const money = { amount: 1000, unit: "IRT" };
const now = "2026-12-12T10:00:00.000Z";

const cases = {
  listMethods: [{ invoiceId: "i", ownerId: "o" }, { invoiceId: "i" }],
  startAttempt: [
    { invoiceId: "i", methodId: "m", ownerId: "o", idempotencyKey: "k", expectedPayable: money },
    { invoiceId: "i", methodId: "m", ownerId: "o", idempotencyKey: "k", expectedPayable: { amount: -1, unit: "IRR" } },
  ],
  attachAuthority: [
    { attemptId: "a", authority: "x", redirect: { method: "GET", url: "https://x" } },
    { attemptId: "a", authority: "x", redirect: { method: "POST", url: "https://x" } },
  ],
  failAttempt: [{ attemptId: "a", code: "GATEWAY_ERROR" }, { attemptId: "a" }],
  beginVerify: [{ attemptId: "a" }, {}],
  recordVerification: [
    { attemptId: "a", result: { status: "paid", verifiedAmount: money } },
    { attemptId: "a", result: { status: "bogus" } },
  ],
  submitCardToCard: [
    { attemptId: "a", ownerId: "o", trackingCode: "t", payerCardLast4: "1234", paidAt: now },
    { attemptId: "a", ownerId: "o", trackingCode: "t", payerCardLast4: "12a4", paidAt: now },
  ],
  withdrawCardToCard: [{ attemptId: "a", ownerId: "o" }, { attemptId: "a" }],
  listStuckAttempts: [{ limit: 10 }, { limit: 0 }],
  claimTasks: [{ limit: 5, leaseMs: 1000 }, { limit: 0, leaseMs: 1000 }],
  reportTask: [{ taskId: "t", claimedAt: now, outcome: "retry" }, { taskId: "t", outcome: "retry" }],
};

for (const [name, [good, bad]] of Object.entries(cases)) {
  test(`${name} input accepts valid and rejects invalid`, () => {
    assert.ok(ops[name], `${name} missing`);
    assert.equal(ops[name].input.safeParse(good).success, true);
    assert.equal(ops[name].input.safeParse(bad).success, false);
  });
}

test("all eleven operations are defined", () => {
  assert.equal(Object.keys(ops).length, 11);
  assert.deepEqual(Object.keys(ops).sort(), Object.keys(cases).sort());
});

test("beginVerify output is a discriminated union on state", () => {
  assert.equal(ops.beginVerify.output.safeParse({ state: "final", status: "paid", invoiceId: "i" }).success, true);
  assert.equal(ops.beginVerify.output.safeParse({ state: "final" }).success, false);
});

test("claimTasks task carries tries, updatedAt, claimedAt and the payable amount", () => {
  const task = {
    taskId: "t", kind: "deliver", attemptId: "a", methodType: "mock", mode: "sandbox",
    sealedCredentials: null, authority: "x", payable: { amount: 1000, unit: "IRR" }, payload: {}, tries: 0, updatedAt: now, claimedAt: now,
  };
  assert.equal(ops.claimTasks.output.safeParse({ tasks: [task] }).success, true);
  assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, tries: undefined }] }).success, false);
  assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, payable: undefined }] }).success, false);
  assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, claimedAt: undefined }] }).success, false);
  // Provider refunds run as `cancel` or `update`; there is no `refund` or `settle` task.
  for (const kind of ["refund", "settle"]) assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, kind }] }).success, false, kind);
});

test("root entry does not import payload", async () => {
  const src = await readFile(new URL("../../dist/index.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s*["']payload["']/);
});
