import assert from "node:assert/strict";
import test, { after } from "node:test";

import { initTransaction, killTransaction } from "payload";

import { claimField, claimLease, claimUnset, endLease, holdRow, touchRow, transition, withTransaction } from "../../dist/index.js";

import { JOBS, onPostgres, OWNERS, setup, usesTransactions } from "./fixture.mjs";

const h = await setup();
const plain = await setup({ transactions: false });

after(async () => {
  await h.destroy();
  await plain.destroy();
});

const NEEDS_TRANSACTION = { name: "TypeError", message: /needs an open transaction/ };
const PAST = "2026-12-14T10:00:00.000Z";

const at = (ms) => new Date(Date.parse(PAST) + ms);

async function createOwner() {
  return h.payload.create({ collection: OWNERS, data: { name: "owner" }, depth: 0 });
}

test("holdRow refuses without a real transaction", async () => {
  assert.equal(await usesTransactions(plain.payload), false);

  const job = await plain.create({ updatedAt: PAST });
  const req = await plain.req();

  await assert.rejects(
    withTransaction(req, () => holdRow(req, JOBS, job.id, ["queued"])),
    NEEDS_TRANSACTION,
  );
  assert.deepEqual(await plain.read(job.id), job);
});

test("holdRow refuses when the named session has ended", async () => {
  assert.equal(await usesTransactions(h.payload), true);

  const job = await h.create({ updatedAt: PAST });
  const req = await h.req();

  req.transactionID = await h.payload.db.beginTransaction();
  await h.payload.db.rollbackTransaction(req.transactionID);

  await assert.rejects(holdRow(req, JOBS, job.id, ["queued"]), NEEDS_TRANSACTION);
  assert.deepEqual(await h.read(job.id), job);
});

test("holdRow waits for a transactionID that is still a promise", async () => {
  const job = await h.create({ updatedAt: PAST });
  const req = await h.req();
  const pending = h.payload.db.beginTransaction();

  req.transactionID = pending;
  assert.equal(await holdRow(req, JOBS, job.id, ["queued"]), true);
  await h.payload.db.rollbackTransaction(await pending);

  // The update went to the transaction, so the rollback took it back.
  assert.deepEqual(await h.read(job.id), job);
});

test("holdRow reports a row in another status and a missing row", async () => {
  const job = await h.create();
  const req = await h.req();

  await withTransaction(req, async () => {
    assert.equal(await holdRow(req, JOBS, job.id, ["sent"]), false);
    assert.equal(await holdRow(req, JOBS, job.id + 1000, ["queued"]), false);
  });
});

test("two transactions that hold one row add up", async (t) => {
  // A boot of its own: on SQLite, a connection that was refused as busy fails the next transactions too.
  const own = await setup();

  t.after(own.destroy);

  const job = await own.create();
  const add = async () => {
    const req = await own.req();

    await withTransaction(req, async () => {
      assert.equal(await holdRow(req, JOBS, job.id, ["queued"]), true);

      const { total } = await own.payload.findByID({ collection: JOBS, id: job.id, depth: 0, req });

      await own.payload.update({ collection: JOBS, id: job.id, data: { total: total + 1 }, depth: 0, req });
    });
  };
  const results = await Promise.allSettled([add(), add()]);
  const fulfilled = results.filter((result) => result.status === "fulfilled").length;

  // SQLite refuses a second writer as busy instead of letting it wait.
  if (onPostgres()) assert.equal(fulfilled, 2);
  assert.ok(fulfilled > 0);
  assert.equal((await own.read(job.id)).total, fulfilled);
});

test("claimField changes a group column once", async () => {
  const job = await plain.create();
  const claim = async () => claimField(await plain.req(), JOBS, job.id, "delivery_status", ["pending"], "queued");
  const results = await Promise.all([claim(), claim()]);

  assert.deepEqual(results.toSorted(), [false, true]);
  assert.equal((await plain.read(job.id)).delivery.status, "queued");
  assert.equal((await plain.read(job.id)).status, "queued");
});

