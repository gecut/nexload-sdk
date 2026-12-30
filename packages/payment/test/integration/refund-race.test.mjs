import assert from "node:assert/strict";
import test from "node:test";

import { mockDescriptor } from "../../dist/index.js";

import { usesTransactions } from "./fixture.mjs";
import { money, paid, setup } from "./verify-helpers.mjs";

// A refund holds its invoice row, which needs a transaction. On Postgres the second refund waits for the first one.
// SQLite refuses it as busy, and the driver then keeps a statement open that fails later writes. So there each race
// runs once on a boot of its own, some calls may have no answer, and what is stored must agree with the answers.
const onPostgres = process.env.NEXLOAD_TEST_DB === "postgres";
const ROUNDS = onPostgres ? 5 : 1;

// Payload pushes one schema only once per process. Each boot here has a database of its own.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

const bnpl = { ...mockDescriptor, type: "mock-bnpl", capabilities: { ...mockDescriptor.capabilities, cancel: true, update: true } };
const items = [
  { id: "a", title: "A", quantity: 1, unitPrice: money(40) },
  { id: "b", title: "B", quantity: 1, unitPrice: money(60) },
];

const isBusy = (error) => /SQLITE_BUSY|database is locked/.test(`${error} ${error?.cause}`);

/** Runs admin calls at the same time. Returns the answers, without the calls that SQLite refused as busy. */
async function race(calls) {
  const settled = await Promise.allSettled(calls.map((call) => call()));

  for (const { status, reason } of settled) if (status === "rejected" && (onPostgres || !isBusy(reason))) throw reason;

  const answers = settled.filter(({ status }) => status === "fulfilled").map(({ value }) => value);

  assert.ok(answers.length > 0);

  return answers;
}

const codes = (answers) => answers.map(({ status, body }) => (status === 200 ? "ok" : body.code)).toSorted();

async function boot(t) {
  const h = await setup({ methodTypes: [bnpl] });

  t.after(async () => {
    await h.destroy();
    // Payload answers endpoint calls with an instance that it keeps for the process. The next boot needs its own.
    globalThis._payload.delete("default");
  });
  assert.equal(await usesTransactions(h.payload), true);
  await h.login(h.admin);

  const refund = (invoiceId, amount, extra = {}) => () =>
    h.adminPost("payment-invoices", "refund", invoiceId, h.admin, { baseAmount: money(amount), reason: "x", mode: "manual", ...extra });
  const refundsOf = (invoiceId) => h.find("payment-refunds", { invoice: { equals: invoiceId } });

  return {
    ...h,
    refund,
    refundsOf,
    /** A partial provider refund of one line. */
    provider: (invoiceId, amount, id) => refund(invoiceId, amount, { mode: "provider", items: [{ id, quantity: 1 }] }),
    retry: (taskId) => () => h.adminPost("payment-tasks", "retry", taskId, h.admin),

    async paidInvoice() {
      const attempt = await h.verifying({ type: "mock-bnpl", amount: money(100), items });

      await h.record(attempt.attemptId, paid(money(100)));

      return attempt;
    },

    /** One row for each refund that was answered, and the invoice counts exactly the recorded ones. */
    async assertStored(invoiceId, answers) {
      const rows = await refundsOf(invoiceId);
      const answered = new Set(answers.filter(({ status }) => status === 200).map(({ body }) => body.refundId));
      const recorded = rows.filter(({ status }) => status === "recorded").reduce((sum, { amount }) => sum + amount.amount, 0);

      assert.deepEqual(rows.map(({ id }) => String(id)).toSorted(), [...answered].toSorted());
      assert.equal((await h.getInvoice(invoiceId)).refundedAmount?.amount ?? 0, recorded);
      assert.ok(recorded <= 100);
    },
  };
}

test("two refunds that do not fit together: one is refused", async (t) => {
  const { assertStored, paidInvoice, refund } = await boot(t);

  for (let round = 0; round < ROUNDS; round += 1) {
    const { invoiceId } = await paidInvoice();
    const answers = await race([refund(invoiceId, 60), refund(invoiceId, 60)]);

    if (onPostgres) assert.deepEqual(codes(answers), ["REFUND_EXCEEDS_PAID", "ok"]);
    await assertStored(invoiceId, answers);
  }
});

test("two refunds that fit add up", async (t) => {
  const { assertStored, getInvoice, paidInvoice, refund } = await boot(t);

  for (let round = 0; round < ROUNDS; round += 1) {
    const { invoiceId } = await paidInvoice();
    const answers = await race([refund(invoiceId, 40), refund(invoiceId, 40)]);

    if (onPostgres) {
      assert.deepEqual(codes(answers), ["ok", "ok"]);
      assert.deepEqual((await getInvoice(invoiceId)).refundedAmount, money(80));
    }
    await assertStored(invoiceId, answers);
  }
});

test("one key sent twice at once is one refund", async (t) => {
  const { assertStored, paidInvoice, refund, refundsOf } = await boot(t);

  for (let round = 0; round < ROUNDS; round += 1) {
    const { invoiceId } = await paidInvoice();
    const call = refund(invoiceId, 40, { idempotencyKey: "form-1" });
    const answers = await race([call, call]);

    if (onPostgres) assert.deepEqual(codes(answers), ["ok", "ok"]);
    assert.equal((await refundsOf(invoiceId)).length, 1);
    await assertStored(invoiceId, answers);
  }
});

test("two provider refunds at once: one is in progress", async (t) => {
  const { assertStored, count, paidInvoice, provider, refundsOf } = await boot(t);

  for (let round = 0; round < ROUNDS; round += 1) {
    const { invoiceId, attemptId } = await paidInvoice();
    const answers = await race([provider(invoiceId, 40, "a"), provider(invoiceId, 60, "b")]);

    if (onPostgres) assert.deepEqual(codes(answers), ["REFUND_IN_PROGRESS", "ok"]);
    assert.equal((await refundsOf(invoiceId)).length, 1);
    assert.equal(await count("payment-tasks", { attempt: { equals: attemptId } }), 1);
    await assertStored(invoiceId, answers);
  }
});

test("a retry of a failed provider refund against a new one: one is in progress", async (t) => {
  const { client, count, paidInvoice, provider, refundsOf, retry, serviceToken } = await boot(t);
  const auth = { headers: { Authorization: `Bearer ${serviceToken}` } };

  for (let round = 0; round < ROUNDS; round += 1) {
    const { invoiceId, attemptId } = await paidInvoice();

    assert.equal((await provider(invoiceId, 40, "a")()).status, 200);

    const { tasks } = await client.payment.claimTasks({ limit: 50, leaseMs: 60_000 }, auth);
    const { taskId, claimedAt } = tasks.find((task) => task.attemptId === attemptId);

    await client.payment.reportTask({ taskId, claimedAt, outcome: "failed", error: "DOWN" }, auth);

    const calls = [retry(taskId), provider(invoiceId, 60, "b")];
    const answers = await race(round % 2 ? calls : calls.toReversed());

    if (onPostgres) assert.deepEqual(codes(answers), ["REFUND_IN_PROGRESS", "ok"]);
    assert.equal((await refundsOf(invoiceId)).filter(({ status }) => status === "queued").length, 1);
    assert.equal(await count("payment-tasks", { and: [{ attempt: { equals: attemptId } }, { status: { equals: "queued" } }] }), 1);
  }
});
