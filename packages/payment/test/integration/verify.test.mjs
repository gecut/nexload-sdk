import assert from "node:assert/strict";
import test from "node:test";

import { cancelInvoice, createInvoice } from "../../dist/payload/index.js";

import { money, operationCode, paid, setup } from "./verify-helpers.mjs";

const h = await setup();

test.after(() => h.destroy());

const eventsFor = (invoiceId, name) => h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });

test("beginVerify moves redirected to verifying and returns what verify needs", async () => {
  const { attemptId, authority } = await h.redirected({ providerRef: { trackingCode: "T-1" } });
  const r = await h.begin(attemptId);

  assert.equal(r.state, "verify");
  assert.deepEqual(r.payable, money(1_000_000));
  assert.equal(r.methodType, "mock");
  assert.equal(r.mode, "sandbox");
  assert.equal(r.authority, authority);
  assert.deepEqual(r.providerRef, { trackingCode: "T-1" });
  assert.equal((await h.getAttempt(attemptId)).status, "verifying");

  // A second callback for the same attempt verifies again; provider verify is idempotent.
  assert.equal((await h.begin(attemptId)).state, "verify");
});

test("beginVerify on paid attempt returns final", async () => {
  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  assert.deepEqual(await h.begin(attemptId), { state: "final", status: "paid", invoiceId });
});

test("beginVerify refuses an attempt with no authority and a missing attempt", async () => {
  const method = await h.payload.create({ collection: "payment-methods", data: { type: "mock", title: "m", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "o-created" }, owner: h.owner.id, amount: money(1_000) });
  const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
  const started = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: "k-created", expectedPayable: money(1_000) },
    auth,
  );

  await assert.rejects(h.begin(started.attemptId), operationCode("INVALID_TRANSITION"));
  await assert.rejects(h.begin("999999"), operationCode("ATTEMPT_NOT_FOUND"));
});

test("beginVerify on an ended attempt with an authority returns verify and leaves its status", async () => {
  for (const status of ["expired", "failed", "cancelled"]) {
    const { attemptId, invoiceId, authority } = await h.redirected();

    // For example the TTL ran out while the customer was still at the gateway.
    await h.payload.update({ collection: "payment-attempts", id: attemptId, data: { status } });

    const r = await h.begin(attemptId);

    assert.equal(r.state, "verify", status);
    assert.equal(r.authority, authority);
    assert.deepEqual(r.payable, money(1_000_000));
    assert.equal((await h.getAttempt(attemptId)).status, status);

    // The late callback's verify succeeded: the invoice is still open, so it is paid.
    assert.deepEqual(await h.record(attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId });
  }
});

test("beginVerify on an ended attempt without an authority returns final", async () => {
  const method = await h.payload.create({ collection: "payment-methods", data: { type: "mock", title: "ended-no-auth", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "o-ended-no-auth" }, owner: h.owner.id, amount: money(1_000) });
  const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
  const started = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: "k-ended-no-auth", expectedPayable: money(1_000) },
    auth,
  );

  await h.payload.update({ collection: "payment-attempts", id: started.attemptId, data: { status: "expired" } });

  assert.deepEqual(await h.begin(started.attemptId), { state: "final", status: "expired", invoiceId: invoice.id });
});

