import assert from "node:assert/strict";
import test from "node:test";

import { money, operationCode, paid, setup } from "./verify-helpers.mjs";

/** `mock`: asked again after 60 s, window of 10 min plus the margin of 5 min. */
const RECONCILE_AFTER_MS = 60_000;
const MINUTE = 60_000;
const h = await setup({ pluginOptions: { attemptTtlMs: 20 * MINUTE } });

test.after(() => h.destroy());

const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const list = (limit = 100) => h.client.payment.listStuckAttempts({ limit }, auth).then((r) => r.attempts);
const isListed = async (attemptId) => (await list()).some((a) => a.attemptId === attemptId);
const from = (ms) => new Date(Date.now() + ms).toISOString();
const set = (attemptId, values) => h.setColumns("payment-attempts", attemptId, values);
const failedEvents = (invoiceId) => h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onAttemptFailed" } }] });
const paidEvents = (invoiceId) => h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] });
const verifications = (attemptId) => h.count("payment-verifications", { attempt: { equals: attemptId } });
const retryable = { status: "retryable", failureCode: "PENDING" };
const windowMissed = { status: "failed", failureCode: "VERIFY_WINDOW_MISSED" };
const abandoned = { abandoned: true };

/** Asserts that `value` is a time about `ms` from now. */
function assertFromNow(value, ms, message) {
  const delta = Date.parse(value) - Date.now();

  assert.ok(Math.abs(delta - ms) < 10_000, `${message ?? "next reconcile"}: expected about ${ms} ms from now, got ${delta}`);
}

/** Ends every open attempt, so a test that counts the list sees only its own rows. */
async function clearList() {
  const rows = await h.find("payment-attempts", { or: [{ status: { in: ["redirected", "verifying"] } }, { nextReconcileAt: { exists: true } }] });

  for (const row of rows) await set(row.id, { status: "failed", nextReconcileAt: null });
}

/** Copies of one `redirected` attempt of `type`, made in the table: `values(i)` gives the columns that differ. */
async function insertAttempts(count, type, values) {
  const source = await h.redirected({ type });
  const { db } = h.payload;
  const table = db.tables[db.tableNameMap.get("payment_attempts")];
  const [row] = await db.drizzle.select().from(table).where(db.operators.equals(table.id, source.attemptId));
  const { id: _id, ...columns } = row;
  const rows = Array.from({ length: count }, (_, i) => ({
    ...columns,
    idempotencyKey: `${columns.idempotencyKey}-${i}`,
    idempotencyScope: `${columns.idempotencyScope}-${i}`,
    authority: `${columns.authority}-${i}`,
    authorityKey: `${columns.authorityKey}-${i}`,
    ...values(i),
  }));
  const inserted = await db.drizzle.insert(table).values(rows).returning({ id: table.id });

  await set(source.attemptId, { status: "failed" });

  return inserted.map(({ id }) => String(id));
}

const pastWindow = (i) => ({ updatedAt: from(-60 * MINUTE + i), redirectedAt: from(-60 * MINUTE), expiresAt: from(-40 * MINUTE) });
const insideWindow = (i) => ({ updatedAt: from(-2 * MINUTE + i), redirectedAt: from(-2 * MINUTE) });

test("an abandoned attempt expires once its window is over", async () => {
  const { attemptId, invoiceId } = await h.redirected();

  await h.age(attemptId, 26 * MINUTE);

  const before = h.logs.length;
  const result = await h.record(attemptId, retryable, abandoned);

  assert.equal(result.attemptStatus, "expired");
  assert.equal(result.invoiceStatus, "open");
  assert.equal(await verifications(attemptId), 0);
  assert.equal(await failedEvents(invoiceId), 0);

  const entry = h.logs.slice(before).find((e) => e.event === "payment.attempt.expired_unpaid");

  assert.equal(entry?.level, "info");
  assert.equal(entry.attemptId, attemptId);
});

