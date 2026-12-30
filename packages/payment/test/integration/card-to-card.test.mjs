import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq, createPayloadRequest } from "payload";

import { cancelInvoice, createInvoice } from "../../dist/payload/index.js";

import { createPaymentTestPayload, createUser } from "./fixture.mjs";
import { money, operationCode } from "./verify-helpers.mjs";

const PASSWORD = "secret-password-123";
const uploadDir = await mkdtemp(path.join(tmpdir(), "payment-c2c-receipts-"));
const dir = await mkdtemp(path.join(tmpdir(), "payment-c2c-"));
const env = await createPaymentTestPayload({
  dir,
  // A host upload collection with the host's own read rule: any logged-in user.
  collections: [{ slug: "receipts", upload: { staticDir: uploadDir }, access: { read: ({ req }) => Boolean(req.user) }, fields: [] }],
  pluginOptions: { receiptUploadCollection: "receipts" },
});
const { payload, owner, admin, client, serviceToken, destroy } = env;
const stranger = await createUser(payload, "stranger@example.com", ["customer"]);

test.after(async () => {
  await destroy();
  await rm(dir, { recursive: true, force: true });
  await rm(uploadDir, { recursive: true, force: true });
});

const auth = { headers: { Authorization: `Bearer ${serviceToken}` } };
const ownerId = String(owner.id);
const amount = money(1_000_000);
const getAttempt = (id) => payload.findByID({ collection: "payment-attempts", id, depth: 0 });
const getInvoice = (id) => payload.findByID({ collection: "payment-invoices", id, depth: 0 });
const find = (collection, where) => payload.find({ collection, where, depth: 0, limit: 0, pagination: false }).then((r) => r.docs);
const eventsFor = (invoiceId, name) => find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });

const submit = (input) => client.payment.submitCardToCard(input, auth);
const withdraw = (input) => client.payment.withdrawCardToCard(input, auth);

let seq = 0;

const cardMethod = (data = {}) =>
  payload.create({
    collection: "payment-methods",
    data: {
      type: "card-to-card",
      title: "Card",
      isEnabled: true,
      mode: "live",
      reviewDeadlineHours: 24,
      cards: [{ number: "6037992222222222", holderName: "Ali", bankName: "Mellat", isEnabled: true }],
      ...data,
    },
  });

/** Creates an invoice and starts a card-to-card attempt on it (`created`). */
async function started({ method, invoiceId } = {}) {
  seq += 1;
  const m = method ?? (await cardMethod());
  const id = invoiceId ?? (await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: `c2c-${seq}` }, owner: owner.id, amount })).id;
  const r = await client.payment.startAttempt({ ownerId, invoiceId: id, methodId: String(m.id), idempotencyKey: `c2c-${seq}`, expectedPayable: amount }, auth);

  return { attemptId: r.attemptId, invoiceId: id, method: m };
}

const claim = (attemptId, extra = {}) => ({
  attemptId,
  ownerId,
  trackingCode: `TRK-${attemptId}`,
  payerCardLast4: "1234",
  paidAt: new Date().toISOString(),
  ...extra,
});

/** A card-to-card attempt submitted by the owner (`awaiting-review`). */
async function submitted(options) {
  const s = await started(options);

  await submit(claim(s.attemptId));

  return s;
}

const tokens = new Map();

async function tokenFor(user) {
  if (!tokens.has(user.email)) {
    const { token } = await payload.login({ collection: "users", data: { email: user.email, password: PASSWORD } });

    tokens.set(user.email, token);
  }

  return tokens.get(user.email);
}

/** Calls a `payment-attempts` collection endpoint as Payload's REST router would, authenticated as `user` (or anonymous). */
async function review(action, attemptId, user, body = {}) {
  const endpoint = payload.collections["payment-attempts"].config.endpoints.find((e) => e.method === "post" && e.path === `/:id/${action}`);

  assert.ok(endpoint, `no ${action} endpoint`);

  const headers = { "Content-Type": "application/json" };

  if (user) headers.Authorization = `JWT ${await tokenFor(user)}`;

  const request = new Request(`http://localhost:3000/api/payment-attempts/${attemptId}/${action}`, { method: "POST", headers, body: JSON.stringify(body) });
  const req = await createPayloadRequest({ config: payload.config, request });

  req.routeParams = { id: String(attemptId) };

  const response = await endpoint.handler(req);

  return { status: response.status, body: await response.json() };
}

