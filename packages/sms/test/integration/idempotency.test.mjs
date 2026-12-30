import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { commitTransaction, initTransaction, killTransaction } from "payload";

import { enqueueSms } from "../../dist/payload/index.js";
import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

import { setup } from "./fixture.mjs";
import { templates } from "./templates.mjs";

const onPostgres = process.env.NEXLOAD_TEST_DB === "postgres";
const h = await setup();

test.after(() => h.destroy());

const notice = (token = "A") => ({ template: "notice", to: "09121234567", tokens: { token } });
const withKey = (key) => h.find("sms-messages", { idempotencyKey: { equals: key } });
const countRows = async (payload) => (await payload.count({ collection: "sms-messages" })).totalDocs;

/** A request with an open transaction. One that a failed test leaves open would block the tests after it. */
async function openRequest(t) {
  const req = await h.req();

  await initTransaction(req);
  t.after(() => killTransaction(req));

  return req;
}

/** The columns of a row as the database driver returns them. */
async function rawRow(id) {
  const { db } = h.payload;
  const table = db.tables.sms_messages;
  const [row] = await db.drizzle.select().from(table).where(db.operators.equals(table.id, id));

  return row;
}

/** Runs `replacement` for the next `payload.db.findOne` instead of the original, which it gets as its first argument. */
function onNextFindOne(replacement) {
  const { db } = h.payload;
  const original = db.findOne;

  db.findOne = function findOne(...args) {
    db.findOne = original;

    return replacement(() => original.apply(this, args));
  };
}

test("the same key queues one message", async () => {
  const first = await h.enqueue(notice("A"), { idempotencyKey: "order-1" });

  assert.equal(first.queued, true);
  // The content is not compared.
  assert.deepEqual(await h.enqueue(notice("B"), { idempotencyKey: "order-1" }), { queued: false, reason: "duplicate", id: first.id });

  const rows = await withKey("order-1");

  assert.deepEqual(rows.map((row) => [String(row.id), row.tokens.token]), [[first.id, "A"]]);
  assert.equal((await h.enqueue(notice(), { idempotencyKey: "order-2" })).queued, true);

  for (const options of [undefined, {}, { idempotencyKey: undefined }]) {
    const { queued, id } = await h.enqueue(notice(), options);

    assert.equal(queued, true);
    assert.equal((await h.message(id)).idempotencyKey, null);
  }
});

test("a key is taken as it is written", async () => {
  for (const key of ["null", " ", "ORDER-1", "%", "it's \"x\", y", "k".repeat(200), "سفارش-۱"]) {
    const first = await h.enqueue(notice(), { idempotencyKey: key });

    assert.equal(first.queued, true, key);
    assert.deepEqual(await h.enqueue(notice(), { idempotencyKey: key }), { queued: false, reason: "duplicate", id: first.id });
    assert.equal((await h.message(first.id)).idempotencyKey, key);
  }
});

test("a failed message keeps its key", async () => {
  const { id } = await h.enqueue(notice(), { idempotencyKey: "failed" });

  await h.setColumns("sms-messages", id, { status: "failed", nextAttemptAt: null });
  assert.deepEqual(await h.enqueue(notice(), { idempotencyKey: "failed" }), { queued: false, reason: "duplicate", id });
});

test("a duplicate leaves the transaction usable", async (t) => {
  const before = await countRows(h.payload);
  const req = await openRequest(t);
  const first = await enqueueSms(req, notice(), { idempotencyKey: "in-transaction" });

  assert.deepEqual(await enqueueSms(req, notice(), { idempotencyKey: "in-transaction" }), { queued: false, reason: "duplicate", id: first.id });
  assert.equal((await enqueueSms(req, notice())).queued, true);
  await commitTransaction(req);
  assert.equal(await countRows(h.payload), before + 2);
});

