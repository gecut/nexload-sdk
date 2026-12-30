import assert from "node:assert/strict";
import test from "node:test";

import { getPayload } from "payload";

import { cancelInvoice } from "../../dist/payload/index.js";

import { usesTransactions } from "./fixture.mjs";
import { money, operationCode, paid, setup } from "./verify-helpers.mjs";

// SQLite runs without transactions here, so each write of a move is visible at once: a move must be one update, or its
// second write takes back a payment that came between. On Postgres the payment waits for the transaction of the move.
const h = await setup({ transactions: false });

test.after(() => h.destroy());

const isPostgres = process.env.NEXLOAD_TEST_DB === "postgres";
const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const ownerId = String(h.owner.id);
const amount = money(1_000_000);
const method = await h.payload.create({
  collection: "payment-methods",
  data: { type: "card-to-card", title: "Card", isEnabled: true, mode: "live", cards: [{ number: "6037992222222222", holderName: "A", bankName: "B", isEnabled: true }] },
});
let seq = 0;

const startCard = async (invoiceId) =>
  (await h.client.payment.startAttempt({ ownerId, invoiceId, methodId: String(method.id), idempotencyKey: `card-${(seq += 1)}`, expectedPayable: amount }, auth)).attemptId;
const submit = (attemptId) =>
  h.client.payment.submitCardToCard({ attemptId, ownerId, trackingCode: `T-${attemptId}`, payerCardLast4: "1234", paidAt: new Date().toISOString() }, auth);

/** An invoice with a card-to-card attempt that is `created` and a gateway attempt whose customer is at the provider. */
async function twoPaths() {
  const card = await h.redirected();

  return { invoiceId: card.invoiceId, gatewayId: card.attemptId, cardId: await startCard(card.invoiceId) };
}

/**
 * Runs `move` and records the gateway payment right after the first update that gives the invoice the status `status`.
 * Postgres gets the payment started only, because it waits for the row that `move` holds.
 */
async function paidDuring({ gatewayId, status }, move) {
  // The endpoints answer with the instance that Payload keeps for the config, not with the one of the fixture.
  const { db } = await getPayload({ config: h.payload.config });
  const { updateOne } = db;
  let payment;

  db.updateOne = async function (args) {
    const doc = await updateOne.call(this, args);

    if (!payment && doc && args.collection === "payment-invoices" && args.data.status === status) {
      payment = h.record(gatewayId, paid());
      payment.catch(() => {});
      if (!isPostgres) await payment;
    }

    return doc;
  };

  try {
    await move();
  } finally {
    db.updateOne = updateOne;
  }

  assert.ok(payment, "the invoice moved");
  assert.equal((await payment).invoiceStatus, "paid");
}

async function assertPaid({ invoiceId, gatewayId }) {
  const invoice = await h.getInvoice(invoiceId);

  assert.equal(invoice.status, "paid");
  assert.equal(String(invoice.paidAttempt), gatewayId);
  assert.equal(invoice.paidAmount.amount, amount.amount);
}

const moves = {
  submit: { status: "awaiting-review", prepare: () => {}, run: ({ cardId }) => submit(cardId) },
  withdraw: { status: "open", prepare: ({ cardId }) => submit(cardId), run: ({ cardId }) => h.client.payment.withdrawCardToCard({ attemptId: cardId, ownerId }, auth) },
  reject: {
    status: "open",
    prepare: ({ cardId }) => submit(cardId),
    run: async ({ cardId }) => assert.equal((await h.adminPost("payment-attempts", "reject", cardId, h.admin, { reason: "no transfer" })).status, 200),
  },
};

test("the races run in transactions on Postgres", async () => {
  assert.equal(await usesTransactions(h.payload), isPostgres);
});