test("full cycle writes one verification and one onInvoicePaid event", async () => {
  const { attemptId, invoiceId, authority } = await h.verifying();
  const r = await h.record(attemptId, paid());

  assert.deepEqual(r, { attemptStatus: "paid", invoiceStatus: "paid", invoiceId });

  const verifications = await h.find("payment-verifications", { attempt: { equals: attemptId } });

  assert.equal(verifications.length, 1);
  assert.equal(verifications[0].outcome, "succeeded");
  assert.equal(verifications[0].successKey, `mock:${authority}`);
  assert.equal(verifications[0].provider, "mock");
  assert.equal(verifications[0].authority, authority);
  assert.equal(verifications[0].refNumber, "ref-1");
  assert.deepEqual({ amount: verifications[0].verifiedAmount.amount, unit: verifications[0].verifiedAmount.unit }, money(1_000_000));

  const invoice = await h.getInvoice(invoiceId);

  assert.equal(invoice.status, "paid");
  assert.equal(String(invoice.paidAttempt), attemptId);
  assert.equal(invoice.paidAmount.amount, 1_000_000);
  assert.equal(invoice.paidAmount.unit, "IRR");
  assert.equal(typeof invoice.paidAt, "string");
  assert.equal(invoice.delivery.status, "not-required");
  assert.equal((await h.getAttempt(attemptId)).status, "paid");

  const events = await eventsFor(invoiceId, "onInvoicePaid");

  assert.equal(events.length, 1);
  assert.equal(events[0].payload.attemptId, attemptId);

  // A repeated report (callback after reconciler, `already-verified`) changes nothing.
  assert.deepEqual(await h.record(attemptId, { ...paid(), status: "already-verified" }), r);
  assert.equal(await h.count("payment-verifications", { attempt: { equals: attemptId } }), 1);
  assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 1);
});

test("the reconciler can record a success straight from redirected", async () => {
  const { attemptId, invoiceId } = await h.redirected();

  assert.deepEqual(await h.record(attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId });
});

test("the unique successKey refuses a second success row even when the attempt guard is bypassed", async () => {
  const { attemptId, invoiceId, authority } = await h.verifying();

  // Another request already committed the success row (the attempt guard is what normally stops it).
  await h.payload.create({
    collection: "payment-verifications",
    data: { attempt: Number(attemptId), provider: "mock", authority, outcome: "succeeded", successKey: `mock:${authority}`, receivedAt: new Date().toISOString() },
  });

  const r = await h.record(attemptId, paid());

  assert.equal(r.invoiceId, invoiceId);
  assert.equal(await h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { successKey: { exists: true } }] }), 1);
  // This request's writes rolled back with the refused insert: no second event, invoice untouched.
  assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 0);
  assert.equal((await h.getInvoice(invoiceId)).status, "open");
  assert.equal(h.logs.some((entry) => entry.event === "payment.verification.record_raced" && entry.attemptId === attemptId), true);
});

test("IRT invoice, IRR verifiedAmount equal after conversion → paid; one Rial off → AMOUNT_MISMATCH", async () => {
  const exact = await h.verifying({ amount: money(100_000, "IRT") });

  assert.deepEqual(await h.record(exact.attemptId, paid(money(1_000_000, "IRR"))), {
    attemptStatus: "paid",
    invoiceStatus: "paid",
    invoiceId: exact.invoiceId,
  });

  for (const off of [999_999, 1_000_001]) {
    const { attemptId, invoiceId } = await h.verifying({ amount: money(100_000, "IRT") });
    const r = await h.record(attemptId, paid(money(off, "IRR")));

    assert.deepEqual(r, { attemptStatus: "failed", invoiceStatus: "open", invoiceId });

    const attempt = await h.getAttempt(attemptId);

    assert.equal(attempt.status, "failed");
    assert.equal(attempt.failureCode, "AMOUNT_MISMATCH");

    const verifications = await h.find("payment-verifications", { attempt: { equals: attemptId } });

    assert.equal(verifications.length, 1);
    assert.equal(verifications[0].outcome, "failed");
    assert.equal(verifications[0].successKey ?? null, null);
    assert.equal(verifications[0].verifiedAmount.amount, off);
    assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 0);
    assert.equal((await eventsFor(invoiceId, "onAttemptFailed")).length, 1);
    // Not BNPL: nothing to cancel at the provider.
    assert.equal(await h.count("payment-tasks", { attempt: { equals: attemptId } }), 0);
  }

  const mismatch = h.logs.filter((entry) => entry.event === "payment.verification.amount_mismatched");

  assert.equal(mismatch.length, 2);
  assert.equal(mismatch.every((entry) => entry.level === "error"), true);
});

test("a success without verifiedAmount is AMOUNT_MISMATCH", async () => {
  const { attemptId, invoiceId } = await h.verifying();

  assert.deepEqual(await h.record(attemptId, { status: "paid" }), { attemptStatus: "failed", invoiceStatus: "open", invoiceId });
  assert.equal((await h.getAttempt(attemptId)).failureCode, "AMOUNT_MISMATCH");
});