test("claimField leaves updatedAt and every other field alone", async () => {
  const owner = await createOwner();
  const job = await h.create({
    claimedAt: PAST,
    claims: 2,
    note: "keep",
    tags: ["a", "b"],
    owner: owner.id,
    items: [{ name: "one" }, { name: "two" }],
    total: 5,
    updatedAt: PAST,
  });

  assert.equal(job.updatedAt, PAST);
  assert.equal(await claimField(await h.req(), JOBS, job.id, "delivery_status", ["pending", "queued"], "delivered"), true);
  assert.deepEqual(await h.read(job.id), { ...job, delivery: { status: "delivered" } });
  assert.equal(await claimField(await h.req(), JOBS, job.id, "status", [], "sent"), false);
  assert.equal(await claimField(await h.req(), JOBS, job.id, "status", ["queued"], "sent"), true);
  assert.deepEqual(await h.read(job.id), { ...job, delivery: { status: "delivered" }, status: "sent" });
});

test("a field in tabs and nested groups is found by its column key", async () => {
  const cases = {
    plain: (value) => ({ plain: value }),
    shipping_state: (value) => ({ shipping: { state: value } }),
    billing_card_state: (value) => ({ billing: { card: { state: value } } }),
    billing_card_mark: (value) => ({ billing_card: { mark: value } }),
  };

  for (const [field, stored] of Object.entries(cases)) {
    const job = await h.create({ updatedAt: PAST });

    assert.equal(await claimUnset(await h.req(), JOBS, job.id, field, "first"), true, field);
    assert.equal(await claimField(await h.req(), JOBS, job.id, field, ["other"], "second"), false, field);
    assert.deepEqual(await h.read(job.id), { ...job, ...stored("first") });
    assert.equal(await claimField(await h.req(), JOBS, job.id, field, ["first"], "second"), true, field);
    assert.deepEqual(await h.read(job.id), { ...job, ...stored("second") });
  }
});

test("a string id of a numeric row names the same row", async () => {
  const job = await h.create();

  assert.equal(await claimField(await h.req(), JOBS, String(job.id), "status", ["queued"], "sent"), true);
  assert.equal((await h.read(job.id)).status, "sent");
});

test("a field that is not one column is a TypeError and writes nothing", async () => {
  const job = await h.create({ tags: ["a"], items: [{ name: "one" }], updatedAt: PAST });

  for (const field of ["missing", "tags", "title", "related", "shipping", "billing_card", "items", "items_name", "delivery", "delivery_missing", "delivery.status"]) {
    const error = { name: "TypeError", message: new RegExp(`no column "${field}" on "kit-jobs"`) };

    await assert.rejects(claimField(await h.req(), JOBS, job.id, field, ["a"], "b"), error);
    await assert.rejects(claimUnset(await h.req(), JOBS, job.id, field, "b"), error);
  }
  assert.deepEqual(await h.read(job.id), job);
});

test("touchRow bumps updatedAt only, and only in the given statuses", async () => {
  const job = await plain.create({ note: "keep", updatedAt: PAST });

  assert.equal(await touchRow(await plain.req(), JOBS, job.id, ["sent"]), false);
  assert.deepEqual(await plain.read(job.id), job);
  assert.equal(await touchRow(await plain.req(), JOBS, job.id, ["sent", "queued"]), true);

  const touched = await plain.read(job.id);

  assert.ok(touched.updatedAt > PAST);
  assert.deepEqual({ ...touched, updatedAt: PAST }, job);
});