for (const [name, { status, prepare, run }] of Object.entries(moves)) {
  for (const hasHook of [false, true]) {
    test(`a payment during a ${name} stays on the invoice${hasHook ? ", also with a hook of the host" : ""}`, async () => {
      const paths = await twoPaths();
      const { hooks } = h.payload.collections["payment-invoices"].config;
      const before = hooks.afterChange;

      await prepare(paths);
      if (hasHook) hooks.afterChange = [...(before ?? []), ({ doc }) => doc];

      try {
        await paidDuring({ ...paths, status }, () => run(paths));
      } finally {
        hooks.afterChange = before;
      }

      await assertPaid(paths);
    });
  }
}

for (const isInserted of [false, true]) {
  test(`cancelInvoice ${isInserted ? "after" : "before"} the insert of a card-to-card start: the start gives no card`, async () => {
    const { invoiceId } = await h.redirected();
    const { db } = await getPayload({ config: h.payload.config });
    const { create } = db;
    let isCancelled = false;
    const cancel = async () => {
      isCancelled = true;
      await cancelInvoice(await h.req(), invoiceId);
    };

    db.create = async function (args) {
      if (isCancelled || args.collection !== "payment-attempts") return create.call(this, args);
      if (!isInserted) await cancel();

      const doc = await create.call(this, args);

      if (isInserted) await cancel();

      return doc;
    };

    try {
      await assert.rejects(startCard(invoiceId), operationCode("INVOICE_NOT_OPEN"));
    } finally {
      db.create = create;
    }

    const open = await h.find("payment-attempts", { and: [{ invoice: { equals: invoiceId } }, { status: { equals: "created" } }] });

    assert.equal(isCancelled, true);
    assert.equal((await h.getInvoice(invoiceId)).status, "cancelled");
    assert.deepEqual(open, []);
  });
}

test("a card-to-card start and cancelInvoice at once leave no open attempt on a cancelled invoice", async () => {
  for (let round = 0; round < 5; round += 1) {
    const { invoiceId } = await h.redirected();
    const [started, cancelled] = await Promise.allSettled([startCard(invoiceId), h.req().then((req) => cancelInvoice(req, invoiceId))]);
    const attempts = await h.find("payment-attempts", { and: [{ invoice: { equals: invoiceId } }, { "methodSnapshot.type": { equals: "card-to-card" } }] });

    assert.equal(cancelled.status, "fulfilled", String(cancelled.reason));
    if (started.status === "rejected") operationCode("INVOICE_NOT_OPEN")(started.reason);
    assert.equal((await h.getInvoice(invoiceId)).status, "cancelled");
    for (const { status } of attempts) assert.equal(status, "cancelled", `round ${round}`);
  }
});

test("a submit and cancelInvoice at once: one of them wins, and both rows agree", async () => {
  for (let round = 0; round < 5; round += 1) {
    const { invoiceId, gatewayId, cardId } = await twoPaths();
    const [submitted, cancelled] = await Promise.allSettled([submit(cardId), h.req().then((req) => cancelInvoice(req, invoiceId))]);
    const status = (await h.getInvoice(invoiceId)).status;
    const card = (await h.getAttempt(cardId)).status;

    assert.notEqual(submitted.status, cancelled.status, `${String(submitted.reason)} / ${String(cancelled.reason)}`);
    // A deadlock would end here too, so the loser must say why it lost.
    if (submitted.status === "fulfilled") {
      assert.equal(cancelled.reason.code, "INVOICE_NOT_OPEN");
      assert.deepEqual([status, card], ["awaiting-review", "awaiting-review"]);
    } else {
      assert.equal(submitted.reason.code, "INVALID_TRANSITION");
      assert.deepEqual([status, card], ["cancelled", "cancelled"]);
    }
    assert.equal((await h.getAttempt(gatewayId)).status, "redirected");
  }
});

test("without adapter transactions a hook of the host does not run for a move, and with them it does", async () => {
  const { attemptId, invoiceId } = await h.verifying();
  const { hooks } = h.payload.collections["payment-invoices"].config;
  const before = hooks.afterChange;
  const seen = [];

  hooks.afterChange = [...(before ?? []), ({ doc }) => void seen.push(doc.status)];

  try {
    await h.record(attemptId, paid());
  } finally {
    hooks.afterChange = before;
  }

  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.deepEqual(seen, isPostgres ? ["paid"] : []);
});
