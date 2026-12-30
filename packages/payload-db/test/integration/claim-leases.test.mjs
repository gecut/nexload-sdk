import assert from "node:assert/strict";
import test, { after } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { initTransaction, killTransaction } from "payload";

import { claimLease, claimLeases } from "../../dist/index.js";

import { JOBS, onPostgres, setup } from "./fixture.mjs";

const h = await setup();
// SQLite refuses a second writer as busy when each claim has a transaction, so the claims run without one.
const plain = await setup({ transactions: false });

after(async () => {
  await h.destroy();
  await plain.destroy();
});

const PAST = "2026-12-14T10:00:00.000Z";

const at = (ms) => new Date(Date.parse(PAST) + ms);

const NOW = at(60_000);
const CUTOFF = at(0);
const CLAIMED = { status: "claimed", claimedAt: NOW.toISOString() };

const ids = (rows) => rows.map((row) => row.id);

async function createJobs(boot, count, data = {}) {
  const rows = [];

  // One after another: SQLite refuses a second transaction as busy.
  for (let index = 0; index < count; index += 1) rows.push(await boot.create({ updatedAt: PAST, ...data }));

  return rows;
}

async function claim(boot, rows, options) {
  return claimLeases(await boot.req(), JOBS, rows, NOW, CUTOFF, options);
}

/** Counts the UPDATE statements that `work` starts outside a transaction. */
async function countUpdates(boot, work) {
  const { drizzle } = boot.payload.db;
  const { update } = drizzle;
  let updates = 0;

  drizzle.update = (...args) => {
    updates += 1;
    return update.apply(drizzle, args);
  };

  try {
    return { result: await work(), updates };
  } finally {
    drizzle.update = update;
  }
}

/**
 * Runs `work` while an open transaction holds the lock that `lock` takes on the row. Fails when `work` takes a second,
 * because it then waits for the lock, which only the end of this function releases.
 */
async function whileLocked(id, lock, work) {
  const { db } = h.payload;
  const done = new AbortController();
  const session = await db.beginTransaction();

  try {
    await db.sessions[session].db.execute(`SELECT "id" FROM "${db.schemaName}"."kit_jobs" WHERE "id" = ${id} ${lock}`);

    await Promise.race([
      work(),
      sleep(1000, undefined, { signal: done.signal }).then(() => assert.fail("waited for the lock")),
    ]);
  } finally {
    done.abort();
    await db.rollbackTransaction(session);
  }
}

test("three workers that claim the same rows win each row once", async () => {
  for (let round = 0; round < 10; round += 1) {
    const rows = await createJobs(plain, 40);
    const lists = [rows, rows.toReversed(), rows];
    const won = await Promise.all(lists.map((list) => claim(plain, list, { counter: "claims" })));

    assert.equal(won.flat().length, rows.length);
    assert.deepEqual(new Set(won.flat()), new Set(ids(rows)));
  }
});

test("a claim changes status, claimedAt and the counter in one statement", async () => {
  const rows = await createJobs(plain, 9, { note: "keep" });
  const { result, updates } = await countUpdates(plain, () => claim(plain, rows, { counter: "claims" }));

  assert.deepEqual(result, ids(rows));
  assert.equal(updates, 1);
  for (const row of rows) assert.deepEqual(await plain.read(row.id), { ...row, ...CLAIMED, claims: 1 });
});

test("without a counter, one statement claims rows of any count and leaves it alone", async () => {
  const rows = [await plain.create({ claims: 2 }), await plain.create({ claims: null })];
  const { result, updates } = await countUpdates(plain, () => claim(plain, rows));

  assert.deepEqual(result, ids(rows));
  assert.equal(updates, 1);
  for (const row of rows) assert.deepEqual(await plain.read(row.id), { ...row, ...CLAIMED });
});

test("rows with different counters take one statement per value", async () => {
  const rows = [];

  for (const claims of [0, 3, null, 0]) rows.push(await plain.create({ claims }));
  assert.deepEqual(rows.map((row) => row.claims), [0, 3, null, 0]);

  const { result, updates } = await countUpdates(plain, () => claim(plain, rows, { counter: "claims" }));

  // The order of `rows`, not of the statements.
  assert.deepEqual(result, ids(rows));
  assert.equal(updates, 3);

  const stored = await Promise.all(rows.map((row) => plain.read(row.id)));

  assert.deepEqual(stored.map((row) => row.claims), [1, 4, 1, 1]);
});

test("a row whose counter moved since it was read is not claimed", async () => {
  const rows = [await plain.create({ claims: 1 }), await plain.create({ claims: null }), await plain.create({ claims: 1 })];
  const moved = rows.slice(0, 2);

  for (const row of moved) await plain.payload.update({ collection: JOBS, id: row.id, data: { claims: 2 }, depth: 0 });

  const before = await Promise.all(moved.map((row) => plain.read(row.id)));

  assert.deepEqual(await claim(plain, rows, { counter: "claims" }), [rows[2].id]);
  assert.deepEqual(await Promise.all(moved.map((row) => plain.read(row.id))), before);
});

