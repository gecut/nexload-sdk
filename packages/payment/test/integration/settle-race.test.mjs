import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { getPayload } from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor } from "../../dist/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createServiceClient, isPostgres, usesTransactions } from "./fixture.mjs";
import { money, operationCode, paid, setup } from "./verify-helpers.mjs";

// Everything that can meet the payment of an attempt, at the same moment. After each round, whatever came first: one
// success row for each authority, one paid event for each captured payment, and a `paid` attempt.
const h = await setup({ isSerial: true });

test.after(() => h.destroy());

/** The database of the instance that answers the operations; the router boots its own from the same config. */
const { db } = await getPayload({ config: h.payload.config });
const ROUNDS = 5;
const MINUTE = 60_000;
/** Longer than the verify window of `mock` (10 minutes) and the margin after it (5 minutes). */
const AGED = 26 * MINUTE;
const CALLBACK_URL = "https://api.example.test/payment/callback";
const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const ownerId = String(h.owner.id);
const amount = money(1_000_000);
const retryable = { status: "retryable", failureCode: "PENDING" };

/** What the provider answers for each attempt, and what it waits for first. */
const answers = new Map();

async function ask(kind, ctx) {
  const answer = answers.get(ctx.attempt.id);

  assert.ok(answer, `unexpected ${kind} of attempt ${ctx.attempt.id}`);

  return answer(kind);
}

const { parseCallback, redact } = mockAdapter();
const adapter = defineAdapter(mockDescriptor, {
  request: async (ctx) => ({ authority: `mock-${ctx.attempt.id}`, redirect: { method: "GET", url: "https://mock.test/pay" } }),
  verify: (ctx) => ask("verify", ctx),
  inquiry: (ctx) => ask("inquiry", ctx),
  parseCallback,
  redact,
});
const server = createPaymentServer({
  cms: createServiceClient(h.payload, h.serviceToken),
  sealPrivateKeys: [h.keys.privateKey],
  callbackUrl: CALLBACK_URL,
  resultUrl: "https://shop.example.test/payment/result",
  adapters: [adapter],
  logger: createTestLogger({ level: "debug" }).logger,
});
const worker = server.worker({ intervalMs: 3_600_000 });

test.after(() => worker.stop());

const mockOptions = { methodData: { credentialsInput: { merchant: "merchant-race" } } };

