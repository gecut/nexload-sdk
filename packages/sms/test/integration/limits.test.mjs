import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { setup } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

const report = (harness, message, provider, result) =>
  harness.client.sms.reportMessage({ messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result });

test("a message claimed again and again without a report ends as failed after the claim limit", async () => {
  await h.provider();

  const { id } = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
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
  assert.equal(row.tokens, null, "a sensitive message loses its tokens when it fails");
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
