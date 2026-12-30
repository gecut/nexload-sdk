import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { paid, setup } from "./verify-helpers.mjs";

const onPostgres = process.env.NEXLOAD_TEST_DB === "postgres";
const calls = [];
let failing = false;
/** What the handler does before anything else. A test that sets it puts it back. */
let behave = () => undefined;

const h = await setup({
  collections: [{ slug: "receipts", fields: [{ name: "phone", type: "text" }, { name: "code", type: "text" }, { name: "owner", type: "relationship", relationTo: "users" }] }],
  events: {
    onInvoicePaid: async (event, req) => {
      calls.push(event);
      await behave(event, req);
      if (failing || event.payload?.poison) throw new Error("host handler exploded");
    },
  },
});

test.after(() => h.destroy());

const eventFor = async (invoiceId) => {
  const [event] = await h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] });

  return event;
};

/** Runs the redispatch task through the Payload job queue, as a host scheduler would. */
async function runRedispatchJob() {
  await h.payload.jobs.queue({ task: "payment-redispatch-events", input: {} });
  await h.payload.jobs.run({ silent: true });
}

const MINUTE = 60_000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

// The db adapter writes `updatedAt` as given; the Local API would stamp it with now.
const setEvent = (id, data) => h.payload.db.updateOne({ collection: "payment-events", id, data, returning: false });

/** Makes the next dispatch of an event that failed due now. */
const makeDue = (id) => setEvent(id, { nextDispatchAt: ago(1_000) });

/** Asserts that the next dispatch is `ms` from now. */
function assertWaits(event, ms) {
  const wait = Date.parse(event.nextDispatchAt) - Date.now();

  assert.ok(Math.abs(wait - ms) < 5_000, `waits ${wait} ms, expected ${ms}`);
}

/** Records a payment of a new attempt and returns its event. */
async function pay() {
  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  return eventFor(invoiceId);
}

test("handler is called once after commit and the event is marked dispatched", async () => {
  calls.length = 0;
  failing = false;

  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "onInvoicePaid");
  assert.equal(calls[0].invoiceId, String(invoiceId));

  const event = await eventFor(invoiceId);

  assert.ok(event.dispatchedAt);
  assert.equal(event.tries, 0);
  assert.equal(event.lastError ?? null, null);
});

test("a throwing handler leaves the invoice paid and the event undispatched, then the job redelivers", async () => {
  calls.length = 0;
  failing = true;

  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal(calls.length, 1);

  const failed = await eventFor(invoiceId);

  assert.equal(failed.dispatchedAt ?? null, null);
  assert.equal(failed.tries, 1);
  assert.equal(failed.lastError, "host handler exploded");

  // Its next dispatch is 60 s away: the job leaves it alone.
  assertWaits(failed, MINUTE);
  await runRedispatchJob();
  assert.equal(calls.length, 1);

  await makeDue(failed.id);
  failing = false;
  await runRedispatchJob();

  assert.equal(calls.length, 2);

  const delivered = await eventFor(invoiceId);

  assert.ok(delivered.dispatchedAt);
  assert.equal(delivered.nextDispatchAt ?? null, null);
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
});

test("the job records a failing redelivery and keeps the event for the next run", async () => {
  calls.length = 0;
  failing = true;

  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  const event = await eventFor(invoiceId);

  await makeDue(event.id);
  await runRedispatchJob();

  const after = await eventFor(invoiceId);

  assert.equal(after.dispatchedAt ?? null, null);
  assert.equal(after.tries, 2);

  // The second failure waits twice as long, and the age of the row does not matter.
  assertWaits(after, 2 * MINUTE);
  await setEvent(event.id, { updatedAt: ago(5 * MINUTE) });
  await runRedispatchJob();
  assert.equal((await eventFor(invoiceId)).tries, 2);

  await makeDue(event.id);
  failing = false;
  await runRedispatchJob();
  assert.ok((await eventFor(invoiceId)).dispatchedAt);
});

test("events that keep failing back off and cannot starve a healthy one", async () => {
  calls.length = 0;
  failing = false;

  for (let i = 0; i < 51; i += 1) {
    const poison = await h.payload.create({ collection: "payment-events", data: { name: "onInvoicePaid", payload: { poison: true }, tries: 1 }, depth: 0 });

    await makeDue(poison.id);
  }

  const { attemptId, invoiceId } = await h.verifying();

  failing = true;
  await h.record(attemptId, paid());
  failing = false;

  const healthy = await eventFor(invoiceId);

  // Newer than every poison row, and fewer tries: only the tries ordering lets it into the batch of 50.
  await setEvent(healthy.id, { tries: 0, nextDispatchAt: ago(1_000) });

  await runRedispatchJob();

  assert.ok((await eventFor(invoiceId)).dispatchedAt);
});