test("an abandoned attempt that missed its verify window fails", async () => {
  const { attemptId, invoiceId } = await h.redirected();

  await h.age(attemptId, 26 * MINUTE);

  const result = await h.record(attemptId, windowMissed, abandoned);

  assert.equal(result.attemptStatus, "failed");
  assert.equal((await h.getAttempt(attemptId)).failureCode, "VERIFY_WINDOW_MISSED");
  assert.equal(await verifications(attemptId), 1);
  assert.equal(await failedEvents(invoiceId), 1);
});

test("abandoned ends nothing else", async () => {
  for (const report of [retryable, { status: "pending" }, windowMissed]) {
    const inside = await h.redirected();

    // The window of 10 min is over, its margin of 5 min is not.
    await h.age(inside.attemptId, 14 * MINUTE);
    assert.equal((await h.record(inside.attemptId, report, abandoned)).attemptStatus, "redirected", report.status);
    assertFromNow((await h.getAttempt(inside.attemptId)).nextReconcileAt, RECONCILE_AFTER_MS);

    const verifying = await h.verifying();

    await h.age(verifying.attemptId, 10 * 24 * 60 * MINUTE);
    assert.equal((await h.record(verifying.attemptId, report, abandoned)).attemptStatus, "verifying", report.status);
    assertFromNow((await h.getAttempt(verifying.attemptId)).nextReconcileAt, RECONCILE_AFTER_MS);

    for (const { attemptId, invoiceId } of [inside, verifying]) {
      assert.equal(await verifications(attemptId), 0);
      assert.equal(await failedEvents(invoiceId), 0);
    }
  }
});

test("a success after the expiry still settles", async () => {
  const { attemptId, invoiceId } = await h.redirected();

  await h.age(attemptId, 26 * MINUTE);
  assert.equal((await h.record(attemptId, retryable, abandoned)).attemptStatus, "expired");

  const result = await h.record(attemptId, paid());

  assert.equal(result.attemptStatus, "paid");
  assert.equal(result.invoiceStatus, "paid");
  assert.equal(await paidEvents(invoiceId), 1);
});

test("a success is recorded even when the report says abandoned", async () => {
  const { attemptId } = await h.redirected();

  await h.age(attemptId, 26 * MINUTE);
  assert.equal((await h.record(attemptId, paid(), abandoned)).attemptStatus, "paid");
});

test("retryable and pending keep provider references", async () => {
  const { attemptId } = await h.verifying({ providerRef: { a: 1 } });

  await h.record(attemptId, { ...retryable, providerRef: { b: 2 } });
  await h.record(attemptId, { status: "pending", providerRef: { c: 3 } });
  assert.deepEqual((await h.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 });

  await h.record(attemptId, retryable);
  assert.deepEqual((await h.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 });
});

test("provider references are kept whatever the answer", async () => {
  const wrongAmount = paid(money(999_999));
  /** `prepare` changes the attempt before the report; `extra` goes with the report. */
  const cases = [
    { report: { status: "failed" }, status: "failed" },
    { report: { status: "cancelled" }, status: "cancelled" },
    { report: wrongAmount, status: "failed" },
    { report: paid(), status: "paid" },
    { report: retryable, extra: abandoned, make: h.redirected, prepare: (id) => h.age(id, 26 * MINUTE), status: "expired" },
    { report: windowMissed, extra: abandoned, make: h.redirected, prepare: (id) => h.age(id, 26 * MINUTE), status: "failed" },
    ...[wrongAmount, { status: "failed" }, retryable].flatMap((report) => [
      { report, prepare: (id) => h.record(id, { status: "cancelled" }), status: "cancelled" },
      { report, prepare: (id) => h.record(id, { status: "cancelled" }).then(() => h.begin(id)), status: "cancelled" },
    ]),
  ];

  for (const [i, { report, extra, make = h.verifying, prepare, status }] of cases.entries()) {
    const { attemptId } = await make({ providerRef: { a: 1, b: 1 } });

    await prepare?.(attemptId);
    assert.equal((await h.record(attemptId, { ...report, providerRef: { b: 2, c: 3 } }, extra)).attemptStatus, status, `case ${i}`);
    assert.deepEqual((await h.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 }, `case ${i}: ${report.status}`);
  }
});

