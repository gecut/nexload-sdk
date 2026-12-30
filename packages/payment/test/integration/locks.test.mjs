import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { getPayload } from "payload";

import { usesTransactions } from "./fixture.mjs";
import { money, paid, setup } from "./verify-helpers.mjs";

// What the row locks and the pool of Postgres do to operations that run at the same time.

const amount = money(1_000_000);
const HOLD_MS = 300;

if (process.env.NEXLOAD_TEST_DB === "postgres") await describePostgres();
else test("operations that wait for a row lock", { skip: "SQLite has no row locks: a second write transaction is refused as busy" }, () => {});

async function describePostgres() {
  const h = await setup();
  const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
  const ownerId = String(h.owner.id);
  /** The database of the instance that answers the operations; the router boots its own from the same config. */
  const { db } = await getPayload({ config: h.payload.config });

  test.after(() => h.destroy());

  /** The number of connections in the state that `condition` names whose last statement was on the schema of this boot: other files run beside this one. */
  const connections = async (condition) =>
    (await h.payload.db.pool.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE position($1 in query) > 0 AND pid <> pg_backend_pid() AND ${condition}`, [h.payload.db.schemaName])).rows[0].n;
  const waiting = () => connections("wait_event_type = 'Lock'");
  const successes = (attemptId) => h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { outcome: { equals: "succeeded" } }] });
  const events = (invoiceId, name) => h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });

  /** Holds the transaction that gives an attempt the status `paid`, right after that update, until `release` settles. */
  function holdClaim(release) {
    const { updateOne } = db;
    const held = Promise.withResolvers();

    db.updateOne = async function (args) {
      const doc = await updateOne.call(this, args);

      if (doc && args.collection === "payment-attempts" && args.data.status === "paid") {
        db.updateOne = updateOne;
        held.resolve();
        await release;
      }

      return doc;
    };

    return held.promise;
  }

  test("a second payment report waits for the transaction of the first and then finds the attempt paid", async () => {
    assert.equal(await usesTransactions(h.payload), true);

    const { attemptId, invoiceId } = await h.verifying();
    const release = Promise.withResolvers();
    const held = holdClaim(release.promise);
    const first = h.record(attemptId, paid());

    await held;

    let isSettled = false;
    const second = h.record(attemptId, { ...paid(), status: "already-verified" }).finally(() => {
      isSettled = true;
    });

    await sleep(HOLD_MS);
    assert.equal(isSettled, false);
    assert.equal(await waiting(), 1);
    release.resolve();

    const expected = { attemptStatus: "paid", invoiceStatus: "paid", invoiceId };

    assert.deepEqual(await Promise.all([first, second]), [expected, expected]);
    assert.equal(await successes(attemptId), 1);
    assert.equal(await events(invoiceId, "onInvoicePaid"), 1);
  });

  test("a payment that waits for another transaction on its attempt is recorded after it", async () => {
    const { attemptId, invoiceId } = await h.redirected();
    const client = await h.payload.db.pool.connect();
    let recorded;

    try {
      await client.query("BEGIN");
      await client.query(`UPDATE "${h.payload.db.schemaName}"."payment_attempts" SET "failure_code" = 'HELD' WHERE "id" = $1`, [attemptId]);
      recorded = h.record(attemptId, paid());
      await sleep(HOLD_MS);
      assert.equal(await waiting(), 1);
      await client.query("COMMIT");
    } finally {
      client.release();
    }

    assert.equal((await recorded).attemptStatus, "paid");
    assert.equal((await h.getAttempt(attemptId)).status, "paid");
    assert.equal(await events(invoiceId, "onInvoicePaid"), 1);
  });

  test("a refused success row ends its transaction, and every connection still works", async () => {
    const poolSize = h.payload.db.pool.options.max;
    // More than the pool has connections, so that each one runs into it.
    const attempts = await Promise.all(Array.from({ length: poolSize + 2 }, () => h.verifying()));

    for (const { attemptId, authority } of attempts) {
      await h.payload.create({
        collection: "payment-verifications",
        data: { attempt: Number(attemptId), provider: "mock", authority, outcome: "succeeded", successKey: `mock:${authority}`, receivedAt: new Date().toISOString() },
      });
    }

    const recorded = await Promise.all(attempts.map(({ attemptId }) => h.record(attemptId, paid())));

    for (const [index, { attemptId, invoiceId }] of attempts.entries()) {
      // The answer is what the database holds after the rollback, not what the refused report would have made of it.
      assert.deepEqual(recorded[index], { attemptStatus: "verifying", invoiceStatus: "open", invoiceId });
      assert.equal((await h.getAttempt(attemptId)).status, "verifying");
      assert.equal(await successes(attemptId), 1);
    }

    assert.equal(await connections("state LIKE 'idle in transaction%'"), 0);
    assert.equal((await Promise.all(Array.from({ length: poolSize }, () => db.pool.query("SELECT pg_sleep(0.01)")))).length, poolSize);
  });

  /**
   * Makes each hold of a row last a little before its request goes on, so that the others arrive meanwhile. `next()`
   * settles after the next hold; `restore()` ends this.
   */
  function slowHolds() {
    const { updateOne } = db;
    let held = Promise.withResolvers();

    db.updateOne = async function (args) {
      const doc = await updateOne.call(this, args);

      if (Object.keys(args.data).join() === "updatedAt") {
        held.resolve();
        await sleep(50);
      }

      return doc;
    };

    return {
      next: () => (held = Promise.withResolvers()).promise,
      restore: () => {
        db.updateOne = updateOne;
      },
    };
  }

  test("payments and reviews on one invoice wait for each other in one order", async (t) => {
    const card = await h.payload.create({
      collection: "payment-methods",
      data: { type: "card-to-card", title: "Card", isEnabled: true, mode: "live", cards: [{ number: "6037992222222222", holderName: "A", bankName: "B", isEnabled: true }] },
    });

    await h.login(h.admin);

    const holds = slowHolds();

    t.after(holds.restore);
    for (let round = 0; round < 3; round += 1) {
      const first = await h.redirected();
      const { invoiceId, methodId } = first;
      const start = async (method, idempotencyKey) =>
        (await h.client.payment.startAttempt({ ownerId, invoiceId, methodId: String(method), idempotencyKey, expectedPayable: amount }, auth)).attemptId;
      const cardId = await start(card.id, "card");
      const gatewayIds = [first.attemptId];

      for (let n = 0; n < 7; n += 1) {
        const attemptId = await start(methodId, `gateway-${n}`);

        await h.attach(attemptId);
        gatewayIds.push(attemptId);
      }
      await h.client.payment.submitCardToCard({ attemptId: cardId, ownerId, trackingCode: "T-1", payerCardLast4: "1234", paidAt: new Date().toISOString() }, auth);

      // 20 calls on 10 connections: approvals and rejections side by side, and every payment twice once the first of them
      // holds its attempt. One that is not refused for a reason of ours fails here, a deadlock too.
      const review = (action) => h.adminPost("payment-attempts", action, cardId, h.admin, action === "reject" ? { reason: "no transfer" } : {});
      const held = holds.next();
      const reviewing = ["approve", "reject", "approve", "reject"].map(review);

      // A rejection that is done before any approval began needs no hold.
      await Promise.race([held, Promise.all(reviewing)]);

      const recording = [...gatewayIds, ...gatewayIds].map((attemptId) => h.record(attemptId, paid()));

      assert.equal(reviewing.length + recording.length, 20);

      const [reviews, recorded] = await Promise.all([Promise.all(reviewing), Promise.all(recording)]);

      for (const { attemptStatus } of recorded) assert.equal(attemptStatus, "paid");
      for (const { status, body } of reviews) assert.ok(status === 200 || (status === 409 && JSON.stringify(body).includes("INVALID_TRANSITION")), JSON.stringify(body));
      assert.ok(reviews.filter(({ status }) => status === 200).length <= 1);

      const isApproved = (await h.getAttempt(cardId)).status === "paid";
      const captured = [...gatewayIds, ...(isApproved ? [cardId] : [])];

      for (const attemptId of captured) assert.equal(await successes(attemptId), 1);
      assert.equal((await h.getInvoice(invoiceId)).status, "paid");
      assert.equal(await events(invoiceId, "onInvoicePaid"), 1);
      assert.equal(await events(invoiceId, "onInvoicePaidLate"), captured.length - 1);
    }
    assert.equal(await waiting(), 0);
  });
}