test("submit moves attempt and invoice to awaiting-review and emits onCardToCardSubmitted", async () => {
  const { attemptId, invoiceId } = await started();
  const paidAt = new Date(Date.now() - 60_000).toISOString();
  const r = await submit(claim(attemptId, { paidAt }));

  assert.equal(r.status, "awaiting-review");

  const attempt = await getAttempt(attemptId);

  assert.equal(attempt.status, "awaiting-review");
  assert.equal(attempt.trackingCode, `TRK-${attemptId}`);
  assert.equal(attempt.payerCardLast4, "1234");
  assert.equal(new Date(attempt.paidAtClaimed).toISOString(), paidAt);
  assert.ok(attempt.submittedAt);
  assert.equal((await getInvoice(invoiceId)).status, "awaiting-review");
  assert.equal((await eventsFor(invoiceId, "onCardToCardSubmitted")).length, 1);
});

test("submit by another owner is NOT_OWNER and changes nothing", async () => {
  const { attemptId, invoiceId } = await started();

  await assert.rejects(submit(claim(attemptId, { ownerId: String(stranger.id) })), operationCode("NOT_OWNER"));
  assert.equal((await getAttempt(attemptId)).status, "created");
  assert.equal((await getInvoice(invoiceId)).status, "open");
});

test("a second submission on the same invoice is REVIEW_PENDING", async () => {
  const method = await cardMethod();
  const first = await started({ method });
  const second = await started({ method, invoiceId: first.invoiceId });

  await submit(claim(first.attemptId));
  await assert.rejects(submit(claim(second.attemptId)), operationCode("REVIEW_PENDING"));
  assert.equal((await getAttempt(second.attemptId)).status, "created");
});

/** The lines about a transfer that came too late for its invoice. */
const lateLines = (attemptId) => env.logs.filter((entry) => entry.event === "payment.card_to_card.submitted_late" && entry.attemptId === attemptId);

test("a transfer reported after the invoice was paid another way is refused and leaves one warning", async () => {
  const { attemptId, invoiceId } = await started();

  await payload.update({ collection: "payment-invoices", id: invoiceId, data: { status: "paid" } });
  await assert.rejects(submit(claim(attemptId, { trackingCode: "TRK-LATE-771" })), operationCode("INVALID_TRANSITION"));

  const [line, ...others] = lateLines(attemptId);

  assert.equal(others.length, 0);
  assert.deepEqual([line.level, line.invoiceId, line.invoiceStatus], ["warn", invoiceId, "paid"]);
  // The claim names the customer's transfer, so it stays out of the log.
  assert.equal(env.logs.some((entry) => JSON.stringify(entry).includes("TRK-LATE-771")), false);
  assert.equal("payerCardLast4" in line, false);
  assert.equal((await getAttempt(attemptId)).status, "created");
});

test("a transfer reported after the host cancelled the invoice leaves the same warning", async () => {
  const { attemptId, invoiceId } = await started();

  await cancelInvoice(await createLocalReq({}, payload), invoiceId);
  assert.equal((await getAttempt(attemptId)).status, "cancelled");
  await assert.rejects(submit(claim(attemptId, { trackingCode: "TRK-LATE-772" })), operationCode("INVALID_TRANSITION"));

  assert.deepEqual(lateLines(attemptId).map(({ level, invoiceId: id, invoiceStatus }) => [level, id, invoiceStatus]), [["warn", invoiceId, "cancelled"]]);
  assert.equal(env.logs.some((entry) => JSON.stringify(entry).includes("TRK-LATE-772")), false);
});

test("a transfer reported for an expired attempt or a withdrawn one on an expired invoice leaves the warning", async () => {
  const expired = await started();

  await payload.update({ collection: "payment-attempts", id: expired.attemptId, data: { status: "expired" } });
  await assert.rejects(submit(claim(expired.attemptId)), operationCode("INVALID_TRANSITION"));
  assert.equal(lateLines(expired.attemptId).length, 1);

  const withdrawn = await submitted();

  await withdraw({ attemptId: withdrawn.attemptId, ownerId });
  await payload.update({ collection: "payment-invoices", id: withdrawn.invoiceId, data: { expiresAt: new Date(Date.now() - 1000).toISOString() } });
  await assert.rejects(submit(claim(withdrawn.attemptId)), operationCode("INVALID_TRANSITION"));
  assert.equal(lateLines(withdrawn.attemptId).length, 1);

  // An expired invoice still takes the claim of an open attempt.
  const open = await started();

  await payload.update({ collection: "payment-invoices", id: open.invoiceId, data: { expiresAt: new Date(Date.now() - 1000).toISOString() } });
  assert.deepEqual(await submit(claim(open.attemptId)), { status: "awaiting-review" });
  assert.equal(lateLines(open.attemptId).length, 0);
});