test("a second report for a paid attempt adds references and replaces none", async () => {
  const { attemptId } = await h.verifying({ providerRef: { a: 1 } });

  await h.record(attemptId, { ...paid(), providerRef: { b: 2 } });
  await h.record(attemptId, { ...paid(), status: "already-verified", providerRef: { b: 9, c: 3 } });
  assert.deepEqual((await h.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 });
});

test("the cancel of a wrong amount gets the reference that came with it", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];

  for (const ended of [false, true]) {
    const { attemptId } = await h.verifying({ type: "mock-bnpl", items, providerRef: { a: 1 } });

    if (ended) await h.record(attemptId, { status: "cancelled" });
    await h.record(attemptId, { ...paid(money(999_999)), providerRef: { b: 2 } });

    const { tasks } = await h.client.payment.claimTasks({ limit: 50, leaseMs: MINUTE }, auth);
    const task = tasks.find((entry) => entry.attemptId === attemptId);

    assert.equal(task?.kind, "cancel");
    assert.deepEqual(task.providerRef, { a: 1, b: 2 });
  }
});

test("the delay grows after the window, for retryable and pending", async () => {
  const { attemptId } = await h.verifying();

  await h.age(attemptId, 60 * MINUTE);
  for (const [i, status] of ["retryable", "pending", "retryable"].entries()) {
    await h.record(attemptId, { status });

    const attempt = await h.getAttempt(attemptId);

    assert.equal(attempt.reconcileTries, i + 1);
    assertFromNow(attempt.nextReconcileAt, RECONCILE_AFTER_MS * 2 ** i);
    assertFromNow(attempt.updatedAt, 0, "updatedAt");
  }
});

test("beginVerify restarts the clock", async () => {
  const { attemptId } = await h.redirected();

  await set(attemptId, { reconcileTries: 4, nextReconcileAt: from(5 * 60 * MINUTE) });
  await h.client.payment.beginVerify({ attemptId, peek: true }, auth);
  assert.equal((await h.getAttempt(attemptId)).reconcileTries, 4, "a peek changes nothing");
  await h.begin(attemptId);

  const attempt = await h.getAttempt(attemptId);

  assert.equal(attempt.status, "verifying");
  assert.equal(attempt.reconcileTries, 0);
  assert.equal(attempt.nextReconcileAt ?? null, null);
});

test("a callback on a verifying attempt brings the next question forward and never puts it off", async () => {
  const { attemptId } = await h.verifying();
  const clock = async () => {
    const { nextReconcileAt, reconcileTries, updatedAt } = await h.getAttempt(attemptId);

    return { nextReconcileAt: nextReconcileAt ?? null, reconcileTries, updatedAt };
  };

  await h.age(attemptId, 60 * MINUTE);

  const untouched = await clock();

  await h.begin(attemptId);
  assert.deepEqual(await clock(), untouched, "without a grown delay nothing changes");

  await set(attemptId, { reconcileTries: 9, nextReconcileAt: from(5 * 60 * MINUTE) });

  const grown = await clock();

  await h.client.payment.beginVerify({ attemptId, peek: true }, auth);
  assert.deepEqual(await clock(), grown, "a peek changes nothing");
  await h.begin(attemptId);

  const restarted = await clock();

  assert.equal(restarted.reconcileTries, 0);
  assertFromNow(restarted.nextReconcileAt, RECONCILE_AFTER_MS);
  await h.begin(attemptId);
  assert.deepEqual(await clock(), restarted, "a repeated callback does not put it off");

  const soon = from(5_000);

  await set(attemptId, { reconcileTries: 9, nextReconcileAt: soon });
  await h.begin(attemptId);
  assert.equal((await clock()).nextReconcileAt, soon);
  assert.equal((await clock()).reconcileTries, 0);
});