test("late success on cancelled invoice → invoice stays cancelled, onInvoicePaidLate", async () => {
  const { attemptId, invoiceId } = await h.verifying();

  await cancelInvoice(await h.req(), invoiceId);

  assert.deepEqual(await h.record(attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "cancelled", invoiceId, late: true });

  const invoice = await h.getInvoice(invoiceId);

  assert.equal(invoice.status, "cancelled");
  assert.equal(invoice.paidAttempt ?? null, null);
  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal(await h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { successKey: { exists: true } }] }), 1);
  assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 0);
  assert.equal((await eventsFor(invoiceId, "onInvoicePaidLate")).length, 1);
  assert.equal(h.logs.some((entry) => entry.event === "payment.invoice.paid_late" && entry.invoiceId === invoiceId), true);
});

test("late success on an invoice another attempt paid → onInvoicePaidLate, paidAttempt unchanged", async () => {
  const first = await h.verifying();
  const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
  const method = await h.payload.create({ collection: "payment-methods", data: { type: "mock", title: "second", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const second = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: first.invoiceId, methodId: String(method.id), idempotencyKey: "k-second", expectedPayable: money(1_000_000) },
    auth,
  );

  await h.client.payment.attachAuthority({ attemptId: second.attemptId, authority: "AUTH-second", redirect: { method: "GET", url: "https://mock.test/x" } }, auth);
  await h.begin(second.attemptId);
  await h.record(first.attemptId, paid());

  assert.deepEqual(await h.record(second.attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId: first.invoiceId, late: true });
  assert.equal(String((await h.getInvoice(first.invoiceId)).paidAttempt), first.attemptId);
  assert.equal((await eventsFor(first.invoiceId, "onInvoicePaid")).length, 1);
  assert.equal((await eventsFor(first.invoiceId, "onInvoicePaidLate")).length, 1);
});

test("late success on an expired open invoice → invoice stays open, onInvoicePaidLate", async () => {
  const { attemptId, invoiceId } = await h.verifying();

  await h.payload.update({ collection: "payment-invoices", id: invoiceId, data: { expiresAt: new Date(Date.now() - 1_000).toISOString() } });

  assert.deepEqual(await h.record(attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "open", invoiceId, late: true });
  assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 0);
  assert.equal((await eventsFor(invoiceId, "onInvoicePaidLate")).length, 1);
});

test("pending keeps verifying", async () => {
  for (const status of ["pending", "retryable"]) {
    const { attemptId, invoiceId } = await h.verifying();

    assert.deepEqual(await h.record(attemptId, { status }), { attemptStatus: "verifying", invoiceStatus: "open", invoiceId });
    assert.equal((await h.getAttempt(attemptId)).status, "verifying");
    assert.equal(await h.count("payment-verifications", { attempt: { equals: attemptId } }), 0);

    // The reconciler later records the success.
    assert.equal((await h.record(attemptId, paid())).attemptStatus, "paid");
  }
});

test("failed and cancelled results end the attempt and keep the invoice open", async () => {
  const failed = await h.verifying();

  assert.deepEqual(await h.record(failed.attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" }), {
    attemptStatus: "failed",
    invoiceStatus: "open",
    invoiceId: failed.invoiceId,
  });
  assert.equal((await h.getAttempt(failed.attemptId)).failureCode, "GATEWAY_ERROR");
  assert.equal((await eventsFor(failed.invoiceId, "onAttemptFailed")).length, 1);
  assert.equal((await h.find("payment-verifications", { attempt: { equals: failed.attemptId } }))[0].outcome, "failed");
  // Repeating a failure changes nothing.
  assert.equal((await h.record(failed.attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" })).attemptStatus, "failed");
  assert.equal(await h.count("payment-verifications", { attempt: { equals: failed.attemptId } }), 1);

  const cancelled = await h.verifying();

  assert.deepEqual(await h.record(cancelled.attemptId, { status: "cancelled" }), {
    attemptStatus: "cancelled",
    invoiceStatus: "open",
    invoiceId: cancelled.invoiceId,
  });
  assert.equal((await eventsFor(cancelled.invoiceId, "onAttemptFailed")).length, 0);
});

const successRows = (attemptId) => h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { successKey: { exists: true } }] });