test("a rolled-back message frees its key", async (t) => {
  const req = await openRequest(t);

  assert.equal((await enqueueSms(req, notice(), { idempotencyKey: "rolled-back" })).queued, true);
  await killTransaction(req);
  assert.equal((await withKey("rolled-back")).length, 0);
  assert.equal((await h.enqueue(notice(), { idempotencyKey: "rolled-back" })).queued, true);
});

test("two transactions with one key", async (t) => {
  for (const [key, end, expected] of [["race-commit", commitTransaction, "duplicate"], ["race-rollback", killTransaction, "queued"]]) {
    const first = await openRequest(t);
    const { id } = await enqueueSms(first, notice(), { idempotencyKey: key });
    let second;
    let pending;

    // SQLite has one writer: its second transaction starts after the first one.
    if (onPostgres) {
      second = await openRequest(t);
      pending = enqueueSms(second, notice(), { idempotencyKey: key });
      assert.equal(await Promise.race([pending, sleep(200, "waits")]), "waits");
    }

    await end(first);
    second ??= await openRequest(t);

    const result = await (pending ?? enqueueSms(second, notice(), { idempotencyKey: key }));

    await commitTransaction(second);

    if (expected === "duplicate") assert.deepEqual(result, { queued: false, reason: "duplicate", id });
    else assert.equal(result.queued, true);

    assert.deepEqual((await withKey(key)).map((row) => String(row.id)), [result.id]);
  }
});

test("calls at once without a transaction", async () => {
  const results = await Promise.all(Array.from({ length: 5 }, () => h.enqueue(notice(), { idempotencyKey: "at-once" })));
  const queued = results.filter((result) => result.queued);

  assert.equal(queued.length, 1);
  assert.deepEqual(results.filter((result) => !result.queued), Array(4).fill({ queued: false, reason: "duplicate", id: queued[0].id }));
  assert.deepEqual((await withKey("at-once")).map((row) => String(row.id)), [queued[0].id]);
});

test("a keyed row equals one without a key", async () => {
  /** The format of a time. SQLite stores text; a Postgres column has one format and drops the zeros at the end. */
  const shape = (value) => (onPostgres ? typeof value : String(value).replaceAll(/\d/g, "0"));
  const lifetime = (doc) => (doc.expiresAt === null ? null : Date.parse(doc.expiresAt) - Date.parse(doc.nextAttemptAt));

  for (const [index, template] of ["notice", "otp", "timed"].entries()) {
    const input = { template, to: "+989121234567", tokens: { token: "4821" } };
    const plain = await rawRow((await h.enqueue(input)).id);
    const keyed = await rawRow((await h.enqueue(input, { idempotencyKey: `equal-${index}` })).id);
    const { id: plainId, idempotencyKey: noKey, createdAt: c1, updatedAt: u1, nextAttemptAt: n1, expiresAt: e1, ...plainRest } = plain;
    const { id: keyedId, idempotencyKey: key, createdAt: c2, updatedAt: u2, nextAttemptAt: n2, expiresAt: e2, ...keyedRest } = keyed;

    assert.notEqual(plainId, keyedId);
    assert.deepEqual([noKey, key], [null, `equal-${index}`]);
    assert.deepEqual(keyedRest, plainRest);
    assert.deepEqual([c2, u2, n2, e2].map(shape), [c1, u1, n1, e1].map(shape));

    const doc = await h.message(keyedId);

    assert.equal(lifetime(doc), lifetime(await h.message(plainId)));
    for (const time of [doc.createdAt, doc.updatedAt, doc.nextAttemptAt]) assert.ok(Math.abs(Date.now() - Date.parse(time)) < 10_000, time);
    assert.equal(doc.sensitive, template === "otp");
    assert.deepEqual(doc.tokens, template === "notice" ? { token: "4821", token10: "" } : { token: "4821" });
  }

  assert.equal(lifetime((await withKey("equal-2"))[0]), 120_000);
});