test("a failing event waits longer each time, and is reported as an error once", async () => {
  failing = true;

  try {
    const { id, invoice } = await pay();
    const failures = () => h.logs.filter((entry) => entry.event === "payment.event.dispatch_failed" && entry.eventId === String(id));

    for (let tries = 2; tries <= 11; tries += 1) {
      await makeDue(id);
      await runRedispatchJob();

      const event = await eventFor(invoice);

      assert.equal(event.tries, tries);
      assertWaits(event, Math.min(MINUTE * 2 ** (tries - 1), 60 * MINUTE));
    }

    assert.deepEqual(
      failures().map((entry) => [entry.tries, entry.level]),
      Array.from({ length: 11 }, (_, index) => [index + 1, index + 1 === 10 ? "error" : "warn"]),
    );

    // A very old event that failed again and again still has a time that the database can hold.
    await setEvent(id, { tries: 5_000 });
    await makeDue(id);
    await runRedispatchJob();
    assertWaits(await eventFor(invoice), 60 * MINUTE);

    failing = false;
    await makeDue(id);
    await runRedispatchJob();
    assert.ok((await eventFor(invoice)).dispatchedAt);
  } finally {
    failing = false;
  }
});

test("an event that failed often before the backoff is reported as an error once", async () => {
  failing = true;

  try {
    for (const tries of [10, 5_000]) {
      const { id, invoice } = await pay();
      const levels = () => h.logs.filter((entry) => entry.event === "payment.event.dispatch_failed" && entry.eventId === String(id) && entry.tries > 1).map((entry) => entry.level);

      await setEvent(id, { tries, nextDispatchAt: null, updatedAt: ago(2 * MINUTE) });
      await runRedispatchJob();
      assert.equal((await eventFor(invoice)).tries, tries + 1);
      assert.deepEqual(levels(), ["error"]);

      await makeDue(id);
      await runRedispatchJob();
      assert.equal((await eventFor(invoice)).tries, tries + 2);
      assert.deepEqual(levels(), ["error", "warn"]);
    }
  } finally {
    failing = false;
  }
});

/** The job's limit of 30 s passes after 300 ms here; every other timer keeps its time. */
function shortenLimit(t) {
  const { setTimeout: realSetTimeout } = globalThis;

  t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) => realSetTimeout(callback, ms === 30_000 ? 300 : ms, ...args));
}

/** An event that failed once and is due, with a handler that waits. `end` settles the first call of that handler. */
async function payStuck() {
  failing = true;

  const event = await pay();

  failing = false;
  await makeDue(event.id);

  const { promise, resolve, reject } = Promise.withResolvers();

  behave = (given) => (given.invoiceId === String(event.invoice) ? promise : undefined);

  return { ...event, end: { resolve, reject } };
}

/** The levels of the logged failures of an event, by try. */
const failuresOf = (id) => h.logs.filter((entry) => entry.event === "payment.event.dispatch_failed" && entry.eventId === String(id)).map((entry) => [entry.tries, entry.level]);

test("a handler that does not finish holds back no other event of the job", async (t) => {
  failing = true;

  const stuck = await pay();
  const healthy = await pay();

  failing = false;
  await makeDue(stuck.id);
  await makeDue(healthy.id);

  let finish;

  shortenLimit(t);
  behave = (event) => (event.invoiceId === String(stuck.invoice) ? new Promise((resolve) => (finish = resolve)) : undefined);

  try {
    await runRedispatchJob();
    assert.ok((await eventFor(healthy.invoice)).dispatchedAt);

    // It counts as a failed try, so it waits like any other.
    const waiting = await eventFor(stuck.invoice);

    assert.equal(waiting.dispatchedAt ?? null, null);
    assert.equal(waiting.tries, 2);
    assert.match(waiting.lastError, /did not finish within 30 s/);
    assertWaits(waiting, 2 * MINUTE);

    // The handler went on, and its success still counts.
    finish();
    await sleep(500);

    const delivered = await eventFor(stuck.invoice);

    assert.ok(delivered.dispatchedAt);
    assert.equal(delivered.lastError ?? null, null);
    assert.equal(delivered.nextDispatchAt ?? null, null);
  } finally {
    finish?.();
    behave = () => undefined;
  }
});

