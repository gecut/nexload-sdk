import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

const PAST = () => new Date(Date.now() - 1000).toISOString();
const report = (message, provider, result) =>
  h.client.sms.reportMessage({ messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result });

test("enqueue sets expiresAt from ttlMs", async () => {
  const before = Date.now();
  const { id } = await h.enqueue({ template: "timed", to: "09121234567", tokens: { token: "A" } });
  const expiresAt = Date.parse((await h.message(id)).expiresAt);

  assert.ok(expiresAt >= before + 120_000 && expiresAt <= Date.now() + 120_000);
});

test("a sensitive template defaults to a 10 minute expiry", async () => {
  const before = Date.now();
  const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
  const expiresAt = Date.parse((await h.message(id)).expiresAt);

  assert.ok(expiresAt >= before + 600_000 && expiresAt <= Date.now() + 600_000);
});

test("a non-sensitive template without ttlMs has no expiry", async () => {
  const { id } = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });

  assert.equal((await h.message(id)).expiresAt, null);
});

test("an expired message ends without an active provider", async () => {
  const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });

  await h.setColumns("sms-messages", id, { expiresAt: PAST() });

  const claim = await h.claim();

  // For this test and the next ones, also when it fails.
  await h.provider();
  assert.deepEqual(claim, { provider: null, messages: [] });

  const row = await h.message(id);

  assert.deepEqual([row.status, row.lastError, row.tokens], ["failed", "EXPIRED", null]);
  assert.equal(h.logs.filter((entry) => entry.event === "sms.message.expired" && entry.messageId === id).length, 1);
});

test("claim fails an expired message with EXPIRED and clears its tokens", async () => {
  const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "expired-4821" } });

  await h.setColumns("sms-messages", id, { expiresAt: PAST() });

  const { messages } = await h.claim();

  assert.equal(messages.some((m) => m.messageId === id), false, "an expired message is never handed to the worker");

  const row = await h.message(id);

  assert.deepEqual([row.status, row.lastError, row.tokens], ["failed", "EXPIRED", null]);
});

test("claim fails an expired claimed message whose lease ran out", async () => {
  const { id } = await h.enqueue({ template: "timed", to: "09121234567", tokens: { token: "A" } });

  await h.claim();
  await h.setColumns("sms-messages", id, { expiresAt: PAST(), claimedAt: new Date(Date.now() - 120_000).toISOString() });

  const { messages } = await h.claim();

  assert.equal(messages.some((m) => m.messageId === id), false);
  assert.deepEqual([(await h.message(id)).status, (await h.message(id)).lastError], ["failed", "EXPIRED"]);
});

test("an unexpired message is still claimed", async () => {
  const { id } = await h.enqueue({ template: "timed", to: "09121234567", tokens: { token: "A" } });
  const { messages } = await h.claim();

  assert.ok(messages.some((m) => m.messageId === id));
});

test("a claimed message tells how long it is worth sending", async () => {
  const timed = await h.enqueue({ template: "timed", to: "09121234567", tokens: { token: "A" } });
  const notice = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });
  const { messages } = await h.claim();
  const { expiresInMs } = messages.find((m) => m.messageId === timed.id);

  assert.ok(expiresInMs > 0 && expiresInMs <= 120_000, String(expiresInMs));
  assert.equal("expiresInMs" in messages.find((m) => m.messageId === notice.id), false);
});

test("a retry that would run past expiresAt fails with EXPIRED instead, tokens cleared in the same write", async () => {
  const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "late-4821" } });
  const { provider, messages } = await h.claim();

  // Backoff after the first try is 30 s: an expiry 5 s away cannot be met.
  await h.setColumns("sms-messages", id, { expiresAt: new Date(Date.now() + 5000).toISOString() });
  await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ERROR" });

  const row = await h.message(id);

  assert.deepEqual([row.status, row.lastError, row.tokens, row.tries], ["failed", "EXPIRED", null, 1]);
});

test("a held retry that would run past expiresAt fails with EXPIRED instead", async () => {
  const { id } = await h.enqueue({ template: "timed", to: "09121234567", tokens: { token: "A" } });
  const { provider, messages } = await h.claim();

  await h.setColumns("sms-messages", id, { expiresAt: new Date(Date.now() + 5000).toISOString() });
  await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ACCOUNT" });

  const row = await h.message(id);

  assert.deepEqual([row.status, row.lastError], ["failed", "EXPIRED"]);
});

test("a retry that still fits before expiresAt is rescheduled", async () => {
  const { id } = await h.enqueue({ template: "timed", to: "09121234567", tokens: { token: "A" } });
  const { provider, messages } = await h.claim();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ERROR" });
  assert.deepEqual([(await h.message(id)).status, (await h.message(id)).lastError], ["queued", "PROVIDER_ERROR"]);
});

test("admin retry of an expired message is refused, sensitive or not", async () => {
  for (const [template, tokens] of [["otp", { token: "1" }], ["timed", { token: "A" }]]) {
    const { id } = await h.enqueue({ template, to: "09121234567", tokens });

    await h.setColumns("sms-messages", id, { expiresAt: PAST() });
    await h.claim();
    assert.equal((await h.message(id)).status, "failed");
    assert.deepEqual(await h.adminPost("sms-messages", "retry", id, h.admin), { status: 409, body: { code: "INVALID_TRANSITION" } }, template);
    assert.equal((await h.message(id)).status, "failed");
  }
});

test("admin retry of a failed message whose window is still open is allowed", async () => {
  const { id } = await h.enqueue({ template: "timed", to: "09121234567", tokens: { token: "A" } });
  const { provider, messages } = await h.claim();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "failed", code: "INVALID_TOKENS" });
  assert.deepEqual(await h.adminPost("sms-messages", "retry", id, h.admin), { status: 200, body: { status: "queued" } });
});
