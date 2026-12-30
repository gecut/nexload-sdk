import assert from "node:assert/strict";
import test, { after } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { transition, withTransaction } from "../../dist/index.js";

import { JOBS, onPostgres, setup, usesTransactions } from "./fixture.mjs";

const h = await setup();
const plain = await setup({ transactions: false });

after(async () => {
  await h.destroy();
  await plain.destroy();
});

const ROLLED_BACK = { name: "Error", message: /rolled back/ };
const MISSING = 1_000_000;

/** The notes of the stored jobs whose note starts with `prefix`, in order. */
async function notes(prefix, { payload } = h) {
  const { docs } = await payload.find({ collection: JOBS, where: { note: { like: prefix } }, depth: 0, pagination: false });

  return docs.map((doc) => doc.note).toSorted();
}

function add(req, note) {
  return req.payload.create({ collection: JOBS, data: { note }, depth: 0, req });
}

/** Runs one statement on the open transaction of the request, past Payload. */
function run(req, statement) {
  const { db } = req.payload.db.sessions[req.transactionID];

  return onPostgres() ? db.execute(statement) : db.run(statement);
}

/** Records the transaction calls until the test ends. */
function record(t) {
  const { db } = h.payload;
  const calls = [];

  for (const name of ["beginTransaction", "commitTransaction", "rollbackTransaction"]) {
    const original = db[name];

    db[name] = function recorded(...args) {
      calls.push(name.replace("Transaction", ""));

      return original.apply(this, args);
    };
    t.after(() => {
      db[name] = original;
    });
  }

  return calls;
}

test("a commit that fails rejects and stores nothing", async (t) => {
  // A boot of its own, because the test changes a constraint.
  const own = await setup();

  t.after(own.destroy);

  if (onPostgres()) {
    const { pool, schemaName } = own.payload.db;
    const { rows } = await pool.query(
      "SELECT conname FROM pg_constraint WHERE contype = 'f' AND conrelid = $1::regclass AND confrelid = $2::regclass",
      [`${schemaName}.kit_jobs`, `${schemaName}.kit_owners`],
    );

    assert.equal(rows.length, 1);
    await pool.query(`ALTER TABLE "${schemaName}".kit_jobs ALTER CONSTRAINT "${rows[0].conname}" DEFERRABLE INITIALLY DEFERRED`);
  }

  const req = await own.req();
  let worked = false;

  await assert.rejects(
    withTransaction(req, async () => {
      if (!onPostgres()) await run(req, "PRAGMA defer_foreign_keys = ON");
      await add(req, "commit-1");
      await own.payload.db.create({ collection: JOBS, data: { note: "commit-2", owner: MISSING }, req });
      worked = true;
    }),
    (error) => /foreign key/i.test(`${error.message} ${error.cause?.message}`),
  );
  assert.equal(worked, true);
  assert.equal(req.transactionID, undefined);
  assert.deepEqual(await notes("commit", own), []);

  // The request is usable again. Not so on SQLite: its driver keeps the database locked after a commit that failed.
  if (!onPostgres()) return;
  assert.equal(await withTransaction(req, async () => (await add(req, "commit-3")).note), "commit-3");
  assert.deepEqual(await notes("commit", own), ["commit-3"]);
});

test("a caught failure of a Payload call inside work rejects", async () => {
  const req = await h.req();

  await assert.rejects(
    withTransaction(req, async () => {
      await add(req, "caught-1");
      await assert.rejects(h.payload.update({ collection: JOBS, id: MISSING, data: { note: "caught-2" }, depth: 0, req }), { name: "NotFound" });

      return "done";
    }),
    ROLLED_BACK,
  );
  assert.equal(req.transactionID, undefined);
  assert.deepEqual(await notes("caught"), []);
});