test("other refusals of a submit write no warning about a late transfer", async () => {
  const held = await submitted();
  const second = await started();

  // Another submission holds the invoice.
  await payload.update({ collection: "payment-invoices", id: second.invoiceId, data: { status: "awaiting-review" } });
  await assert.rejects(submit(claim(second.attemptId)), operationCode("REVIEW_PENDING"));
  // The attempt was withdrawn, and the open invoice takes a new one.
  await withdraw({ attemptId: held.attemptId, ownerId });
  await assert.rejects(submit(claim(held.attemptId)), operationCode("INVALID_TRANSITION"));

  // A reviewer has seen these claims, or will.
  const reviewed = {};

  for (const action of ["approve", "reject", "none"]) {
    const { attemptId } = await submitted();

    reviewed[action] = attemptId;
    if (action !== "none") assert.equal((await review(action, attemptId, admin, { reason: "No transfer" })).status, 200);
    await assert.rejects(submit(claim(attemptId, { trackingCode: "TRK-OTHER" })), operationCode("INVALID_TRANSITION"));
  }

  for (const attemptId of [held.attemptId, second.attemptId, ...Object.values(reviewed)]) assert.deepEqual(lateLines(attemptId), []);
});

test("submit on a gateway attempt is INVALID_TRANSITION", async () => {
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const s = await started({ method });

  await assert.rejects(submit(claim(s.attemptId)), operationCode("INVALID_TRANSITION"));
  assert.equal((await getInvoice(s.invoiceId)).status, "open");
});

test("withdraw cancels the attempt and returns the invoice to open; other owners are refused", async () => {
  const { attemptId, invoiceId } = await submitted();

  await assert.rejects(withdraw({ attemptId, ownerId: String(stranger.id) }), operationCode("NOT_OWNER"));
  assert.equal((await getAttempt(attemptId)).status, "awaiting-review");

  const r = await withdraw({ attemptId, ownerId });

  assert.equal(r.status, "cancelled");
  assert.equal((await getAttempt(attemptId)).status, "cancelled");
  assert.equal((await getInvoice(invoiceId)).status, "open");
  await assert.rejects(withdraw({ attemptId, ownerId }), operationCode("INVALID_TRANSITION"));
});

test("reject stores the reason, reopens the invoice and emits onCardToCardRejected", async () => {
  const { attemptId, invoiceId } = await submitted();

  const missing = await review("reject", attemptId, admin, {});

  assert.equal(missing.status, 400);

  const r = await review("reject", attemptId, admin, { reason: "No deposit found" });

  assert.equal(r.status, 200);
  assert.equal(r.body.status, "rejected");

  const attempt = await getAttempt(attemptId);

  assert.equal(attempt.status, "rejected");
  assert.equal(attempt.rejectReason, "No deposit found");
  assert.equal(String(attempt.reviewedBy), String(admin.id));
  assert.ok(attempt.reviewedAt);
  assert.equal((await getInvoice(invoiceId)).status, "open");
  assert.equal((await eventsFor(invoiceId, "onCardToCardRejected")).length, 1);
});

test("approve pays the attempt and the invoice through one card-to-card verification", async () => {
  const { attemptId, invoiceId } = await submitted();
  const r = await review("approve", attemptId, admin);

  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { attemptStatus: "paid", invoiceStatus: "paid" });

  const attempt = await getAttempt(attemptId);
  const invoice = await getInvoice(invoiceId);
  const [verification] = await find("payment-verifications", { attempt: { equals: attemptId } });

  assert.equal(attempt.status, "paid");
  assert.equal(String(attempt.reviewedBy), String(admin.id));
  assert.equal(invoice.status, "paid");
  assert.equal(String(invoice.paidAttempt), String(attemptId));
  assert.equal(verification.provider, "card-to-card");
  assert.equal(verification.authority, `TRK-${attemptId}`);
  assert.equal(verification.successKey, `card-to-card:${attemptId}`);
  assert.deepEqual({ amount: verification.verifiedAmount.amount, unit: verification.verifiedAmount.unit }, amount);
  assert.equal((await eventsFor(invoiceId, "onInvoicePaid")).length, 1);

  const again = await review("approve", attemptId, admin);

  assert.equal(again.status, 409);
  assert.equal(again.body.code, "INVALID_TRANSITION");
});

