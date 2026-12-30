import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { setup } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

const report = (harness, message, provider, result) =>
  harness.client.sms.reportMessage({ messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result });

/** Ends the lease of a claimed message, as if its worker never came back. */
const loseLease = (id) => h.setColumns("sms-messages", id, { claimedAt: new Date(Date.now() - 120_000).toISOString() });

test("a message claimed again and again without a report ends as failed after the claim limit", async () => {
  await h.provider();

  const { id } = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });
  let seen = 0;

  // maxTries 3 + overrun 5: the ninth claim finds the row spent. Lease 1 ms: every claim has expired by the next.
  for (let i = 0; i < 12; i++) {
    const { messages } = await h.claim(1);

    seen += messages.filter((m) => m.messageId === id).length;
    await sleep(5);
  }

  const row = await h.message(id);

  assert.equal(seen, 8);
  assert.equal(row.status, "failed");
  assert.equal(row.lastError, "CLAIM_LIMIT");
  assert.equal(row.claims, 8);
});

test("a sensitive message whose report is lost is not handed out again", async () => {
  for (const providerActive of [true, false]) {
    const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
    const first = await h.claim();

    assert.ok(first.messages.some((m) => m.messageId === id));
    await loseLease(id);
    if (!providerActive) await h.payload.update({ collection: "sms-providers", id: first.provider.providerId, data: { isActive: false } });

    const second = await h.claim();

    assert.equal(second.provider !== null, providerActive);
    assert.equal(second.messages.some((m) => m.messageId === id), false);

    const row = await h.message(id);

    assert.deepEqual([row.status, row.lastError, row.claims, row.tokens], ["failed", "CLAIM_LIMIT", 1, null]);
    assert.equal(h.logs.filter((entry) => entry.event === "sms.message.claim_limit_reached" && entry.messageId === id).length, 1);
  }

  await h.provider();
});

test("a sensitive message with a reported retry is handed out again", async () => {
  const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
  const { provider, messages } = await h.claim();

  await report(h, messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ERROR" });
  await h.setColumns("sms-messages", id, { nextAttemptAt: new Date(Date.now() - 1000).toISOString() });

  const again = (await h.claim()).messages.find((m) => m.messageId === id);

  assert.deepEqual(again?.tokens, { token: "4821" });
});

test("a retry that is reported while the lost message is being ended wins", async () => {
  const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
  const { provider, messages } = await h.claim();
  const { find } = h.payload;

  await loseLease(id);

  const { claimedAt } = await h.message(id);

  // The report arrives after the claim call has read the lost messages and before it ends them.
  h.payload.find = async (args) => {
    const found = await find.call(h.payload, args);

    if (args.collection === "sms-messages" && found.docs.some((doc) => String(doc.id) === id)) {
      h.payload.find = find;
      await report(h, { ...messages.find((m) => m.messageId === id), claimedAt }, provider, { outcome: "retry", code: "PROVIDER_ERROR" });
    }

    return found;
  };

  try {
    await h.claim();
  } finally {
    h.payload.find = find;
  }

  const row = await h.message(id);

  assert.deepEqual([row.status, row.tries, row.tokens], ["queued", 1, { token: "4821" }]);
});

test("a reported held retry starts the claim count again", async () => {
  const { id } = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });

  for (let i = 0; i < 12; i++) {
    await h.setColumns("sms-messages", id, { nextAttemptAt: new Date(Date.now() - 1000).toISOString() });

    const { provider, messages } = await h.claim();
    const message = messages.find((m) => m.messageId === id);

    assert.ok(message, `claim ${i + 1} still finds the held message`);
    await report(h, message, provider, { outcome: "retry", code: "PROVIDER_ACCOUNT" });
  }

  const row = await h.message(id);

  assert.equal(row.status, "queued");
  assert.equal(row.claims, 0);
  assert.equal(row.heldTries, 12);
});

test("an admin retry starts the claim count again", async () => {
  const { id } = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "B" } });
  const { provider, messages } = await h.claim();

  await report(h, messages.find((m) => m.messageId === id), provider, { outcome: "failed", code: "INVALID_TOKENS" });
  await h.setColumns("sms-messages", id, { claims: 7 });
  await h.adminPost("sms-messages", "retry", id, h.admin);
  assert.equal((await h.message(id)).claims, 0);
});