test("a caught failure rejects although a later call opened a transaction", async () => {
  const req = await h.req();

  await assert.rejects(
    withTransaction(req, async () => {
      await add(req, "reopened-1");
      await assert.rejects(h.payload.update({ collection: JOBS, id: MISSING, data: { note: "reopened-2" }, depth: 0, req }), { name: "NotFound" });
      await withTransaction(req, () => add(req, "reopened-3"));
    }),
    ROLLED_BACK,
  );
  assert.deepEqual(await notes("reopened"), ["reopened-3"]);
});

test("a caught failed statement rejects on Postgres", async () => {
  const req = await h.req();
  const result = withTransaction(req, async () => {
    await add(req, "statement-1");
    await assert.rejects(run(req, "SELECT * FROM no_such_table"));

    return "done";
  });

  if (onPostgres()) {
    await assert.rejects(result, (error) => {
      assert.match(error.message, ROLLED_BACK.message);
      assert.ok(error.cause instanceof Error);

      return true;
    });
    assert.deepEqual(await notes("statement"), []);
  } else {
    // A failed statement leaves a SQLite transaction open, so the commit is real.
    assert.equal(await result, "done");
    assert.deepEqual(await notes("statement"), ["statement-1"]);
  }
  assert.equal(req.transactionID, undefined);
});

test("parallel calls on one request share one transaction to the end", async (t) => {
  const calls = record(t);
  const req = await h.req();
  const first = withTransaction(req, () => add(req, "parallel-1"));
  const second = withTransaction(req, async () => {
    await sleep(30);
    await add(req, "parallel-2");

    return "second";
  });

  await first;
  assert.deepEqual(calls, ["begin", "commit"]);
  assert.equal(await second, "second");
  assert.deepEqual(calls, ["begin", "commit"]);
  assert.deepEqual(await notes("parallel"), ["parallel-1", "parallel-2"]);
});

test("the owner waits for a call that joins while it waits", async (t) => {
  const calls = record(t);
  const req = await h.req();
  const later = [];

  await Promise.all([
    withTransaction(req, async () => {}),
    withTransaction(req, async () => {
      await sleep(10);
      later.push(
        withTransaction(req, async () => {
          await sleep(30);
          await add(req, "chain-1");
        }),
      );
    }),
  ]);
  await Promise.all(later);
  assert.deepEqual(calls, ["begin", "commit"]);
  assert.deepEqual(await notes("chain"), ["chain-1"]);
});

test("a failing owner waits for joined work before it rolls back", async (t) => {
  const calls = record(t);
  const req = await h.req();
  const failure = new Error("owner failed");
  const [owner, joined] = await Promise.allSettled([
    withTransaction(req, async () => {
      throw failure;
    }),
    withTransaction(req, async () => {
      await sleep(30);
      await add(req, "failing-1");
    }),
  ]);

  assert.equal(owner.reason, failure);
  assert.equal(joined.status, "fulfilled");
  assert.deepEqual(calls, ["begin", "rollback"]);
  assert.equal(req.transactionID, undefined);
  assert.deepEqual(await notes("failing"), []);
});

for (const fails of [false, true]) {
  test(`two transitions in a row beside a ${fails ? "failing" : "succeeding"} owner each run inside a transaction`, async (t) => {
    const { db } = h.payload;
    const original = db.updateOne;
    const jobs = [await h.create(), await h.create()];
    const calls = record(t);
    const req = await h.req();
    const failure = new Error("owner failed");
    const updates = [];

    // Notes for every update whether one transaction was open from its start to its end.
    db.updateOne = async function noted(args) {
      const id = await args.req.transactionID;
      const open = () => Boolean(id && this.sessions[id]);
      const before = open();
      const doc = await original.call(this, args);

      updates.push(before && open());

      return doc;
    };
    t.after(() => {
      db.updateOne = original;
    });

    const [owner, branch] = await Promise.allSettled([
      withTransaction(req, async () => {
        await add(req, `row-${fails}`);
        if (fails) throw failure;
      }),
      (async () => {
        const first = await transition(req, JOBS, jobs[0].id, "queued", { status: "sent" });
        const second = await transition(req, JOBS, jobs[1].id, "queued", { status: "sent" });

        return [first?.status, second?.status];
      })(),
    ]);

    assert.equal(owner.reason, fails ? failure : undefined);
    assert.deepEqual(branch.value, ["sent", "sent"]);
    // Each transition writes twice.
    assert.deepEqual(updates, [true, true, true, true]);
    assert.equal(calls.filter((name) => name === "begin").length * 2, calls.length);
    assert.equal(req.transactionID, undefined);

    // The first one joined the owner and shares its end.
    assert.equal((await h.read(jobs[0].id)).status, fails ? "queued" : "sent");
    if (!fails) assert.equal((await h.read(jobs[1].id)).status, "sent");
    assert.deepEqual(await notes(`row-${fails}`), fails ? [] : [`row-${fails}`]);
  });
}

