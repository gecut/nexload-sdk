import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { setup, smsCode } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

const notice = (to = "09121234567") => h.enqueue({ template: "notice", to, tokens: { token: "A" } }).then((r) => r.id);
const otp = () => h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } }).then((r) => r.id);
const claimed = async (id, leaseMs) => (await h.claim(leaseMs)).messages.find((m) => m.messageId === id);
const report = (message, provider, result) =>
  h.client.sms.reportMessage({ messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result });
const due = (id) => h.setColumns("sms-messages", id, { nextAttemptAt: new Date(Date.now() - 1000).toISOString() });

test("without an active provider nothing is claimed", async () => {
  const id = await notice();

  assert.deepEqual(await h.claim(), { provider: null, messages: [] });
  assert.equal((await h.message(id)).status, "queued");
});

test("claim returns the provider once and holds a lease", async () => {
  const created = await h.provider();
  const id = await notice();
  const result = await h.claim();
  const message = result.messages.find((m) => m.messageId === id);

  assert.equal(result.provider.providerId, String(created.id));
  assert.equal(result.provider.providerType, "mock");
  assert.match(result.provider.sealedCredentials, /^eyJ/);
  assert.deepEqual(message.tokens, { token: "A", token10: "" });
  assert.equal(message.receptor, "09121234567");
  assert.equal((await h.message(id)).status, "claimed");
  assert.equal(await claimed(id), undefined);

  await sleep(5);
  assert.ok(await claimed(id, 1), "an expired lease is claimed again");
});

test("a message whose nextAttemptAt is in the future is not claimed", async () => {
  const id = await notice();

  await h.setColumns("sms-messages", id, { nextAttemptAt: new Date(Date.now() + 60_000).toISOString() });
  assert.equal(await claimed(id), undefined);
});

test("sent: provider, provider message id and sentAt are stored; sensitive tokens are cleared", async () => {
  const id = await otp();
  const { provider, messages } = await h.claim();
  const message = messages.find((m) => m.messageId === id);

  assert.deepEqual(await report(message, provider, { outcome: "sent", providerMessageId: "m-1", providerData: { status: 5 } }), { status: "sent" });

  const row = await h.message(id);

  assert.equal(row.status, "sent");
  assert.equal(row.tries, 1);
  assert.equal(row.providerMessageId, "m-1");
  assert.equal(String(row.provider), provider.providerId);
  assert.equal(row.providerType, "mock");
  assert.deepEqual(row.providerData, { status: 5 });
  assert.ok(row.sentAt);
  assert.equal(row.tokens, null);
});

test("retry backs off 30 s then 60 s and fails at the third try", async () => {
  const id = await notice();
  let { provider, messages } = await h.claim();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ERROR" });

  let row = await h.message(id);
  const firstDelay = Date.parse(row.nextAttemptAt) - Date.now();

  assert.equal(row.status, "queued");
  assert.equal(row.tries, 1);
  assert.equal(row.lastError, "PROVIDER_ERROR");
  assert.equal(row.claimedAt, null);
  assert.ok(firstDelay > 25_000 && firstDelay <= 30_000, String(firstDelay));

  await due(id);
  ({ provider, messages } = await h.claim());
  await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_TIMEOUT" });
  row = await h.message(id);

  const secondDelay = Date.parse(row.nextAttemptAt) - Date.now();

  assert.equal(row.tries, 2);
  assert.ok(secondDelay > 55_000 && secondDelay <= 60_000, String(secondDelay));

  await due(id);
  ({ provider, messages } = await h.claim());
  assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ERROR" }), { status: "failed" });
  assert.equal((await h.message(id)).tries, 3);
});

test("a provider setup problem holds the message without spending tries", async () => {
  const id = await notice();
  let { provider, messages } = await h.claim();

  assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ACCOUNT" }), { status: "queued" });

  let row = await h.message(id);
  const firstDelay = Date.parse(row.nextAttemptAt) - Date.now();

  assert.equal(row.tries, 0);
  assert.equal(row.heldTries, 1);
  assert.equal(row.lastError, "PROVIDER_ACCOUNT");
  assert.ok(firstDelay > 25_000 && firstDelay <= 30_000, String(firstDelay));

  for (const code of ["SEAL_KEY_UNKNOWN", "PROVIDER_UNMAPPED", "INVALID_CREDENTIALS", "PROVIDER_ACCOUNT", "PROVIDER_ACCOUNT"]) {
    await due(id);
    ({ provider, messages } = await h.claim());
    assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code }), { status: "queued" });
  }

  row = await h.message(id);

  const cappedDelay = Date.parse(row.nextAttemptAt) - Date.now();

  assert.equal(row.tries, 0, "held tries never reach maxTries");
  assert.equal(row.heldTries, 6);
  assert.ok(cappedDelay > 595_000 && cappedDelay <= 600_000, `capped at 10 minutes: ${cappedDelay}`);

  await due(id);
  ({ provider, messages } = await h.claim());
  await report(messages.find((m) => m.messageId === id), provider, { outcome: "sent", providerMessageId: "m-held" });
  row = await h.message(id);
  assert.deepEqual([row.status, row.tries, row.heldTries], ["sent", 1, 0]);
});

