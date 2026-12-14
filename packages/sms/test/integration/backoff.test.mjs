import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

const longTries = await setup({ pluginOptions: { retry: { maxTries: 20 } } });

test.after(() => longTries.destroy());

test("backoff with many tries stays a valid date", async () => {
  await longTries.provider();

  const { id } = await longTries.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });
  const { provider, messages } = await longTries.claim();

  await longTries.setColumns("sms-messages", id, { tries: 18 });
  await longTries.client.sms.reportMessage({ messageId: id, claimedAt: messages.find((m) => m.messageId === id).claimedAt, providerId: provider.providerId, providerType: provider.providerType, result: { outcome: "retry", code: "PROVIDER_ERROR" } });

  const row = await longTries.message(id);
  const delay = Date.parse(row.nextAttemptAt) - Date.now();

  assert.equal(row.tries, 19);
  assert.equal(row.status, "queued");
  assert.ok(delay > 0 && delay <= 600_000, String(delay));
});