test("approve after the invoice left awaiting-review is INVALID_TRANSITION", async () => {
  const { attemptId, invoiceId } = await submitted();

  // Another path paid the invoice while the submission waited for review.
  await payload.update({ collection: "payment-invoices", id: invoiceId, data: { status: "paid" } });

  const r = await review("approve", attemptId, admin);

  assert.equal(r.status, 409);
  assert.equal(r.body.code, "INVALID_TRANSITION");
  assert.equal((await getAttempt(attemptId)).status, "awaiting-review");
  assert.equal((await find("payment-verifications", { attempt: { equals: attemptId } })).length, 0);
});

test("approve and reject are admin only", async () => {
  const { attemptId } = await submitted();

  assert.equal((await review("approve", attemptId, owner)).status, 403);
  assert.equal((await review("approve", attemptId, undefined)).status, 403);
  assert.equal((await review("reject", attemptId, owner, { reason: "x" })).status, 403);
  assert.equal((await getAttempt(attemptId)).status, "awaiting-review");
});

/** Runs the overdue task through the Payload job queue, as a host scheduler would. */
async function runOverdueJob() {
  await payload.jobs.queue({ task: "payment-card-review-overdue", input: {} });
  await payload.jobs.run({ silent: true });
}

const backdateSubmission = (id, hoursAgo) =>
  payload.db.updateOne({ collection: "payment-attempts", id, data: { submittedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString() }, returning: false });

test("overdue job emits onCardToCardReviewOverdue once per attempt past reviewDeadlineHours", async () => {
  const method = await cardMethod({ reviewDeadlineHours: 2 });
  const overdue = await submitted({ method });
  const fresh = await submitted({ method });
  const reviewed = await submitted({ method });

  await backdateSubmission(overdue.attemptId, 3);
  await backdateSubmission(reviewed.attemptId, 3);
  await review("reject", reviewed.attemptId, admin, { reason: "no deposit" });

  await runOverdueJob();
  await runOverdueJob();

  const events = await eventsFor(overdue.invoiceId, "onCardToCardReviewOverdue");

  assert.equal(events.length, 1);
  assert.equal(events[0].payload.attemptId, String(overdue.attemptId));
  assert.ok((await getAttempt(overdue.attemptId)).overdueNotifiedAt);
  assert.equal((await eventsFor(fresh.invoiceId, "onCardToCardReviewOverdue")).length, 0);
  assert.equal((await eventsFor(reviewed.invoiceId, "onCardToCardReviewOverdue")).length, 0);
});

let receiptSeq = 0;

const uploadReceipt = () => {
  const name = `receipt-${(receiptSeq += 1)}`;

  return payload.create({ collection: "receipts", data: {}, file: { data: Buffer.from(name), mimetype: "text/plain", name: `${name}.txt`, size: name.length } });
};

const readReceipt = (id, user) => payload.findByID({ collection: "receipts", id, depth: 0, overrideAccess: false, user });
const listReceipts = async (user) =>
  (await payload.find({ collection: "receipts", depth: 0, overrideAccess: false, user, limit: 0, pagination: false })).docs.map((doc) => String(doc.id));
/** Static file requests run the collection's read rule with the filename, then look the file up under it (Payload's checkFileAccess). */
const readFile = async (doc, user) => {
  const access = await payload.collections.receipts.config.access.read({ req: await createLocalReq({ user }, payload), data: { filename: doc.filename }, isReadingStaticFile: true });

  if (typeof access !== "object") return access;

  return (await payload.db.findOne({ collection: "receipts", where: { and: [{ filename: { equals: doc.filename } }, access] } })) !== null;
};

test("a linked receipt is readable only by its owner and admins; unlinked ones keep the host rule", async () => {
  const receipt = await uploadReceipt();
  const unlinked = await uploadReceipt();
  const { attemptId } = await started();

  await submit(claim(attemptId, { receiptId: String(receipt.id) }));
  assert.equal(String((await getAttempt(attemptId)).receipt), String(receipt.id));
  assert.equal((await payload.findByID({ collection: "receipts", id: receipt.id, depth: 0 })).paymentOwner, ownerId);

  assert.equal((await readReceipt(receipt.id, owner)).id, receipt.id);
  assert.equal((await readReceipt(receipt.id, admin)).id, receipt.id);
  // Access is a pure constraint, so Payload answers a single document it filters out with 404 (existence
  // is not revealed); a static file it filters out is 403 (checkFileAccess throws Forbidden).
  await assert.rejects(readReceipt(receipt.id, stranger), (error) => error.status === 404);
  assert.equal((await readReceipt(unlinked.id, stranger)).id, unlinked.id);

  assert.equal(await readFile(receipt, stranger), false);
  assert.equal(await readFile(receipt, owner), true);
  assert.equal(await readFile(unlinked, stranger), true);

  const strangerList = await listReceipts(stranger);

  assert.equal(strangerList.includes(String(receipt.id)), false);
  assert.equal(strangerList.includes(String(unlinked.id)), true);

  const adminList = await listReceipts(admin);

  assert.equal(adminList.includes(String(receipt.id)), true);
  assert.equal(adminList.includes(String(unlinked.id)), true);
  // The owner marker itself is admin-only.
  assert.equal((await readReceipt(receipt.id, owner)).paymentOwner, undefined);
});