test("a success after the attempt ended pays an invoice that is still open", async () => {
  const endings = [
    (attemptId) => h.record(attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" }),
    (attemptId) => h.record(attemptId, { status: "cancelled" }),
    (attemptId) => h.payload.update({ collection: "payment-attempts", id: attemptId, data: { status: "expired" } }),
  ];

  for (const end of endings) {
    const { attemptId, invoiceId, authority } = await h.verifying();

    await end(attemptId);

    assert.deepEqual(await h.record(attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId });

    const success = await h.find("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { successKey: { exists: true } }] });

    assert.equal(success.length, 1);
    assert.equal(success[0].successKey, `mock:${authority}`);
    assert.equal(success[0].outcome, "succeeded");
    assert.equal(String((await h.getInvoice(invoiceId)).paidAttempt), attemptId);
    assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 1);
    assert.equal((await eventsFor(invoiceId, "onInvoicePaidLate")).length, 0);
    assert.equal(h.logs.some((entry) => entry.event === "payment.attempt.paid_after_end" && entry.attemptId === attemptId && entry.level === "warn"), true);

    // Repeating the success changes nothing.
    assert.equal((await h.record(attemptId, paid())).attemptStatus, "paid");
    assert.equal(await successRows(attemptId), 1);
  }
});

test("a success after the attempt failed, on an invoice another attempt paid → onInvoicePaidLate", async () => {
  const first = await h.verifying();
  const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
  const method = await h.payload.create({ collection: "payment-methods", data: { type: "mock", title: "late-after-fail", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const second = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: first.invoiceId, methodId: String(method.id), idempotencyKey: "k-late-after-fail", expectedPayable: money(1_000_000) },
    auth,
  );

  await h.client.payment.attachAuthority({ attemptId: second.attemptId, authority: "AUTH-late-after-fail", redirect: { method: "GET", url: "https://mock.test/y" } }, auth);
  await h.begin(second.attemptId);
  await h.record(second.attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" });
  await h.record(first.attemptId, paid());

  assert.deepEqual(await h.record(second.attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId: first.invoiceId, late: true });
  assert.equal(await successRows(second.attemptId), 1);
  assert.equal(String((await h.getInvoice(first.invoiceId)).paidAttempt), first.attemptId);
  assert.equal((await eventsFor(first.invoiceId, "onInvoicePaid")).length, 1);
  assert.equal((await eventsFor(first.invoiceId, "onInvoicePaidLate")).length, 1);
});

test("a success is refused only for an attempt that never reached the provider", async () => {
  const method = await h.payload.create({ collection: "payment-methods", data: { type: "mock", title: "no-auth", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "o-no-auth" }, owner: h.owner.id, amount: money(1_000) });
  const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
  const started = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: "k-no-auth", expectedPayable: money(1_000) },
    auth,
  );

  await h.fail(started.attemptId, "GATEWAY_TIMEOUT");

  // No authority was ever issued, so no provider can have confirmed this attempt.
  await assert.rejects(h.record(started.attemptId, paid(money(1_000))), operationCode("INVALID_TRANSITION"));
});

/** Ends a `verifying` attempt with each status that a payment can still come after. */
const endings = {
  failed: (attemptId) => h.record(attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" }),
  cancelled: (attemptId) => h.record(attemptId, { status: "cancelled" }),
  expired: (attemptId) => h.payload.update({ collection: "payment-attempts", id: attemptId, data: { status: "expired" } }),
};

const mismatchPayload = (attemptId, verifiedAmount, cancelQueued = false) => ({
  attemptId,
  failureCode: "AMOUNT_MISMATCH",
  expectedAmount: money(1_000_000),
  verifiedAmount,
  cancelQueued,
});

for (const [status, end] of Object.entries(endings)) {
  test(`a wrong amount on a ${status} attempt reaches the host once`, async () => {
    const { attemptId, invoiceId } = await h.verifying();

    await end(attemptId);

    const eventsBefore = (await eventsFor(invoiceId, "onAttemptFailed")).length;
    const rowsBefore = await h.count("payment-verifications", { attempt: { equals: attemptId } });

    for (let report = 0; report < 2; report += 1) {
      assert.deepEqual(await h.record(attemptId, paid(money(999_999))), { attemptStatus: status, invoiceStatus: "open", invoiceId });
    }

    const events = await eventsFor(invoiceId, "onAttemptFailed");

    assert.equal(events.length, eventsBefore + 1);
    assert.deepEqual(
      events.map((event) => event.payload).find((payload) => payload.failureCode === "AMOUNT_MISMATCH"),
      mismatchPayload(attemptId, money(999_999)),
    );
    assert.equal(await h.count("payment-verifications", { attempt: { equals: attemptId } }), rowsBefore + 1);

    const attempt = await h.getAttempt(attemptId);

    assert.equal(attempt.status, status);
    assert.equal(attempt.failureCode, "AMOUNT_MISMATCH");

    // The provider can still confirm the agreed amount.
    assert.deepEqual(await h.record(attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId });
  });
}

test("a wrong or missing amount on an open attempt tells the host both amounts", async () => {
  for (const [result, verifiedAmount] of [[paid(money(999_999)), money(999_999)], [{ status: "paid" }, null]]) {
    const { attemptId, invoiceId } = await h.verifying();

    await h.record(attemptId, result);
    await h.record(attemptId, result);

    const events = await eventsFor(invoiceId, "onAttemptFailed");

    assert.equal(events.length, 1);
    assert.deepEqual(events[0].payload, mismatchPayload(attemptId, verifiedAmount));
  }
});

test("a late payment tells the host whether its cancel is queued", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];

  for (const [type, cancelQueued] of [["mock-bnpl", true], ["mock", false]]) {
    const { attemptId, invoiceId } = await h.verifying({ type, ...(cancelQueued ? { items } : {}) });

    await cancelInvoice(await h.req(), invoiceId);
    await h.record(attemptId, paid());

    const events = await eventsFor(invoiceId, "onInvoicePaidLate");

    assert.equal(events.length, 1, type);
    assert.equal(events[0].payload.cancelQueued, cancelQueued, type);
    assert.equal(await h.count("payment-tasks", { and: [{ attempt: { equals: attemptId } }, { kind: { equals: "cancel" } }] }), cancelQueued ? 1 : 0, type);
  }
});