test("a handler that fails after the limit of the job is one failed try", async (t) => {
  shortenLimit(t);

  const stuck = await payStuck();

  try {
    await runRedispatchJob();

    const waiting = await eventFor(stuck.invoice);

    stuck.end.reject(new Error("host handler exploded late"));
    await sleep(500);

    const after = await eventFor(stuck.invoice);

    assert.equal(after.tries, 2);
    assert.equal(after.lastError, waiting.lastError);
    assert.equal(after.nextDispatchAt, waiting.nextDispatchAt);
    assert.deepEqual(failuresOf(stuck.id), [[1, "warn"], [2, "warn"]]);

    // What it threw is not lost.
    const [late] = h.logs.filter((entry) => entry.event === "payment.event.late_failure_ignored" && entry.eventId === String(stuck.id));

    assert.equal(late.level, "debug");
    assert.equal(late.err.message, "host handler exploded late");
  } finally {
    behave = () => undefined;
  }
});

test("a late failure does not turn back what a later run recorded", async (t) => {
  shortenLimit(t);

  for (const laterRun of ["fails", "delivers"]) {
    const stuck = await payStuck();

    try {
      await runRedispatchJob();

      behave = () => (laterRun === "fails" ? Promise.reject(new Error("later run")) : undefined);
      await makeDue(stuck.id);
      await runRedispatchJob();

      const later = await eventFor(stuck.invoice);

      assert.equal(Boolean(later.dispatchedAt), laterRun === "delivers");

      const logged = failuresOf(stuck.id);

      stuck.end.reject(new Error("host handler exploded late"));
      await sleep(500);
      assert.deepEqual(await eventFor(stuck.invoice), later, laterRun);
      assert.deepEqual(failuresOf(stuck.id), logged, laterRun);
    } finally {
      behave = () => undefined;
    }
  }
});

test("a handler that succeeds while the job records its overrun stays delivered", async (t) => {
  shortenLimit(t);

  const stuck = await payStuck();
  const { db } = h.payload;
  const updateOne = db.updateOne.bind(db);
  const dispatchedAt = new Date().toISOString();
  let raced = 0;

  // The success is stored after the job decided to record the overrun, and just before that write. With the `req` of the
  // write it uses the same connection, so SQLite does not refuse it.
  t.mock.method(db, "updateOne", async (args) => {
    if (args.collection === "payment-events" && /did not finish/.test(args.data.lastError ?? "")) {
      raced += 1;
      await updateOne({ collection: "payment-events", id: stuck.id, data: { dispatchedAt, lastError: null, nextDispatchAt: null }, req: args.req, returning: false });
    }

    return updateOne(args);
  });

  try {
    await runRedispatchJob();
    assert.equal(raced, 1);

    const event = await eventFor(stuck.invoice);

    assert.equal(event.dispatchedAt, dispatchedAt);
    assert.equal(event.lastError ?? null, null);
    assert.equal(event.nextDispatchAt ?? null, null);
    assert.deepEqual(failuresOf(stuck.id), [[1, "warn"]]);
  } finally {
    // SQLite refuses the first write of the next test while this delivery is being stored.
    stuck.end.resolve();
    await sleep(500);
    behave = () => undefined;
  }
});

test("an event from before the backoff is dispatched once it is 60 s old", async () => {
  failing = true;

  const { id, invoice } = await pay();

  failing = false;
  await setEvent(id, { nextDispatchAt: null });
  await runRedispatchJob();
  assert.equal((await eventFor(invoice)).dispatchedAt ?? null, null);

  await setEvent(id, { updatedAt: ago(2 * MINUTE) });
  await runRedispatchJob();
  assert.ok((await eventFor(invoice)).dispatchedAt);
});

test("a rejection without a value is a failure", async () => {
  const rejections = {
    "a rejection": () => Promise.reject(),
    "a throw": () => {
      throw undefined;
    },
  };

  try {
    for (const [label, reject] of Object.entries(rejections)) {
      behave = reject;

      const event = await pay();

      assert.equal(event.dispatchedAt ?? null, null, label);
      assert.equal(event.tries, 1, label);
      assert.equal(event.lastError, "undefined", label);
    }
  } finally {
    behave = () => undefined;
  }
});

test("an error that the database cannot hold is kept as text and waits like any other", async () => {
  const cases = [
    [Object.create(null), "unknown"],
    [new Error("before\u0000after"), "beforeafter"],
  ];

  try {
    for (const [error, lastError] of cases) {
      behave = () => Promise.reject(error);

      const event = await pay();

      assert.equal(event.tries, 1, lastError);
      assert.equal(event.lastError, lastError);
      assertWaits(event, MINUTE);
    }
  } finally {
    behave = () => undefined;
  }
});

