import assert from "node:assert/strict";
import test from "node:test";

import { smsContract } from "../../dist/index.js";
import { readClosure } from "../closure.mjs";

const ops = smsContract.sms;
const now = "2026-12-14T10:00:00.000Z";
const report = { messageId: "1", claimedAt: now, providerId: "p", providerType: "mock" };
const immediate = { template: "otp", receptor: "09121234567", tokens: { token: "1" }, providerId: "p", providerType: "mock" };

const cases = {
  claimMessages: [{ limit: 10, leaseMs: 60_000 }, { limit: 51, leaseMs: 60_000 }],
  reportMessage: [{ ...report, result: { outcome: "sent", providerMessageId: "m" } }, { ...report, result: { outcome: "retry" } }],
  getActiveProvider: [{}, null],
  recordImmediate: [{ ...immediate, result: { outcome: "failed", code: "PROVIDER_ERROR" } }, { ...immediate, result: { outcome: "retry", code: "X" } }],
};

for (const [name, [good, bad]] of Object.entries(cases)) {
  test(`${name} input accepts valid and rejects invalid`, () => {
    assert.ok(ops[name], `${name} missing`);
    assert.equal(ops[name].input.safeParse(good).success, true);
    assert.equal(ops[name].input.safeParse(bad).success, false);
  });
}

test("exactly four prefixed operations", () => {
  assert.deepEqual(Object.keys(smsContract), ["sms"]);
  assert.deepEqual(Object.keys(ops).sort(), Object.keys(cases).sort());
});

test("claimMessages output carries the provider once, or null", () => {
  const provider = { providerId: "p", providerType: "mock", sealedCredentials: "x" };
  const message = { messageId: "1", template: "otp", receptor: "09121234567", tokens: { token: "1" }, claimedAt: now };

  assert.equal(ops.claimMessages.output.safeParse({ provider, messages: [message] }).success, true);
  assert.equal(ops.claimMessages.output.safeParse({ provider: null, messages: [] }).success, true);
  assert.equal(ops.claimMessages.output.safeParse({ provider, messages: [{ ...message, claimedAt: undefined }] }).success, false);
});

test("a claimed message may tell how long it is worth sending", () => {
  const message = { messageId: "1", template: "otp", receptor: "09121234567", tokens: { token: "1" }, claimedAt: now };
  const parse = (extra) => ops.claimMessages.output.safeParse({ provider: null, messages: [{ ...message, ...extra }] });

  // A CMS that is older than this API leaves it out.
  assert.equal(parse({}).success, true);
  assert.equal(parse({ expiresInMs: 1 }).data.messages[0].expiresInMs, 1);
  assert.equal(parse({ expiresInMs: 0 }).success, false);
  assert.equal(parse({ expiresInMs: 1.5 }).success, false);
});

test("a claimed message can be released, an immediate one cannot", () => {
  assert.equal(ops.reportMessage.input.safeParse({ ...report, result: { outcome: "released" } }).success, true);
  assert.equal(ops.recordImmediate.input.safeParse({ ...immediate, result: { outcome: "released" } }).success, false);
});

test("claimed messages do not carry tries", () => {
  const message = { messageId: "1", template: "otp", receptor: "09121234567", tokens: { token: "1" }, tries: 2, claimedAt: now };
  const parsed = ops.claimMessages.output.safeParse({ provider: null, messages: [message] });

  assert.equal(parsed.success, true);
  assert.equal("tries" in parsed.data.messages[0], false);
});

test("operation errors carry HTTP statuses", () => {
  assert.equal(ops.reportMessage.errors.MESSAGE_NOT_FOUND.status, 404);
  assert.equal(ops.getActiveProvider.errors.NO_ACTIVE_PROVIDER.status, 409);
  assert.equal(ops.recordImmediate.errors.TEMPLATE_UNKNOWN.status, 422);
  assert.equal(ops.recordImmediate.errors.INVALID_RECEPTOR.status, 422);
});

test("root entry does not import payload", () => {
  const src = readClosure(new URL("../../dist/index.js", import.meta.url));

  assert.doesNotMatch(src, /from\s*["']payload["']/);
});
