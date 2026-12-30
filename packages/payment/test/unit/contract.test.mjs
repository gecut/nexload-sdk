import assert from "node:assert/strict";
import test from "node:test";
import { paymentContract } from "../../dist/index.js";
import { readClosure } from "../closure.mjs";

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

test("listMethods output takes a negative adjustment amount, and no other negative amount", () => {
  const irr = (amount) => ({ amount, unit: "IRR" });
  const accepts = ({ adjustment = irr(-50_000), payable = irr(950_000), invoice = irr(1_000_000) }) =>
    ops.listMethods.output.safeParse({
      invoice: { id: "i", amount: invoice, status: "open", hasItems: false },
      methods: [
        {
          methodId: "m", type: "mock", title: "Mock", adjustment: { percent: -5, amount: adjustment }, payable,
          requiresItems: false, eligibilityCheck: false, mode: "sandbox", sealedCredentials: null,
        },
      ],
    }).success;

  for (const amount of [-50_000, 0, 50_000]) assert.equal(accepts({ adjustment: irr(amount) }), true, `adjustment ${amount}`);
  assert.equal(accepts({ adjustment: irr(1.5) }), false);
  assert.equal(accepts({ adjustment: { amount: -5, unit: "USD" } }), false);
  assert.equal(accepts({ payable: irr(-1) }), false);
  assert.equal(accepts({ invoice: irr(-1) }), false);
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
  // Optional, because an older CMS does not send it.
  assert.deepEqual(ops.claimTasks.output.parse({ tasks: [{ ...task, previousResult: { refNumber: "R1" } }] }).tasks[0].previousResult, { refNumber: "R1" });
  assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, tries: undefined }] }).success, false);
  assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, payable: undefined }] }).success, false);
  assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, claimedAt: undefined }] }).success, false);
  // Provider refunds run as `cancel` or `update`; there is no `refund` or `settle` task.
  for (const kind of ["refund", "settle"]) assert.equal(ops.claimTasks.output.safeParse({ tasks: [{ ...task, kind }] }).success, false, kind);
});

test("root entry does not import payload", () => {
  const src = readClosure(new URL("../../dist/index.js", import.meta.url));
  assert.doesNotMatch(src, /from\s*["']payload["']/);
});
