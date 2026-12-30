import assert from "node:assert/strict";
import test, { after } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { killTransaction } from "payload";

import { TransactionEndedError, transition, withTransaction } from "../../dist/index.js";

import { importCopy, JOBS, onPostgres, setup, usesTransactions } from "./fixture.mjs";

const h = await setup();
const plain = await setup({ transactions: false });

after(async () => {
  await h.destroy();
  await plain.destroy();
});

const copy = await importCopy("second");

const ENDED = { name: "TransactionEndedError", message: "The transaction of the request has already ended, so use a new request." };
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

/** Replaces a method of the database adapter until the test ends, and gives the original. */
function replace(t, name, replacement) {
  const { db } = h.payload;
  const original = db[name];

  db[name] = replacement;
  t.after(() => {
    db[name] = original;
  });

  return original;
}

/** Makes each commit wait for `callback` after the database has committed, as the after-commit callbacks do. */
function afterCommit(t, callback) {
  const original = replace(t, "commitTransaction", async function committed(id) {
    await original.call(this, id);
    await callback(id);
  });
}

/** Fails instead of waiting for a promise that never settles. */
function inTime(promise) {
  const { promise: late, reject } = Promise.withResolvers();
  const timer = setTimeout(reject, 5000, new Error("still pending after 5 s"));

  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

for (const [name, { withTransaction: call, TransactionEndedError: EndedError }] of [
  ["this copy", { withTransaction, TransactionEndedError }],
  ["another copy", copy],
]) {
  test(`a callback of the commit that calls withTransaction of ${name} on the same request is refused at once`, async (t) => {
    const calls = record(t);
    const req = await h.req();
    const note = `callback-${name}`;
    let ran = false;
    let refused;

    afterCommit(t, async () => {
      // Not in the first turn of the callback.
      await sleep(5);
      refused = await call(req, async () => {
        ran = true;
      }).catch((error) => error);
    });

    await inTime(withTransaction(req, () => add(req, note)));
    assert.ok(refused instanceof EndedError);
    assert.equal(refused.message, ENDED.message);
    assert.equal(ran, false);
    assert.deepEqual(calls, ["begin", "commit"]);
    assert.equal(req.transactionID, undefined);
    assert.deepEqual(await notes(note), [note]);
  });
}

test("a callback of an inner commit is refused on the request of the outer one", async (t) => {
  const outer = await h.req();
  const inner = await h.req();
  const refused = [];
  let commits = 0;

  afterCommit(t, async () => {
    commits += 1;
    if (commits === 1) await withTransaction(inner, () => add(inner, "inner-2"));
    else refused.push(await withTransaction(outer, async () => {}).catch((error) => error.name));
  });

  await inTime(withTransaction(outer, () => add(outer, "inner-1")));
  assert.deepEqual(refused, ["TransactionEndedError"]);
  assert.deepEqual(await notes("inner"), ["inner-1", "inner-2"]);
});

test("a callback can open a transaction on the request once its own operation has cleared the ID", async (t) => {
  const req = await h.req();
  let commits = 0;

  afterCommit(t, async () => {
    commits += 1;
    if (commits > 1) return;
    // Payload does this when an operation of the callback fails.
    await killTransaction(req);
    await withTransaction(req, () => add(req, "cleared-2"));
  });

  await inTime(withTransaction(req, () => add(req, "cleared-1")));
  assert.equal(commits, 2);
  assert.equal(req.transactionID, undefined);
  assert.deepEqual(await notes("cleared"), ["cleared-1", "cleared-2"]);
});

test("work that a callback leaves behind can use the request after the commit", async (t) => {
  const req = await h.req();
  const later = [];

  afterCommit(t, async () => {
    if (later.length === 0) later.push(sleep(50).then(() => withTransaction(req, () => add(req, "behind-2"))));
  });

  await withTransaction(req, () => add(req, "behind-1"));
  await inTime(later[0]);
  assert.deepEqual(await notes("behind"), ["behind-1", "behind-2"]);
});

test("a call beside the callbacks waits for them and gets a transaction of its own", async (t) => {
  const req = await h.req();
  const steps = [];
  let beside;

  // Started here, so it does not run inside the commit.
  const { promise: started, resolve: start } = Promise.withResolvers();
  const branch = started.then(() => {
    beside = withTransaction(req, async () => {
      steps.push("beside");
      await add(req, "beside-2");
    });

    return beside;
  });
  let commits = 0;

  afterCommit(t, async () => {
    commits += 1;
    if (commits > 1) return;
    start();
    await sleep(30);
    steps.push("callback");
  });

  await inTime(withTransaction(req, () => add(req, "beside-1")));
  await inTime(branch);
  assert.deepEqual(steps, ["callback", "beside"]);
  assert.deepEqual(await notes("beside"), ["beside-1", "beside-2"]);
});

for (const fails of [false, true]) {
  test(`the request keeps the ID until the ${fails ? "rollback" : "commit"} has settled`, async (t) => {
    const req = await h.req();
    const seen = [];
    const name = fails ? "rollbackTransaction" : "commitTransaction";
    const original = replace(t, name, async function slow(id) {
      seen.push(req.transactionID === id);
      await original.call(this, id);
      seen.push(req.transactionID === id);
    });

    await withTransaction(req, async () => {
      if (fails) throw new Error("work failed");
    }).catch(() => {});
    assert.deepEqual(seen, [true, true]);
    assert.equal(req.transactionID, undefined);
  });
}

test("a request that names an ended transaction is refused", async () => {
  const req = await h.req();
  const id = await h.payload.db.beginTransaction();

  await h.payload.db.commitTransaction(id);

  for (const transactionID of [id, Promise.resolve(id)]) {
    req.transactionID = transactionID;
    await assert.rejects(
      withTransaction(req, () => add(req, "ended-1")),
      ENDED,
    );
  }
  assert.deepEqual(await notes("ended"), []);
});

test("a call after a transaction that could not begin asks the database again", async (t) => {
  const req = await h.req();
  const busy = new Error("pool busy");
  const { db } = h.payload;
  const original = replace(t, "beginTransaction", async () => {
    db.beginTransaction = original;
    throw busy;
  });
  const results = await Promise.allSettled([withTransaction(req, () => add(req, "begin-1")), withTransaction(req, () => add(req, "begin-2"))]);

  // The second one joined the first.
  assert.deepEqual(results.map(({ reason }) => reason), [busy, busy]);
  assert.equal(req.transactionID, undefined);

  await withTransaction(req, () => add(req, "begin-3"));
  assert.deepEqual(await notes("begin"), ["begin-3"]);
});

for (const [name, owner, joiner] of [
  ["another copy joins", withTransaction, copy.withTransaction],
  ["another copy opens", copy.withTransaction, withTransaction],
]) {
  test(`parallel calls of two copies share one transaction to the end: ${name}`, async (t) => {
    const calls = record(t);
    const req = await h.req();
    const note = `copies-${name}`;
    const failure = new Error("joined failed");
    const run = (last) =>
      Promise.allSettled([
        owner(req, () => add(req, `${note}-1`)),
        joiner(req, async () => {
          const { id } = await add(req, `${note}-2`);

          await sleep(30);
          await last(id);
        }),
      ]);

    const [kept, joined] = await run((id) => h.payload.update({ collection: JOBS, id, data: { note: `${note}-3` }, depth: 0, req }));

    assert.equal(kept.status, "fulfilled");
    assert.equal(joined.status, "fulfilled");
    assert.deepEqual(calls, ["begin", "commit"]);
    assert.deepEqual(await notes(note), [`${note}-1`, `${note}-3`]);

    // What a joined call wrote before a failed Payload operation goes with the transaction.
    const [undone, failed] = await run(async () => {
      await killTransaction(req);
      throw failure;
    });

    assert.match(undone.reason.message, ROLLED_BACK.message);
    assert.equal(failed.reason, failure);
    assert.deepEqual(await notes(note), [`${note}-1`, `${note}-3`]);
  });
}