test("submit refuses a receipt that is missing, another owner's, or already linked", async () => {
  const receipt = await uploadReceipt();
  const first = await started();

  await submit(claim(first.attemptId, { receiptId: String(receipt.id) }));

  // Same receipt on another attempt of the same owner: already linked.
  const again = await started();

  await assert.rejects(submit(claim(again.attemptId, { receiptId: String(receipt.id) })), operationCode("INVALID_TRANSITION"));
  assert.equal((await getAttempt(again.attemptId)).status, "created");
  assert.equal((await getInvoice(again.invoiceId)).status, "open");

  // Another owner tries to link it to read it.
  const strangerInvoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "stranger-1" }, owner: stranger.id, amount });
  const method = await cardMethod();
  const strangerAttempt = await client.payment.startAttempt(
    { ownerId: String(stranger.id), invoiceId: strangerInvoice.id, methodId: String(method.id), idempotencyKey: "stranger-1", expectedPayable: amount },
    auth,
  );

  await assert.rejects(
    submit(claim(strangerAttempt.attemptId, { ownerId: String(stranger.id), receiptId: String(receipt.id) })),
    operationCode("INVALID_TRANSITION"),
  );
  await assert.rejects(readReceipt(receipt.id, stranger), (error) => error.status === 404);

  // A receipt claimed by another owner but not yet linked (claim rolled back elsewhere) is refused too.
  const claimed = await uploadReceipt();

  await payload.db.updateOne({ collection: "receipts", id: claimed.id, data: { paymentOwner: ownerId }, returning: false });
  await assert.rejects(
    submit(claim(strangerAttempt.attemptId, { ownerId: String(stranger.id), receiptId: String(claimed.id) })),
    operationCode("INVALID_TRANSITION"),
  );

  // A receipt that does not exist.
  await assert.rejects(submit(claim(strangerAttempt.attemptId, { ownerId: String(stranger.id), receiptId: "999999" })), operationCode("INVALID_TRANSITION"));
  assert.equal((await getAttempt(strangerAttempt.attemptId)).status, "created");
  assert.equal((await getInvoice(strangerInvoice.id)).status, "open");

  // The money is on its way, so a wrong receipt must not keep the customer from reporting it.
  assert.deepEqual(await submit(claim(strangerAttempt.attemptId, { ownerId: String(stranger.id) })), { status: "awaiting-review" });
});

test("the database refuses one receipt on two attempts, and attempts without a receipt stay allowed", async () => {
  const receipt = await uploadReceipt();
  const first = await submitted();
  const second = await submitted();
  const db = payload.db;
  const table = db.tables[db.tableNameMap.get("payment_attempts")];
  const link = (attemptId) => db.drizzle.update(table).set({ receipt: receipt.id }).where(db.operators.equals(table.id, attemptId));

  // Bypasses claimReceipt, as two concurrent submits that both passed its check would.
  await link(first.attemptId);
  await assert.rejects(link(second.attemptId), (error) => /UNIQUE/i.test(String(error.cause?.message ?? error.message)));
  assert.equal((await getAttempt(second.attemptId)).receipt ?? null, null);
  assert.ok((await find("payment-attempts", { receipt: { exists: false } })).length >= 2, "many attempts keep no receipt");
});

test("card-to-card submit and withdraw answer NOT_OWNER for a missing attempt", async () => {
  const missing = "999999";

  await assert.rejects(submit({ attemptId: missing, ownerId, trackingCode: "T", payerCardLast4: "1234", paidAt: new Date().toISOString() }), operationCode("NOT_OWNER"));
  await assert.rejects(withdraw({ attemptId: missing, ownerId }), operationCode("NOT_OWNER"));
});
