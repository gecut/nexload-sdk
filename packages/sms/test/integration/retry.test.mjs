import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

async function failedMessage(template = "notice") {
  const tokens = template === "otp" ? { token: "4821" } : { token: "A" };
  const { id } = await h.enqueue({ template, to: "09121234567", tokens });
  const { provider, messages } = await h.claim();
  const message = messages.find((m) => m.messageId === id);

  await h.client.sms.reportMessage({ messageId: id, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result: { outcome: "failed", code: "INVALID_TOKENS" } });

  return id;
}

test.before(() => h.provider());

test("an admin queues a failed message again", async () => {
  const id = await failedMessage();
  const response = await h.adminPost("sms-messages", "retry", id, h.admin);
  const row = await h.message(id);

  assert.deepEqual(response, { status: 200, body: { status: "queued" } });
  assert.equal(row.status, "queued");
  assert.equal(row.tries, 0);
  assert.equal(row.lastError, null);
  assert.ok(Date.parse(row.nextAttemptAt) <= Date.now());
});

test("refusals: non-admin 403, unknown 404, not failed 409, sensitive 409", async () => {
  const id = await failedMessage();
  const queued = (await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "B" } })).id;
  const sensitive = await failedMessage("otp");

  assert.deepEqual(await h.adminPost("sms-messages", "retry", id, h.customer), { status: 403, body: { code: "FORBIDDEN" } });
  assert.deepEqual(await h.adminPost("sms-messages", "retry", "999999", h.admin), { status: 404, body: { code: "MESSAGE_NOT_FOUND" } });
  assert.deepEqual(await h.adminPost("sms-messages", "retry", queued, h.admin), { status: 409, body: { code: "INVALID_TRANSITION" } });
  assert.deepEqual(await h.adminPost("sms-messages", "retry", sensitive, h.admin), { status: 409, body: { code: "INVALID_TRANSITION" } });
  assert.equal((await h.message(sensitive)).status, "failed");
});