test("a row from before the upgrade is listed without a data migration", async () => {
  for (const make of [h.redirected, h.verifying]) {
    const { attemptId } = await make();

    await set(attemptId, {
      nextReconcileAt: null,
      reconcileTries: null,
      redirectedAt: null,
      createdAt: from(-25 * MINUTE),
      expiresAt: from(-5 * MINUTE),
      updatedAt: from(-2 * MINUTE),
    });

    const row = (await list()).find((a) => a.attemptId === attemptId);

    assert.ok(row, "listed");
    assert.equal(row.pastVerifyDeadline, false);

    const { status } = await h.getAttempt(attemptId);

    assert.equal((await h.record(attemptId, retryable, abandoned)).attemptStatus, status);
    assert.equal((await h.getAttempt(attemptId)).reconcileTries, 0);
  }

  const abandonedBefore = await h.redirected();

  await set(abandonedBefore.attemptId, { reconcileTries: null, redirectedAt: null, expiresAt: from(-16 * MINUTE), updatedAt: from(-20 * MINUTE) });
  assert.equal((await h.record(abandonedBefore.attemptId, retryable, abandoned)).attemptStatus, "expired");
});

test("a rescheduled attempt is not listed before its time", async () => {
  const { attemptId } = await h.verifying();

  await h.age(attemptId, 2 * MINUTE);
  assert.equal(await isListed(attemptId), true);
  await h.record(attemptId, retryable);
  assert.equal(await isListed(attemptId), false);

  // Its own time counts, not the time of its last change.
  await set(attemptId, { updatedAt: from(-2 * MINUTE) });
  assert.equal(await isListed(attemptId), false);
  await set(attemptId, { nextReconcileAt: from(-1_000), updatedAt: from(0) });
  assert.equal(await isListed(attemptId), true);
});

test("a backlog cannot starve attempts inside their window", async () => {
  await clearList();

  const backlog = await insertAttempts(60, "mock", pastWindow);
  const inside = await insertAttempts(5, "mock", insideWindow);
  const rows = await list(10);
  const ids = rows.map((a) => a.attemptId);

  assert.equal(ids.length, 10);
  assert.ok(inside.every((id) => ids.includes(id)));
  assert.deepEqual(ids.filter((id) => backlog.includes(id)), backlog.slice(0, 5), "the oldest of the backlog fill the rest");
  assert.ok(rows.every((a) => a.pastVerifyDeadline === backlog.includes(a.attemptId)));
  assert.equal((await list(1))[0].attemptId, inside[0], "a single slot goes to an open window");
});

test("attempts inside their window leave slots for the backlog", async () => {
  await clearList();

  const inside = await insertAttempts(20, "mock", insideWindow);
  const backlog = await insertAttempts(20, "mock", pastWindow);
  const ids = (await list(10)).map((a) => a.attemptId);

  assert.equal(ids.filter((id) => inside.includes(id)).length, 8);
  assert.equal(ids.filter((id) => backlog.includes(id)).length, 2);
});

test("a type with many attempts does not take every slot", async () => {
  await clearList();
  await insertAttempts(60, "mock", (i) => ({ ...insideWindow(i), updatedAt: from(-5 * MINUTE + i) }));

  const few = await insertAttempts(3, "mock-deliver", insideWindow);
  const ids = (await list(10)).map((a) => a.attemptId);

  assert.equal(ids.length, 10);
  assert.ok(few.every((id) => ids.includes(id)));
});

test("each unresolved attempt gets its turn", async () => {
  await clearList();

  const due = await insertAttempts(60, "mock", pastWindow);
  const seen = new Set();

  for (let call = 0; call < 6; call += 1) {
    for (const { attemptId } of await list(10)) {
      seen.add(attemptId);
      await h.record(attemptId, retryable);
    }
  }

  assert.deepEqual([...seen].sort(), [...due].sort());
});

test("an attempt whose method was deleted is rescheduled, not listed", async () => {
  await clearList();

  const { attemptId } = await h.verifying();

  await h.age(attemptId, 2 * MINUTE);
  await set(attemptId, { method: null });

  const before = h.logs.length;

  assert.equal(await isListed(attemptId), false);
  assertFromNow((await h.getAttempt(attemptId)).nextReconcileAt, RECONCILE_AFTER_MS);
  assert.equal(await isListed(attemptId), false);

  const alerts = h.logs.slice(before).filter((e) => e.event === "payment.attempt.method_missing");

  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].level, "error");
});

