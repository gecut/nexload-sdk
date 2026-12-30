import assert from "node:assert/strict";
import test from "node:test";

import { setup, usesTransactions } from "./fixture.mjs";

/** The first write of a message with this receptor fails, as if a hook of the host broke or the process stopped there. */
const BROKEN_RECEPTOR = "09120000099";
let broken = false;

function failOnce({ data, operation, originalDoc }) {
  if (broken && operation === "update" && originalDoc.receptor === BROKEN_RECEPTOR) {
    broken = false;
    throw new Error("the hook failed");
  }

  return data;
}

// SQLite runs without transactions here, as @payloadcms/db-sqlite does by default. Postgres always runs with them.
const h = await setup({
  transactions: false,
  configure: (config) => ({
    ...config,
    collections: config.collections.map((collection) => (collection.slug === "sms-messages" ? { ...collection, hooks: { beforeChange: [failOnce] } } : collection)),
  }),
});
const transactions = await usesTransactions(h.payload);

test.before(() => h.provider());
test.beforeEach(() => {
  broken = false;
});
test.after(() => h.destroy());

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const enqueue = async (template, to = BROKEN_RECEPTOR) => (await h.enqueue({ template, to, tokens: { token: "4821" } })).id;

/** Claims the message and reports `result` for it while the hook of the host fails. */
async function failReport(id, result) {
  const { provider, messages } = await h.claim();
  const { claimedAt } = messages.find((message) => message.messageId === id);

  broken = true;
  await assert.rejects(h.client.sms.reportMessage({ messageId: id, claimedAt, providerId: provider.providerId, providerType: provider.providerType, result }));
}

test("a message whose end is interrupted keeps no tokens", async () => {
  for (const [lastError, columns] of [["EXPIRED", { expiresAt: ago(1000) }], ["CLAIM_LIMIT", { status: "claimed", claims: 1, claimedAt: ago(120_000) }]]) {
    const id = await enqueue("otp");

    await h.setColumns("sms-messages", id, columns);
    broken = true;
    await h.claim();
    assert.equal(broken, false, "the hook failed");

    const row = await h.message(id);

    // With transactions the message is still claimed, and a later call ends it.
    assert.deepEqual([row.status, row.lastError, row.tokens], [transactions ? "claimed" : "failed", lastError, null]);

    if (transactions) await h.setColumns("sms-messages", id, { claimedAt: ago(120_000) });
    await h.claim();

    const ended = await h.message(id);

    assert.deepEqual([ended.status, ended.lastError, ended.tokens], ["failed", lastError, null]);
  }
});

test("a sensitive message whose report is interrupted keeps no tokens once it has ended", async () => {
  for (const [result, status, lastError] of [[{ outcome: "sent" }, "sent", null], [{ outcome: "failed", code: "INVALID_RECEPTOR" }, "failed", "INVALID_RECEPTOR"]]) {
    const id = await enqueue("otp");

    await failReport(id, result);

    const row = await h.message(id);

    // With transactions nothing of the report is stored: the worker can report again.
    if (transactions) assert.deepEqual([row.status, row.lastError, row.tokens], ["claimed", null, { token: "4821" }]);
    else assert.deepEqual([row.status, row.lastError, row.tokens], [status, lastError, null]);
  }
});

test("a report under an old lease clears no tokens", async () => {
  const id = await enqueue("otp");
  const { provider } = await h.claim();

  await h.client.sms.reportMessage({ messageId: id, claimedAt: ago(5000), providerId: provider.providerId, providerType: provider.providerType, result: { outcome: "sent" } });

  const row = await h.message(id);

  assert.deepEqual([row.status, row.tokens], ["claimed", { token: "4821" }]);
});