test("claimUnset: won, lost, wrong status, empty string", async () => {
  const [first, second] = [await createOwner(), await createOwner()];
  const cases = [
    { field: "note", value: "won", other: "lost", stored: "won" },
    { field: "claimedAt", value: PAST, other: at(1).toISOString(), stored: PAST },
    { field: "owner", value: String(first.id), other: String(second.id), stored: first.id },
  ];

  for (const { field, value, other, stored } of cases) {
    const job = await h.create({ updatedAt: PAST });

    assert.equal(await claimUnset(await h.req(), JOBS, job.id, field, value, ["sent"]), false, `${field}: wrong status`);
    assert.equal(await claimUnset(await h.req(), JOBS, job.id, field, value, ["queued"]), true, `${field}: won`);
    assert.equal(await claimUnset(await h.req(), JOBS, job.id, field, other), false, `${field}: lost`);
    assert.deepEqual(await h.read(job.id), { ...job, [field]: stored });
  }

  // An empty string is a value: the field is set.
  const empty = await h.create({ note: "" });

  assert.equal(await claimUnset(await h.req(), JOBS, empty.id, "note", "won"), false);
  assert.equal((await h.read(empty.id)).note, "");
});

test("claimUnset: two at once have one winner", async () => {
  const job = await plain.create();
  const claim = async (value) => ({ value, won: await claimUnset(await plain.req(), JOBS, job.id, "note", value) });
  const results = await Promise.all([claim("a"), claim("b")]);
  const winners = results.filter((result) => result.won);

  assert.equal(winners.length, 1);
  assert.equal((await plain.read(job.id)).note, winners[0].value);
});

test("endLease ends only the lease that the caller holds", async () => {
  const claimed = await h.create({ status: "claimed", claimedAt: PAST, note: "before" });

  assert.equal(await endLease(await h.req(), JOBS, claimed.id, at(1).toISOString(), { status: "sent", note: "after" }), null);
  assert.deepEqual(await h.read(claimed.id), claimed);

  const doc = await endLease(await h.req(), JOBS, claimed.id, PAST, { status: "sent", note: "after" });

  assert.equal(doc.id, claimed.id);
  assert.equal(doc.status, "sent");
  assert.equal(doc.note, "after");
  assert.deepEqual(await h.read(claimed.id), doc);

  assert.equal(await endLease(await h.req(), JOBS, claimed.id, PAST, { status: "failed", note: "late" }), null);
  assert.deepEqual(await h.read(claimed.id), doc);
});

test("transition moves a row once and applies its data", async () => {
  const job = await h.create();
  const doc = await transition(await h.req(), JOBS, job.id, ["queued", "claimed"], { status: "sent", note: "done" });

  assert.equal(doc.status, "sent");
  assert.equal(doc.note, "done");
  assert.equal(await transition(await h.req(), JOBS, job.id, "queued", { status: "failed", note: "late" }), null);
  assert.deepEqual(await h.read(job.id), doc);
});

test("claimLease takes queued and expired rows only", async () => {
  const now = at(60_000);
  const cutoff = at(0);
  const cases = [
    { data: { status: "queued" }, won: true },
    { data: { status: "claimed", claimedAt: at(-1).toISOString() }, won: true },
    { data: { status: "claimed", claimedAt: at(0).toISOString() }, won: false },
    { data: { status: "claimed", claimedAt: at(1).toISOString() }, won: false },
    { data: { status: "sent", claimedAt: at(-1).toISOString() }, won: false },
  ];

  for (const { data, won } of cases) {
    const job = await h.create({ ...data, updatedAt: PAST });

    assert.equal(await claimLease(await h.req(), JOBS, job.id, now, cutoff), won, JSON.stringify(data));
    assert.deepEqual(await h.read(job.id), won ? { ...job, status: "claimed", claimedAt: now.toISOString() } : job);
  }
});

test("a rolled-back request undoes the update", async () => {
  const updates = {
    claimField: (req, id) => claimField(req, JOBS, id, "status", ["queued"], "sent"),
    touchRow: (req, id) => touchRow(req, JOBS, id, ["queued"]),
    claimUnset: (req, id) => claimUnset(req, JOBS, id, "note", "won"),
  };

  for (const [name, update] of Object.entries(updates)) {
    const job = await h.create({ updatedAt: PAST });
    const req = await h.req();

    await initTransaction(req);
    assert.equal(await update(req, job.id), true, name);
    await killTransaction(req);
    assert.deepEqual(await h.read(job.id), job, name);
  }
});