/** The customer comes back. Returns the status that the browser gets. */
async function comeBack({ attemptId, authority }) {
  const response = await server.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?${new URLSearchParams({ status: "success", authority })}`));

  return new URL(response.headers.get("Location")).searchParams.get("status");
}

/** Starts `runs` in an order that changes with the round and with a growing gap of a few milliseconds. Returns how each one ended. */
function race(round, ...runs) {
  const order = round % 2 === 0 ? runs : [...runs].reverse();
  const started = new Map(
    order.map((run, position) => [
      run,
      (async () => {
        if (position > 0 && round > 0) await sleep(position * round * 3);

        return run();
      })(),
    ]),
  );

  return Promise.allSettled(runs.map((run) => started.get(run)));
}

/** The values of `results`, all of which must have succeeded. */
const values = (results) =>
  results.map((result) => {
    assert.equal(result.status, "fulfilled", String(result.reason));

    return result.value;
  });

const eventsOf = async (invoiceId, name) =>
  (await h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] })).map((event) => String(event.payload.attemptId));

/** Asserts that each of `attempts`, all on one invoice and all captured, is booked once: the invoice took one of them. */
async function assertBookedOnce(...attempts) {
  const [{ invoiceId }] = attempts;
  const ids = attempts.map(({ attemptId }) => attemptId);

  for (const attemptId of ids) {
    const attempt = await h.getAttempt(attemptId);
    const successes = await h.find("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { outcome: { equals: "succeeded" } }] });

    assert.equal(attempt.status, "paid");
    assert.equal(attempt.nextReconcileAt ?? null, null);
    assert.equal(successes.length, 1);
    assert.ok(successes[0].successKey);
  }

  const invoice = await h.getInvoice(invoiceId);
  const taken = await eventsOf(invoiceId, "onInvoicePaid");
  const late = await eventsOf(invoiceId, "onInvoicePaidLate");

  assert.equal(invoice.status, "paid");
  assert.deepEqual(taken, [String(invoice.paidAttempt)]);
  assert.deepEqual([...taken, ...late].sort(), ids.sort());
}

/** Another attempt on the invoice of `attempt`, whose customer is at the provider too. */
async function secondAttempt({ invoiceId, methodId }) {
  const { attemptId } = await h.client.payment.startAttempt({ ownerId, invoiceId, methodId, idempotencyKey: "second", expectedPayable: amount }, auth);
  const authority = `AUTH-${attemptId}`;

  await h.attach(attemptId, { authority });

  return { attemptId, invoiceId, authority };
}

test("the races run in transactions", async () => {
  assert.equal(await usesTransactions(h.payload), true);
});

test("a callback and the worker confirm one payment", async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const attempt = await h.redirected(mockOptions);
    const asked = { verify: Promise.withResolvers(), inquiry: Promise.withResolvers() };
    const kinds = [];

    // Both answers leave the provider only when both sides have asked, so both reports are on their way together.
    answers.set(attempt.attemptId, async (kind) => {
      kinds.push(kind);
      asked[kind].resolve();
      await Promise.all([asked.verify.promise, asked.inquiry.promise]);
      if (kind === (round % 2 === 0 ? "verify" : "inquiry")) await sleep(round);

      return kind === "verify" ? paid() : { ...paid(), status: "already-verified" };
    });
    await h.age(attempt.attemptId, 5 * MINUTE);

    const pass = worker.tick();

    await asked.inquiry.promise;

    const [status] = values(await race(0, () => comeBack(attempt)));

    await pass;
    assert.deepEqual(kinds, ["inquiry", "verify"]);
    assert.equal(status, "paid", `round ${round}`);
    await assertBookedOnce(attempt);
  }
});

test("a callback with a payment beside the end of an abandoned attempt", async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const attempt = await h.redirected(mockOptions);

    answers.set(attempt.attemptId, async () => paid());
    await h.age(attempt.attemptId, AGED);

    const [status] = values(await race(round, () => comeBack(attempt), () => h.record(attempt.attemptId, retryable, { abandoned: true })));

    assert.equal(status, "paid", `round ${round}`);
    await assertBookedOnce(attempt);
  }
});

test("a repeated start beside the end of an abandoned attempt sends nobody to an ended one", async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const attempt = await h.redirected(mockOptions);

    await h.age(attempt.attemptId, AGED);

    const [replayed] = values(await race(round, () => h.replay(attempt), () => h.record(attempt.attemptId, retryable, { abandoned: true })));
    const { status } = await h.getAttempt(attempt.attemptId);

    if (replayed.redirect) assert.equal(status, "redirected", `round ${round}`);
    else assert.deepEqual([replayed.status, status], ["expired", "expired"], `round ${round}`);

    // The customer may have paid on the page that was open all along.
    await h.record(attempt.attemptId, paid());
    await assertBookedOnce(attempt);
  }
});

test("a callback that begins beside the end of an abandoned attempt still verifies", async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const attempt = await h.redirected(mockOptions);

    await h.age(attempt.attemptId, AGED);

    const [begun] = values(await race(round, () => h.begin(attempt.attemptId), () => h.record(attempt.attemptId, retryable, { abandoned: true })));
    const stored = await h.getAttempt(attempt.attemptId);

    assert.equal(begun.state, "verify");
    assert.ok(["verifying", "expired"].includes(stored.status), stored.status);
    // Nobody may record the answer of this verify, so an ended attempt must be asked about again.
    if (stored.status === "expired") assert.ok(stored.nextReconcileAt, `round ${round}`);

    await h.record(attempt.attemptId, paid());
    await assertBookedOnce(attempt);
  }
});

const noPayment = {
  failed: [{ status: "failed", failureCode: "GATEWAY_ERROR" }],
  cancelled: [{ status: "cancelled" }],
  "missed-window": [{ status: "failed", failureCode: "VERIFY_WINDOW_MISSED" }, { abandoned: true }],
};

for (const [name, [report, extra]] of Object.entries(noPayment)) {
  test(`a payment beside a ${name} report of the same attempt`, async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const attempt = await h.redirected(mockOptions);

      await h.age(attempt.attemptId, AGED);

      const [recorded] = values(await race(round, () => h.record(attempt.attemptId, paid()), () => h.record(attempt.attemptId, report, extra)));

      assert.equal(recorded.attemptStatus, "paid", `round ${round}`);
      await assertBookedOnce(attempt);
    }
  });
}

test("two attempts of one invoice that are paid at once: the invoice takes one, the other is late", async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const first = await h.redirected(mockOptions);
    const second = await secondAttempt(first);
    const recorded = values(await race(round, () => h.record(first.attemptId, paid()), () => h.record(second.attemptId, { ...paid(), refNumber: "ref-2" })));

    assert.deepEqual(recorded.map(({ attemptStatus }) => attemptStatus), ["paid", "paid"]);
    assert.equal(recorded.filter(({ late }) => late === true).length, 1, `round ${round}`);
    await assertBookedOnce(first, second);
  }
});

// The approval holds the invoice between its check and the payment.
test("an approval beside a gateway payment: the invoice takes one of them", async () => {
  const method = await h.payload.create({
    collection: "payment-methods",
    data: { type: "card-to-card", title: "Card", isEnabled: true, mode: "live", cards: [{ number: "6037992222222222", holderName: "A", bankName: "B", isEnabled: true }] },
  });

  await h.login(h.admin);
  for (let round = 0; round < ROUNDS; round += 1) {
    const gateway = await h.redirected(mockOptions);
    const { attemptId } = await h.client.payment.startAttempt(
      { ownerId, invoiceId: gateway.invoiceId, methodId: String(method.id), idempotencyKey: "card", expectedPayable: amount },
      auth,
    );

    await h.client.payment.submitCardToCard({ attemptId, ownerId, trackingCode: "T-1", payerCardLast4: "1234", paidAt: new Date().toISOString() }, auth);

    const [approved] = values(await race(round, () => h.adminPost("payment-attempts", "approve", attemptId, h.admin), () => h.record(gateway.attemptId, paid())));

    if (approved.status === 200) {
      await assertBookedOnce(gateway, { attemptId, invoiceId: gateway.invoiceId });
    } else {
      // The gateway came first. The transfer was not booked, so the admin still sees it and can reject it.
      assert.deepEqual([approved.status, approved.body.code ?? approved.body.error?.code], [409, "INVALID_TRANSITION"]);
      assert.equal((await h.getAttempt(attemptId)).status, "awaiting-review");
      await assertBookedOnce(gateway);
    }
  }
});

/**
 * An attach that has read an open attempt, whose time then runs out before the attach writes, beside a list that ends old
 * attempts. `first` is the status that is written first; the other write comes after it, from what it read before. On
 * SQLite nobody writes while the attach has its transaction, so there the second one begins after the first one ended.
 */
async function attachAsItExpires(attemptId, first) {
  const { updateOne } = db;
  const attachRead = Promise.withResolvers();
  const listRead = Promise.withResolvers();
  const runs = {};
  const expire = async () => {
    await h.setColumns("payment-attempts", attemptId, { expiresAt: new Date(Date.now() - 1_000).toISOString() });

    return h.client.payment.listStuckAttempts({ limit: 100 }, auth);
  };

  if (!isPostgres) {
    const run = { redirected: () => h.attach(attemptId), expired: expire };

    for (const status of [first, first === "expired" ? "redirected" : "expired"]) {
      runs[status] = run[status]();
      await Promise.allSettled([runs[status]]);
    }

    return runs;
  }

  db.updateOne = async function (args) {
    const status = args.collection === "payment-attempts" ? args.data.status : undefined;

    if (status === "redirected") {
      attachRead.resolve();
      await listRead.promise;
      if (first === "expired") await Promise.allSettled([runs.expired]);
    }
    if (status === "expired") {
      listRead.resolve();
      if (first === "redirected") await Promise.allSettled([runs.redirected]);
    }

    return updateOne.call(this, args);
  };

  try {
    runs.redirected = h.attach(attemptId);
    await Promise.race([attachRead.promise, runs.redirected]);
    runs.expired = expire();
    // Also when the list had nothing to end, so that no write waits for ever.
    runs.expired.then(listRead.resolve, listRead.resolve);
    await Promise.allSettled(Object.values(runs));
  } finally {
    db.updateOne = updateOne;
  }

  return runs;
}

for (const first of ["redirected", "expired"]) {
  test(`an authority that arrives as its attempt expires, ${first} first: no redirect of an ended attempt`, async () => {
    const { attemptId } = await h.created(mockOptions);
    const runs = await attachAsItExpires(attemptId, first);
    const { status, redirect, authority } = await h.getAttempt(attemptId);

    await runs.expired;
    assert.equal(status, first);
    if (first === "redirected") {
      assert.deepEqual(await runs.redirected, { status: "redirected" });
      assert.ok(redirect && authority);
    } else {
      await assert.rejects(runs.redirected, operationCode("INVALID_TRANSITION"));
      assert.equal(redirect ?? authority ?? null, null);
    }
  });
}

test("a failed start beside the authority of another start: a redirect only for an attempt that is open", async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const { attemptId, invoiceId } = await h.created(mockOptions);
    const [failed, attached] = await race(round, () => h.fail(attemptId, "GATEWAY_ERROR"), () => h.attach(attemptId));
    const { status, redirect } = await h.getAttempt(attemptId);

    assert.notEqual(failed.status, attached.status, `round ${round}: ${String(failed.reason)} / ${String(attached.reason)}`);
    operationCode("INVALID_TRANSITION")((failed.reason ?? attached.reason));
    assert.equal(status, attached.status === "fulfilled" ? "redirected" : "failed", `round ${round}`);
    assert.equal(Boolean(redirect), status === "redirected");
    assert.deepEqual(await eventsOf(invoiceId, "onAttemptFailed"), status === "failed" ? [attemptId] : []);
  }
});

test("two reports without an answer keep the references of both", async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const { attemptId } = await h.verifying({ ...mockOptions, providerRef: { a: 1 } });

    values(await race(round, () => h.record(attemptId, { ...retryable, providerRef: { b: 2 } }), () => h.record(attemptId, { ...retryable, providerRef: { c: 3 } })));
    assert.deepEqual((await h.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 }, `round ${round}`);
  }
});