test("a failed query of a handler leaves its reason, not its values", async () => {
  const [phone, code] = ["09121234567", "OTP-482913"];
  const values = new RegExp(`${phone}|${code}|params:`);
  // What the database adapter throws: no user has this id.
  const error = await h.payload.db.create({ collection: "receipts", data: { phone, code, owner: 999_999 } }).then(() => assert.fail("the query must fail"), (reason) => reason);
  const query = `Failed query: insert into "receipts" values ($1, $2)\nparams: ${phone},${code}`;
  const cases = {
    "a query of the adapter": [error, /foreign key/i],
    "without a cause": [new Error(query), /^Failed query: insert into "receipts" values \(\$1, \$2\)$/],
    "in the text of another error": [new Error(`Receipt failed: ${query}`), /^Receipt failed: Failed query: insert/],
    "a cause that quotes it": [new Error(query, { cause: new Error(query) }), /^Failed query: insert/],
    "not an error": [query, /^Failed query: insert/],
  };

  assert.match(String(error.message), /Failed query:[^]*params:/, "the adapter still puts the values in the message");

  try {
    for (const [label, [failure, expected]] of Object.entries(cases)) {
      behave = () => Promise.reject(failure);

      const event = await pay();

      assert.equal(event.tries, 1, label);
      assert.doesNotMatch(event.lastError, values, label);
      assert.match(event.lastError, expected, label);
    }
  } finally {
    behave = () => undefined;
  }

  assert.doesNotMatch(JSON.stringify(h.logs), new RegExp(`${phone}|${code}`));
});

test("a reason that quotes a value is not kept", async () => {
  // PostgreSQL does so for a value that does not fit the type of its column. A query of the driver itself throws that error bare.
  const reason = Object.assign(new Error('invalid input syntax for type uuid: "OTP-482913"'), { code: "22P02" });
  const cases = {
    "a query of the adapter": () => Promise.reject(new Error("Failed query: insert into receipts values ($1)\nparams: OTP-482913", { cause: reason })),
    "the error of the driver": () => Promise.reject(reason),
    ...(onPostgres && { "a query of the pool": (_, req) => req.payload.db.pool.query("select $1::uuid", ["OTP-482913"]) }),
  };

  try {
    for (const [label, handler] of Object.entries(cases)) {
      behave = handler;
      assert.equal((await pay()).lastError, "The database refused a value (SQLSTATE 22P02).", label);
    }
  } finally {
    behave = () => undefined;
  }
});

test("a failure without a message still leaves a reason", async () => {
  const query = "Failed query: select $1\nparams: 09121234567";
  // What Node gives when no address of a host answers.
  const refused = Object.assign(new AggregateError([new Error("connect ECONNREFUSED 127.0.0.1:1")]), { code: "ECONNREFUSED" });
  const cases = {
    "a query of the adapter, its database down": [new Error(query, { cause: refused }), "ECONNREFUSED"],
    "a query of the driver, its database down": [refused, "ECONNREFUSED"],
    "a cause without a code": [new Error(query, { cause: new Error("") }), "Failed query: select $1"],
    "nothing but the error": [new Error(""), "unknown"],
    "an empty text": ["", "unknown"],
  };

  try {
    for (const [label, [failure, lastError]] of Object.entries(cases)) {
      behave = () => Promise.reject(failure);
      assert.equal((await pay()).lastError, lastError, label);
    }
  } finally {
    behave = () => undefined;
  }
});

test("a slow handler does not hold the answer", async () => {
  behave = () => sleep(5_000);

  try {
    const { attemptId, invoiceId } = await h.verifying();
    const startedAt = Date.now();

    assert.equal((await h.record(attemptId, paid())).attemptStatus, "paid");

    const elapsed = Date.now() - startedAt;

    // SQLite and Postgres run in transactions here, so the answer waits for a handler up to the limit.
    assert.ok(elapsed >= 2_900 && elapsed < 4_000, `answered after ${elapsed} ms`);

    const event = await eventFor(invoiceId);
    const slow = h.logs.filter((entry) => entry.event === "payment.event.dispatch_slow" && entry.eventId === String(event.id));

    assert.equal(event.dispatchedAt ?? null, null);
    assert.equal(event.tries, 0);
    assert.deepEqual(slow.map((entry) => entry.level), ["warn"]);

    await sleep(3_000);

    const delivered = await eventFor(invoiceId);

    assert.ok(delivered.dispatchedAt);
    assert.equal(delivered.tries, 0);
  } finally {
    behave = () => undefined;
  }
});