test("a replayed start moves the window", async () => {
  const attempt = await h.redirected();
  const { attemptId } = attempt;

  await h.age(attemptId, 20 * MINUTE);

  const replayed = await h.replay(attempt);

  assert.equal(replayed.attemptId, attemptId);
  assert.equal(replayed.status, "redirected");
  assert.equal(replayed.redirect.url, `https://mock.test/pay/${attempt.authority}`);
  assertFromNow((await h.getAttempt(attemptId)).redirectedAt, 0, "redirectedAt");

  // Ten minutes later the window that began with the replay is still open.
  await h.age(attemptId, 10 * MINUTE);
  assert.equal((await h.record(attemptId, retryable, abandoned)).attemptStatus, "redirected");
});

test("a replayed start brings the next question forward and never puts it off", async () => {
  const late = await h.redirected();

  await h.age(late.attemptId, 60 * MINUTE);
  await set(late.attemptId, { reconcileTries: 9, nextReconcileAt: from(5 * 60 * MINUTE) });
  await h.replay(late);
  assert.equal(await isListed(late.attemptId), true);
  assert.equal((await h.getAttempt(late.attemptId)).reconcileTries, 0);

  const due = await h.redirected();

  await h.age(due.attemptId, 2 * MINUTE);
  await h.replay(due);
  assert.equal(await isListed(due.attemptId), true, "a reload of the page does not take a due attempt off the list");
});

test("a replayed start leaves the clock of a verifying or ended attempt alone", async () => {
  const verifying = await h.verifying();

  await h.age(verifying.attemptId, 5 * MINUTE);

  const before = await h.getAttempt(verifying.attemptId);

  assert.equal((await h.replay(verifying)).status, "verifying");
  assert.equal((await h.getAttempt(verifying.attemptId)).redirectedAt, before.redirectedAt);
});

test("an ended attempt is asked again after a callback, until the answer is final", async () => {
  /** An attempt that ended an hour ago in `status`. */
  const ended = async (status) => {
    const attempt = await h.redirected();

    await h.age(attempt.attemptId, 60 * MINUTE);
    if (status === "expired") await h.record(attempt.attemptId, retryable, abandoned);
    else await h.record(attempt.attemptId, { status });
    assert.equal((await h.getAttempt(attempt.attemptId)).status, status);
    await set(attempt.attemptId, { updatedAt: from(-30 * 24 * 60 * MINUTE) });

    return attempt;
  };
  const due = (attemptId) => set(attemptId, { nextReconcileAt: from(-1_000) });
  const clock = async (attemptId) => (await h.getAttempt(attemptId)).nextReconcileAt ?? null;

  for (const status of ["failed", "cancelled", "expired"]) {
    const { attemptId, invoiceId } = await ended(status);
    const events = await failedEvents(invoiceId);
    const rows = await verifications(attemptId);

    assert.equal(await isListed(attemptId), false, `${status}: nobody asked about it`);
    await h.client.payment.beginVerify({ attemptId, peek: true }, auth);
    assert.equal(await clock(attemptId), null, `${status}: a peek changes nothing`);
    await h.record(attemptId, retryable);
    assert.equal(await clock(attemptId), null, `${status}: an unfinished answer alone starts nothing`);

    await h.begin(attemptId);
    assert.equal((await h.getAttempt(attemptId)).status, status);
    assertFromNow(await clock(attemptId), RECONCILE_AFTER_MS);
    assert.equal(await isListed(attemptId), false);

    let tries = 0;

    for (const answer of ["retryable", "pending"]) {
      await due(attemptId);
      assert.equal((await list()).find((a) => a.attemptId === attemptId)?.status, status, `${status}: listed once due`);
      await h.record(attemptId, { status: answer });

      const attempt = await h.getAttempt(attemptId);

      tries += 1;
      assert.equal(attempt.status, status);
      assert.equal(attempt.reconcileTries, tries);
      assertFromNow(attempt.nextReconcileAt, RECONCILE_AFTER_MS * 2 ** (tries - 1));
      assert.equal(await isListed(attemptId), false);
    }

    // A customer who comes back after CMS gave the attempt out is not dropped by the older answer.
    await h.begin(attemptId);
    await h.record(attemptId, retryable, abandoned);
    assert.notEqual(await clock(attemptId), null, `${status}: a callback outlives an older abandoned answer`);

    for (const [answer, extra] of [
      [{ status: "failed", failureCode: "GATEWAY_ERROR" }, {}],
      [{ status: "cancelled" }, {}],
      [retryable, abandoned],
      [{ status: "pending" }, abandoned],
    ]) {
      await h.begin(attemptId);
      await due(attemptId);
      await h.record(attemptId, answer, extra);
      assert.equal(await clock(attemptId), null, `${status}: ${answer.status} is final`);
      assert.equal((await h.getAttempt(attemptId)).status, status);
      assert.equal(await isListed(attemptId), false);
    }
    assert.equal(await failedEvents(invoiceId), events, `${status}: no event`);
    assert.equal(await verifications(attemptId), rows, `${status}: no verification row`);

    await h.begin(attemptId);
    await due(attemptId);
    await h.record(attemptId, paid());
    assert.equal((await h.getAttempt(attemptId)).status, "paid");
    assert.equal(await clock(attemptId), null);
    assert.equal((await h.getInvoice(invoiceId)).status, "paid");
    assert.equal(await paidEvents(invoiceId), 1);
  }
});