test("only queued and expired rows are claimed", async () => {
  const cases = [
    { data: { status: "queued" }, won: true },
    { data: { status: "claimed", claimedAt: at(-1).toISOString() }, won: true },
    { data: { status: "claimed", claimedAt: at(0).toISOString() }, won: false },
    { data: { status: "claimed", claimedAt: at(1).toISOString() }, won: false },
    { data: { status: "sent", claimedAt: at(-1).toISOString() }, won: false },
  ];
  const rows = [];

  for (const { data } of cases) rows.push(await plain.create({ ...data, updatedAt: PAST }));

  assert.deepEqual(await claim(plain, rows, { counter: "claims" }), ids(rows.filter((_, index) => cases[index].won)));
  for (const [index, row] of rows.entries()) {
    assert.deepEqual(await plain.read(row.id), cases[index].won ? { ...row, ...CLAIMED, claims: 1 } : row);
  }
});

test("no rows run no statement, and one id twice is claimed once", async () => {
  const none = await countUpdates(plain, () => claim(plain, [], { counter: "claims" }));

  assert.deepEqual(none, { result: [], updates: 0 });

  const [job] = await createJobs(plain, 1);
  const twice = await countUpdates(plain, () => claim(plain, [job, job, { ...job, id: String(job.id) }], { counter: "claims" }));

  assert.deepEqual(twice, { result: [job.id], updates: 1 });
  assert.equal((await plain.read(job.id)).claims, 1);
});

test("string ids of numeric rows are found and returned as given", async () => {
  const rows = (await createJobs(plain, 3)).map((row) => ({ ...row, id: String(row.id) }));

  assert.deepEqual(await claim(plain, rows, { counter: "claims" }), ids(rows));
  for (const row of rows) assert.equal((await plain.read(row.id)).status, "claimed");
});

test("claimLease reports a claim under any spelling of the id that the database accepts", async () => {
  const [job] = await createJobs(plain, 1);

  assert.equal(await claimLease(await plain.req(), JOBS, `0${job.id}`, NOW, CUTOFF), true);
  assert.deepEqual(await plain.read(job.id), { ...job, ...CLAIMED });
});

test("a counter that is not a top-level number field, or not a number, is a TypeError and writes nothing", async () => {
  const [job] = await createJobs(plain, 1);

  for (const counter of ["missing", "note", "delivery_status"]) {
    await assert.rejects(claim(plain, [job], { counter }), { name: "TypeError", message: new RegExp(`"${counter}" is not a top-level number field of "kit-jobs"`) });
  }
  await assert.rejects(claim(plain, [job, { ...job, id: job.id + 1, claims: "1" }], { counter: "claims" }), { name: "TypeError", message: /"claims" of a row is not a number/ });
  assert.deepEqual(await plain.read(job.id), job);
});

test("a won claim counts as a write, so that the next read goes to the primary database", async () => {
  const { db } = plain.payload;
  const [job] = await createJobs(plain, 1);

  delete db.lastWriteTimestamp;
  assert.deepEqual(await claim(plain, [{ id: job.id + 1000 }]), []);
  assert.equal(db.lastWriteTimestamp, undefined);

  const before = Date.now();

  assert.deepEqual(await claim(plain, [job]), [job.id]);
  assert.ok(db.lastWriteTimestamp >= before);
});

test("Postgres: a row that another transaction holds is skipped at once", { skip: onPostgres() ? false : "SQLite has no row locks" }, async () => {
  const [held, free] = await createJobs(h, 2);

  await whileLocked(held.id, "FOR UPDATE", async () => {
    assert.deepEqual(await claim(h, [held, free], { counter: "claims" }), [free.id]);
    assert.equal(await claimLease(await h.req(), JOBS, held.id, NOW, CUTOFF), false);
  });

  assert.deepEqual(await h.read(held.id), held);
  assert.deepEqual(await claim(h, [held, free], { counter: "claims" }), [held.id]);
});

test("Postgres: a row that another transaction only refers to is claimed", { skip: onPostgres() ? false : "SQLite has no row locks" }, async () => {
  const [job] = await createJobs(h, 1);

  // The lock that an insert with a foreign key takes on the row that it names.
  await whileLocked(job.id, "FOR KEY SHARE", async () => {
    assert.deepEqual(await claim(h, [job], { counter: "claims" }), [job.id]);
  });
});

test("a claim rolls back with its transaction", async () => {
  const rows = [...(await createJobs(h, 2)), ...(await createJobs(h, 1, { claims: 3 }))];
  const req = await h.req();

  await initTransaction(req);
  assert.deepEqual(await claimLeases(req, JOBS, rows, NOW, CUTOFF, { counter: "claims" }), ids(rows));
  await killTransaction(req);

  for (const row of rows) assert.deepEqual(await h.read(row.id), row);
});