test("a call that fails right after a joined one beside a failing owner stores nothing", async (t) => {
  const job = await h.create({ note: "before" });
  const calls = record(t);
  const req = await h.req();
  const results = await Promise.allSettled([
    withTransaction(req, async () => {
      throw new Error("owner failed");
    }),
    (async () => {
      await transition(req, JOBS, job.id, "queued", { status: "sent" });
      await withTransaction(req, async () => {
        await h.payload.update({ collection: JOBS, id: job.id, data: { note: "kept" }, depth: 0, req });
        throw new Error("second failed");
      });
    })(),
  ]);

  assert.deepEqual(results.map((result) => result.reason?.message), ["owner failed", "second failed"]);
  assert.equal((await h.read(job.id)).note, "before");
  assert.equal(calls.filter((name) => name === "begin").length * 2, calls.length);
  assert.equal(req.transactionID, undefined);
});

test("a call that starts during the commit waits and gets a transaction of its own", async (t) => {
  const { db } = h.payload;
  const original = db.commitTransaction;
  const req = await h.req();
  let late;

  t.after(() => {
    db.commitTransaction = original;
  });
  // A slow commit, with a new call on the same request while it runs.
  db.commitTransaction = async function slow(id) {
    db.commitTransaction = original;
    setImmediate(() => {
      late = withTransaction(req, async () => {
        const { totalDocs } = await h.payload.count({ collection: JOBS, where: { note: { equals: "late-1" } }, req });

        await add(req, "late-2");
        throw new Error(`late failed after ${totalDocs}`);
      });
      late.catch(() => {});
    });
    await sleep(30);

    return original.call(this, id);
  };

  await withTransaction(req, () => add(req, "late-1"));
  // It saw what the first call committed, and its own rollback took nothing else back.
  await assert.rejects(late, /late failed after 1/);
  assert.equal(req.transactionID, undefined);
  assert.deepEqual(await notes("late"), ["late-1"]);
});

test("a joined call neither commits nor rolls back", async (t) => {
  const calls = record(t);
  const req = await h.req();
  const id = await h.payload.db.beginTransaction();

  req.transactionID = id;
  await withTransaction(req, () => add(req, "joined-1"));
  await assert.rejects(
    withTransaction(req, async () => {
      await add(req, "joined-2");
      throw new Error("joined failed");
    }),
    /joined failed/,
  );
  assert.equal(req.transactionID, id);
  assert.deepEqual(calls, ["begin"]);

  await h.payload.db.commitTransaction(id);
  assert.deepEqual(await notes("joined"), ["joined-1", "joined-2"]);
});

test("without adapter transactions work runs and its result is returned", async () => {
  assert.equal(await usesTransactions(plain.payload), false);

  const req = await plain.req();
  const result = await withTransaction(req, async () => {
    await add(req, "plain-1");
    await assert.rejects(plain.payload.update({ collection: JOBS, id: MISSING, data: { note: "plain-2" }, depth: 0, req }), { name: "NotFound" });

    return "done";
  });

  assert.equal(result, "done");
  assert.deepEqual(await notes("plain", plain), ["plain-1"]);
});