test("a wrong amount for an ended attempt is a final answer", async () => {
  const { attemptId } = await h.verifying();

  await h.record(attemptId, { status: "cancelled" });
  await h.begin(attemptId);
  await set(attemptId, { nextReconcileAt: from(-1_000) });
  await h.record(attemptId, paid(money(999_999)));

  const attempt = await h.getAttempt(attemptId);

  assert.equal(attempt.status, "cancelled");
  assert.equal(attempt.nextReconcileAt ?? null, null);
});

test("ending an attempt clears its clock", async () => {
  const rescheduled = async (make = h.redirected) => {
    const attempt = await make();

    await h.age(attempt.attemptId, 60 * MINUTE);
    await h.record(attempt.attemptId, retryable);
    assert.notEqual((await h.getAttempt(attempt.attemptId)).nextReconcileAt ?? null, null);

    return attempt.attemptId;
  };

  for (const [end, status] of [
    [(id) => h.record(id, { status: "failed" }), "failed"],
    [(id) => h.record(id, { status: "cancelled" }), "cancelled"],
    [(id) => h.record(id, retryable, abandoned), "expired"],
    [(id) => h.record(id, windowMissed, abandoned), "failed"],
    [(id) => h.record(id, paid(money(1))), "failed"],
    [(id) => h.record(id, paid()), "paid"],
  ]) {
    const attemptId = await rescheduled();

    await end(attemptId);

    const attempt = await h.getAttempt(attemptId);

    assert.equal(attempt.status, status);
    assert.equal(attempt.nextReconcileAt ?? null, null, status);
  }

  // The customer is at the provider: a failed start does not end the attempt, and the worker still asks about it.
  const redirected = await rescheduled();
  const { nextReconcileAt } = await h.getAttempt(redirected);

  await assert.rejects(h.fail(redirected, "GATEWAY_ERROR"), operationCode("INVALID_TRANSITION"));
  assert.equal((await h.getAttempt(redirected)).status, "redirected");
  assert.equal((await h.getAttempt(redirected)).nextReconcileAt, nextReconcileAt);
});

test("a redirected attempt without an authority expires at its time and takes no slot", async () => {
  // An older CMS without adapter transactions could store the status and then fail to store the authority.
  const halfway = await h.created();
  const whole = await h.redirected();

  for (const { attemptId } of [halfway, whole]) await set(attemptId, { status: "redirected" });
  await list();
  assert.equal((await h.getAttempt(halfway.attemptId)).status, "redirected", "its time is not over");

  for (const { attemptId } of [halfway, whole]) await h.age(attemptId, 21 * MINUTE);
  assert.equal(await isListed(halfway.attemptId), false);
  assert.equal((await h.getAttempt(halfway.attemptId)).status, "expired");
  assert.equal((await h.getAttempt(whole.attemptId)).status, "redirected", "its customer may have paid");
});
