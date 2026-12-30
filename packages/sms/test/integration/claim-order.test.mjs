import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

/** The batch size of the worker with its default options. */
const LIMIT = 9;
const LEASE_MS = 60_000;

const STUCK_RECEPTOR = "09120000099";

/** A hook of the host that refuses to end one message, with an error that holds the values of its query, as a database error does. */
function refuseToEnd({ data, originalDoc }) {
  if (data.lastError === "EXPIRED" && originalDoc?.receptor === STUCK_RECEPTOR) {
    throw Object.assign(new Error(`Failed query: update ... params: ${STUCK_RECEPTOR}`, { cause: new Error("database is busy") }), { query: "update ...", params: [STUCK_RECEPTOR] });
  }

  return data;
}

const h = await setup({
  configure: (config) => ({
    ...config,
    collections: config.collections.map((collection) => (collection.slug === "sms-messages" ? { ...collection, hooks: { beforeChange: [refuseToEnd] } } : collection)),
  }),
});

test.before(() => h.provider());
test.beforeEach(() => h.payload.delete({ collection: "sms-messages", where: { id: { exists: true } }, depth: 0 }));
test.after(() => h.destroy());

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const claimIds = async () => (await h.claim(LEASE_MS, LIMIT)).messages.map((message) => message.messageId);
const report = (message, provider, result) =>
  h.client.sms.reportMessage({ messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result });

async function enqueue(count, template = "notice") {
  const ids = [];

  for (let i = 0; i < count; i++) ids.push((await h.enqueue({ template, to: "09121234567", tokens: { token: String(i) } })).id);

  return ids;
}

test("expired messages take no place in the batch", async () => {
  const expired = await enqueue(150, "timed");

  for (const id of expired) await h.setColumns("sms-messages", id, { expiresAt: ago(1000) });

  const [fresh] = await enqueue(1);
  const failed = () => h.find("sms-messages", { lastError: { equals: "EXPIRED" } }).then((rows) => rows.length);

  assert.deepEqual(await claimIds(), [fresh]);
  assert.equal(await failed(), 100);
  assert.deepEqual(await claimIds(), []);
  assert.equal(await failed(), 150);
});

test("held messages go behind newer ones", async () => {
  const held = await enqueue(30);
  const { provider, messages } = await h.claim();

  for (const message of messages) await report(message, provider, { outcome: "retry", code: "PROVIDER_ACCOUNT" });

  const [fresh] = await enqueue(1);

  await h.setColumns("sms-messages", fresh, { nextAttemptAt: ago(5000) });
  for (const id of held) await h.setColumns("sms-messages", id, { nextAttemptAt: ago(1000) });

  const batch = await claimIds();

  assert.equal(batch.length, LIMIT);
  assert.equal(batch[0], fresh);
});

test("a batch never exceeds its limit and follows nextAttemptAt", async () => {
  const ids = await enqueue(20);

  // The message that was queued last is due first.
  for (const [index, id] of ids.entries()) await h.setColumns("sms-messages", id, { nextAttemptAt: ago(1000 * (index + 1)) });

  const batches = [await claimIds(), await claimIds(), await claimIds(), await claimIds()];

  assert.deepEqual(batches.map((batch) => batch.length), [9, 9, 2, 0]);
  assert.deepEqual(batches.flat(), ids.toReversed());
});

test("a finished message has no next attempt", async () => {
  const [sent, failed, spent, late] = [...(await enqueue(3)), ...(await enqueue(1, "timed"))];
  const { provider, messages } = await h.claim();
  const messageOf = (id) => messages.find((message) => message.messageId === id);

  await report(messageOf(sent), provider, { outcome: "sent" });
  await report(messageOf(failed), provider, { outcome: "failed", code: "INVALID_TOKENS" });
  await h.setColumns("sms-messages", spent, { claims: 8, claimedAt: ago(120_000) });
  await h.setColumns("sms-messages", late, { expiresAt: ago(1000), claimedAt: ago(120_000) });
  await h.claim();

  const states = await Promise.all([sent, failed, spent, late].map((id) => h.message(id)));

  assert.deepEqual(states.map((row) => [row.status, row.lastError, row.nextAttemptAt]), [
    ["sent", null, null],
    ["failed", "INVALID_TOKENS", null],
    ["failed", "CLAIM_LIMIT", null],
    ["failed", "EXPIRED", null],
  ]);

  await h.adminPost("sms-messages", "retry", failed, h.admin);
  assert.ok(Date.parse((await h.message(failed)).nextAttemptAt) <= Date.now());
});

test("a retry that ends the message leaves no next attempt", async () => {
  const [lastTry, noTime, held] = [...(await enqueue(1)), ...(await enqueue(2, "timed"))];
  const { provider, messages } = await h.claim();
  const messageOf = (id) => messages.find((message) => message.messageId === id);

  await h.setColumns("sms-messages", lastTry, { tries: 2 });
  for (const id of [noTime, held]) await h.setColumns("sms-messages", id, { expiresAt: new Date(Date.now() + 5000).toISOString() });
  await report(messageOf(lastTry), provider, { outcome: "retry", code: "PROVIDER_ERROR" });
  await report(messageOf(noTime), provider, { outcome: "retry", code: "PROVIDER_ERROR" });
  await report(messageOf(held), provider, { outcome: "retry", code: "PROVIDER_ACCOUNT" });

  for (const id of [lastTry, noTime, held]) {
    const row = await h.message(id);

    assert.deepEqual([row.status, row.nextAttemptAt], ["failed", null]);
  }
});

test("one message that cannot be ended does not stop the others", async () => {
  const { id: stuck } = await h.enqueue({ template: "otp", to: STUCK_RECEPTOR, tokens: { token: "1" } });
  const [expired] = await enqueue(1, "otp");

  for (const id of [stuck, expired]) await h.setColumns("sms-messages", id, { expiresAt: ago(1000) });

  const [fresh] = await enqueue(1);

  assert.deepEqual(await claimIds(), [fresh]);

  const ended = await h.message(expired);
  const failures = h.logs.filter((entry) => entry.event === "sms.messages.end_failed");

  assert.deepEqual([ended.status, ended.tokens], ["failed", null]);
  assert.equal((await h.message(stuck)).status, "claimed", "it is tried again after its lease");
  assert.deepEqual(failures.map((entry) => [entry.level, entry.failed, entry.messageIds, entry.err.message]), [["error", 1, [stuck], "database is busy"]]);
  assert.doesNotMatch(JSON.stringify(h.logs), new RegExp(STUCK_RECEPTOR));
});
