import assert from "node:assert/strict";
import test from "node:test";

import { purgeSmsMessages } from "../../dist/payload/index.js";

import { setup } from "./fixture.mjs";

const DAY = 86_400_000;
const PURGED = "sms.messages.purged";

const messageField = (required) => ({ name: "message", type: "relationship", relationTo: "sms-messages", required });

/** Collections of the host whose rows point to a message. */
const withReceipts = (config) => ({
  ...config,
  collections: [...config.collections, { slug: "receipts", fields: [messageField(false)] }, { slug: "invoices", fields: [messageField(true)] }],
});

const h = await setup({ pluginOptions: { retention: { sentMs: DAY } }, configure: withReceipts });

test.after(() => h.destroy());
test.beforeEach(() => h.payload.db.deleteMany({ collection: "sms-messages", where: {} }));

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const purge = async (options, harness = h) => purgeSmsMessages(await harness.req(), options);
const ids = async (harness = h) => (await harness.find("sms-messages")).map((message) => String(message.id)).sort();
const lastLog = () => h.logs.filter((entry) => entry.event === PURGED).at(-1);

/** A message in `status` whose last change was `age` ms ago. */
async function message(status, age, { harness = h, options } = {}) {
  const { id } = await harness.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } }, options);

  await harness.setColumns("sms-messages", id, { status, updatedAt: ago(age) });

  return id;
}

test("only finished messages past their time go", async () => {
  const oldSent = await message("sent", 2 * DAY);
  const kept = [];

  for (const status of ["failed", "queued", "claimed"]) kept.push(await message(status, 2 * DAY));
  for (const status of ["sent", "failed", "queued", "claimed"]) kept.push(await message(status, DAY / 2));

  assert.deepEqual(await purge(), { deleted: 1, more: false });
  assert.deepEqual(await ids(), kept.sort());
  assert.equal(kept.includes(oldSent), false);

  const { level, deleted, more } = lastLog();

  assert.deepEqual([level, deleted, more], ["info", 1, false]);
  assert.deepEqual(await purge(), { deleted: 0, more: false });
  assert.equal(lastLog().level, "debug");
});

test("each status has its own time", async () => {
  // Without the collection of the host: Payload pushes a schema only when it differs from that of the boot before.
  const both = await setup({ pluginOptions: { retention: { sentMs: DAY, failedMs: 3 * DAY } } });

  try {
    const kept = [];

    await message("sent", 2 * DAY, { harness: both });
    await message("failed", 4 * DAY, { harness: both });
    kept.push(await message("failed", 2 * DAY, { harness: both }), await message("sent", DAY / 2, { harness: both }), await message("queued", 9 * DAY, { harness: both }));

    assert.deepEqual(await purge({}, both), { deleted: 2, more: false });
    assert.deepEqual(await ids(both), kept.sort());
  } finally {
    await both.destroy();
  }
});

test("one call has a bound and takes the oldest first", async () => {
  const messages = [];

  for (let i = 0; i < 7; i++) messages.push(await message("sent", (9 - i) * DAY));

  assert.deepEqual(await purge({ batchSize: 2, maxBatches: 2 }), { deleted: 4, more: true });
  assert.deepEqual(await ids(), messages.slice(4).sort());
  assert.deepEqual(await purge({ batchSize: 2, maxBatches: 2 }), { deleted: 3, more: false });
});

test("nothing is left when the last batch was full", async () => {
  for (let i = 0; i < 4; i++) await message("sent", 2 * DAY);

  assert.deepEqual(await purge({ batchSize: 2, maxBatches: 2 }), { deleted: 4, more: false });
});

test("a message that an admin queued again stays", async () => {
  const failedToo = await setup({ pluginOptions: { retention: { failedMs: DAY } }, configure: withReceipts });
  const { db } = failedToo.payload;
  const { find } = db;

  try {
    const retried = await message("failed", 3 * DAY, { harness: failedToo });

    await message("failed", 2 * DAY, { harness: failedToo });
    // The admin acts after the purge has read the old messages and before it deletes them.
    db.find = async (args) => {
      const found = await find.call(db, args);

      if (args.collection === "sms-messages" && found.docs.length > 0) {
        db.find = find;
        assert.equal((await failedToo.adminPost("sms-messages", "retry", retried, failedToo.admin)).status, 200);
      }

      return found;
    };

    assert.deepEqual(await purge({}, failedToo), { deleted: 1, more: false });
    assert.deepEqual(await ids(failedToo), [retried]);
    assert.equal((await failedToo.message(retried)).status, "queued");
  } finally {
    db.find = find;
    await failedToo.destroy();
  }
});

test("a host row that points to a message stays", async () => {
  const id = await message("sent", 2 * DAY);
  const [{ id: messageId }] = await h.find("sms-messages");
  const receipt = await h.payload.create({ collection: "receipts", data: { message: messageId }, depth: 0 });

  assert.equal(String(messageId), id);
  assert.deepEqual(await purge(), { deleted: 1, more: false });

  const [row] = await h.find("receipts", { id: { equals: receipt.id } });

  assert.equal(row.message, null);
});

test("a message that a required field of the host needs is not deleted", async () => {
  await message("sent", 2 * DAY);

  const [{ id: messageId }] = await h.find("sms-messages");
  const invoice = await h.payload.create({ collection: "invoices", data: { message: messageId }, depth: 0 });

  await assert.rejects(purge());
  assert.equal((await ids()).length, 1);
  await h.payload.delete({ collection: "invoices", id: invoice.id });
  assert.deepEqual(await purge(), { deleted: 1, more: false });
});

test("a deleted row frees its idempotency key", async () => {
  const options = { idempotencyKey: "order-1-paid" };
  const first = await message("sent", 2 * DAY, { options });
  const again = () => h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } }, options);

  assert.deepEqual(await again(), { queued: false, reason: "duplicate", id: first });
  await purge();
  assert.equal((await again()).queued, true);
});

test("a wrong bound is refused before anything is deleted", async () => {
  await message("sent", 2 * DAY);

  for (const options of [{ batchSize: 0 }, { batchSize: 5001 }, { batchSize: 1.5 }, { batchSize: "10" }, { maxBatches: 0 }, { maxBatches: Number.NaN }, { maxBatches: Infinity }]) {
    const name = Object.keys(options)[0];

    await assert.rejects(purge(options), (error) => error instanceof TypeError && error.message.includes(name), JSON.stringify(options));
  }

  assert.equal((await ids()).length, 1);
});