test("failed is final and clears sensitive tokens", async () => {
  const id = await otp();
  const { provider, messages } = await h.claim();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "failed", code: "INVALID_RECEPTOR" });

  const row = await h.message(id);

  assert.equal(row.status, "failed");
  assert.equal(row.lastError, "INVALID_RECEPTOR");
  assert.equal(row.tokens, null);
});

test("released: queued at once, no try spent", async () => {
  const id = await notice();
  const first = await h.claim();

  await report(first.messages.find((m) => m.messageId === id), first.provider, { outcome: "retry", code: "PROVIDER_ERROR" });
  await h.setColumns("sms-messages", id, { heldTries: 2 });
  await due(id);

  const { provider, messages } = await h.claim();

  assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "released" }), { status: "queued" });

  const row = await h.message(id);

  assert.deepEqual([row.status, row.tries, row.heldTries, row.lastError, row.claims, row.claimedAt], ["queued", 1, 2, "PROVIDER_ERROR", 0, null]);
  assert.ok(Date.parse(row.nextAttemptAt) <= Date.now());
  assert.ok(await claimed(id), "the next claim returns it");
});

test("released: a sensitive message is handed out again with its tokens", async () => {
  const id = await otp();
  const { provider, messages } = await h.claim();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "released" });
  assert.deepEqual((await claimed(id)).tokens, { token: "4821" });
});

test("released: an expired message ends and loses its tokens", async () => {
  const id = await otp();
  const { provider, messages } = await h.claim();

  await h.setColumns("sms-messages", id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
  assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "released" }), { status: "failed" });

  const row = await h.message(id);

  assert.deepEqual([row.lastError, row.tries, row.tokens], ["EXPIRED", 0, null]);
});

test("released under an old lease changes nothing", async () => {
  const id = await notice();
  const first = await claimed(id);

  await h.setColumns("sms-messages", id, { claimedAt: new Date(Date.now() - 120_000).toISOString() });

  const { provider, messages } = await h.claim();
  const second = messages.find((m) => m.messageId === id);

  assert.deepEqual(await report(first, provider, { outcome: "released" }), { status: "claimed" });

  const row = await h.message(id);

  assert.deepEqual([row.status, row.claims, row.claimedAt], ["claimed", 2, second.claimedAt]);
});

test("a report from a lease that ran out is ignored", async () => {
  const id = await notice();
  const first = await claimed(id);

  await sleep(5);

  const { provider, messages } = await h.claim(1);
  const second = messages.find((m) => m.messageId === id);

  assert.notEqual(second.claimedAt, first.claimedAt);
  assert.deepEqual(await report(first, provider, { outcome: "sent" }), { status: "claimed" });
  assert.equal((await h.message(id)).status, "claimed");
  assert.deepEqual(await report(second, provider, { outcome: "sent" }), { status: "sent" });
});

test("the provider the worker reports is stored, even after an admin switched provider", async () => {
  const id = await notice();
  const { provider, messages } = await h.claim();
  const next = await h.provider();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "sent" });
  assert.equal(String((await h.message(id)).provider), provider.providerId);
  assert.notEqual(String(next.id), provider.providerId);
});

test("a provider deleted mid-lease leaves provider empty and keeps providerType", async () => {
  const id = await notice();
  const { provider, messages } = await h.claim();

  await h.payload.delete({ collection: "sms-providers", id: provider.providerId });
  assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "sent" }), { status: "sent" });

  const row = await h.message(id);

  assert.equal(row.provider ?? null, null);
  assert.equal(row.providerType, "mock");
  await h.provider();
});

test("an unknown message is MESSAGE_NOT_FOUND", async () => {
  const provider = await h.client.sms.getActiveProvider({});

  await assert.rejects(report({ messageId: "999999", claimedAt: new Date().toISOString() }, provider, { outcome: "sent" }), smsCode("MESSAGE_NOT_FOUND"));
});

test("recordImmediate writes the log row; sensitive tokens are redacted", async () => {
  const provider = await h.client.sms.getActiveProvider({});
  const base = { receptor: "09121234567", providerId: provider.providerId, providerType: provider.providerType };
  const sent = await h.client.sms.recordImmediate({ ...base, template: "otp", tokens: { token: "4821" }, result: { outcome: "sent", providerMessageId: "m-9" } });
  const failed = await h.client.sms.recordImmediate({ ...base, template: "notice", tokens: { token: "A", token10: "" }, result: { outcome: "failed", code: "PROVIDER_TIMEOUT" } });
  const sentRow = await h.message(sent.messageId);
  const failedRow = await h.message(failed.messageId);

  assert.equal(sentRow.mode, "immediate");
  assert.equal(sentRow.status, "sent");
  assert.equal(sentRow.tries, 1);
  assert.equal(sentRow.providerMessageId, "m-9");
  assert.deepEqual(sentRow.tokens, { token: "[redacted]" });
  assert.equal(failedRow.status, "failed");
  assert.equal(failedRow.lastError, "PROVIDER_TIMEOUT");
  assert.deepEqual(failedRow.tokens, { token: "A", token10: "" });
  await assert.rejects(h.client.sms.recordImmediate({ ...base, template: "nope", tokens: {}, result: { outcome: "sent" } }), smsCode("TEMPLATE_UNKNOWN"));
  await assert.rejects(h.client.sms.recordImmediate({ ...base, receptor: "123", template: "otp", tokens: { token: "1" }, result: { outcome: "sent" } }), smsCode("INVALID_RECEPTOR"));
});