test("a wrong amount of a BNPL type tells the host that its cancel is queued", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];
  const cancels = (attemptId) => h.count("payment-tasks", { and: [{ attempt: { equals: attemptId } }, { kind: { equals: "cancel" } }] });
  const cases = [
    ["open", () => undefined],
    ["expired", endings.expired],
    // A cancel that an earlier version queued without telling the host.
    [
      "expired with a cancel task",
      async (attemptId) => {
        await endings.expired(attemptId);
        await h.payload.create({ collection: "payment-tasks", data: { kind: "cancel", attempt: Number(attemptId), status: "queued", payload: { reason: "AMOUNT_MISMATCH" } }, depth: 0 });
      },
    ],
  ];

  for (const [label, prepare] of cases) {
    const { attemptId, invoiceId } = await h.verifying({ type: "mock-bnpl", items });

    await prepare(attemptId);
    await h.record(attemptId, paid(money(999_000)));
    await h.record(attemptId, paid(money(999_000)));

    const events = await eventsFor(invoiceId, "onAttemptFailed");

    assert.deepEqual(events.map((event) => event.payload), [mismatchPayload(attemptId, money(999_000), true)], label);
    assert.equal(await cancels(attemptId), 1, label);
  }
});

test("requiresItems mismatch queues cancel task", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 2, unitPrice: money(500_000) }];
  const { attemptId } = await h.verifying({ type: "mock-bnpl", items });

  assert.equal((await h.record(attemptId, paid(money(999_000)))).attemptStatus, "failed");

  const tasks = await h.find("payment-tasks", { attempt: { equals: attemptId } });

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, "cancel");
  assert.equal(tasks[0].status, "queued");
});