test("a keyed message has the time of the call, not of its transaction", async (t) => {
  const req = await openRequest(t);

  // On Postgres the clock of a transaction stands still from its first statement.
  await req.payload.count({ collection: "sms-messages", req });
  await sleep(50);

  const before = Date.now();
  const { id } = await enqueueSms(req, notice(), { idempotencyKey: "late" });

  await commitTransaction(req);

  const { createdAt, updatedAt } = await h.message(id);

  assert.ok(Date.parse(createdAt) >= before, createdAt);
  assert.equal(updatedAt, createdAt);
});

test("the worker sends a keyed message", async () => {
  await h.provider();

  const outbox = [];
  const sms = createSmsServer({ cms: h.client, sealPrivateKeys: [h.keys.privateKey], adapters: [mockSmsAdapter({ outbox })], templates, logger: h.logger });
  const { id } = await h.enqueue({ template: "otp", to: "09121234999", tokens: { token: "5930" } }, { idempotencyKey: "sent" });

  await h.setColumns("sms-messages", id, { nextAttemptAt: new Date(Date.now() - 86_400_000).toISOString() });
  await sms.worker().tick();

  const row = await h.message(id);

  assert.deepEqual(outbox.filter((sent) => sent.receptor === "09121234999").map((sent) => sent.tokens), [{ token: "5930" }]);
  assert.deepEqual([row.status, row.tokens, row.idempotencyKey], ["sent", null, "sent"]);
});

test("a refused message does not use its key", async () => {
  const options = { idempotencyKey: "refused" };

  assert.deepEqual(await h.enqueue({ ...notice(), to: "021-1234" }, options), { queued: false, reason: "invalid-receptor" });
  assert.equal((await h.enqueue(notice(), options)).queued, true);
});

test("a wrong key is refused", async () => {
  const before = await countRows(h.payload);

  for (const idempotencyKey of ["", "k".repeat(201), 5, null]) {
    // Also for a message that would not be queued.
    for (const to of ["09121234567", "021-1234"]) {
      await assert.rejects(h.enqueue({ ...notice(), to }, { idempotencyKey }), { name: "TypeError", message: "enqueueSms: idempotencyKey must be a string of 1 to 200 characters." });
    }
  }

  assert.equal(await countRows(h.payload), before);
});

test("a message that is deleted during the call frees its key", async () => {
  const { id } = await h.enqueue(notice(), { idempotencyKey: "deleted" });

  onNextFindOne(async (find) => {
    await h.payload.delete({ collection: "sms-messages", id });

    return find();
  });

  const again = await h.enqueue(notice("B"), { idempotencyKey: "deleted" });

  assert.equal(again.queued, true);
  // SQLite can give the id of the deleted row to the new one.
  assert.deepEqual((await withKey("deleted")).map((row) => [String(row.id), row.tokens.token]), [[again.id, "B"]]);
});

test("a key whose message is not found is an error", async () => {
  await h.enqueue(notice(), { idempotencyKey: "never-found" });
  onNextFindOne(async () => {
    onNextFindOne(async () => null);

    return null;
  });
  await assert.rejects(h.enqueue(notice(), { idempotencyKey: "never-found" }), { message: "enqueueSms: another message has the idempotency key, but it was not found." });
});

test("a database without SQL tables is refused", async () => {
  const req = await h.req();
  const { payload } = h;
  const withoutSql = Object.create(payload, { db: { value: { name: "other" } } });

  await assert.rejects(enqueueSms(Object.create(req, { payload: { value: withoutSql } }), notice(), { idempotencyKey: "no-sql" }), { name: "TypeError", message: /requires a SQL database adapter/ });
});

test("the key is never logged", async () => {
  await h.enqueue(notice(), { idempotencyKey: "secret-key-7f3a" });
  const duplicate = await h.enqueue(notice(), { idempotencyKey: "secret-key-7f3a" });

  const entry = h.logs.find((log) => log.event === "sms.message.duplicate_skipped" && log.messageId === duplicate.id);

  assert.equal(entry?.template, "notice");
  assert.doesNotMatch(JSON.stringify(h.logs), /secret-key-7f3a/);
});