test("wrong-amount success on an ended attempt queues a cancel", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];
  const { attemptId } = await h.verifying({ type: "mock-bnpl", items });

  await h.payload.update({ collection: "payment-attempts", id: attemptId, data: { status: "expired" } });

  assert.equal((await h.record(attemptId, paid(money(999_000)))).attemptStatus, "expired");

  const tasks = await h.find("payment-tasks", { attempt: { equals: attemptId } });

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, "cancel");
  assert.deepEqual(tasks[0].payload.amount, money(999_000));

  const rows = await h.find("payment-verifications", { attempt: { equals: attemptId } });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].outcome, "failed");
  assert.equal(rows[0].verifiedAmount.amount, 999_000);

  // The same report again queues no second cancel.
  await h.record(attemptId, paid(money(999_000)));
  assert.equal((await h.find("payment-tasks", { attempt: { equals: attemptId } })).length, 1);
});

test("requiresItems late success queues cancel task", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];
  const { attemptId, invoiceId } = await h.verifying({ type: "mock-bnpl", items });

  await cancelInvoice(await h.req(), invoiceId);
  await h.record(attemptId, paid());

  const tasks = await h.find("payment-tasks", { attempt: { equals: attemptId } });

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, "cancel");
});

test("delivery pending only when adapter flags requiresDelivery", async () => {
  const cases = [
    { type: "mock-deliver", providerRef: { requiresDelivery: true }, expected: "pending" },
    { type: "mock-deliver", resultRef: { requiresDelivery: true }, expected: "pending" },
    { type: "mock-deliver", providerRef: { requiresDelivery: false }, expected: "not-required" },
    { type: "mock-deliver", expected: "not-required" },
    { type: "mock", providerRef: { requiresDelivery: true }, expected: "not-required" },
  ];

  for (const { type, providerRef, resultRef, expected } of cases) {
    const { attemptId, invoiceId } = await h.verifying({ type, providerRef });

    await h.record(attemptId, { ...paid(), ...(resultRef ? { providerRef: resultRef } : {}) });

    assert.equal((await h.getInvoice(invoiceId)).delivery.status, expected, JSON.stringify({ type, providerRef, resultRef }));
  }
});

test("event row rolls back with a failed transaction", async () => {
  const { attemptId, invoiceId } = await h.verifying();
  const hooks = h.payload.collections["payment-events"].config.hooks;
  const boom = () => {
    throw new Error("boom after the event insert");
  };

  // Fails the transaction after the event row is written.
  hooks.afterChange = [...(hooks.afterChange ?? []), boom];

  try {
    await assert.rejects(h.record(attemptId, paid()));
  } finally {
    hooks.afterChange = hooks.afterChange.filter((hook) => hook !== boom);
  }

  assert.equal(await h.count("payment-events", { invoice: { equals: invoiceId } }), 0);
  assert.equal(await h.count("payment-verifications", { attempt: { equals: attemptId } }), 0);
  assert.equal((await h.getAttempt(attemptId)).status, "verifying");
  assert.equal((await h.getInvoice(invoiceId)).status, "open");

  // Nothing was lost: the retry records the payment.
  assert.equal((await h.record(attemptId, paid())).invoiceStatus, "paid");
  assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 1);
});

test("failAttempt writes one onAttemptFailed event", async () => {
  const method = await h.payload.create({ collection: "payment-methods", data: { type: "mock", title: "f", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "o-fail" }, owner: h.owner.id, amount: money(1_000) });
  const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
  const started = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: "k-fail", expectedPayable: money(1_000) },
    auth,
  );

  await h.fail(started.attemptId, "GATEWAY_TIMEOUT");
  await h.fail(started.attemptId, "GATEWAY_TIMEOUT");

  const events = await eventsFor(invoice.id, "onAttemptFailed");

  assert.equal(events.length, 1);
  assert.deepEqual(events[0].payload, { attemptId: started.attemptId, failureCode: "GATEWAY_TIMEOUT" });
});
