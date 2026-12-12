import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq, createPayloadRequest } from "payload";

import { createInvoice } from "../../dist/payload/index.js";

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
const { payload, owner, admin, client, serviceToken } = env;
const stranger = await createUser(payload, "stranger@example.com", ["customer"]);

test.after(async () => {
  await payload.destroy();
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

test("submit on a gateway attempt is INVALID_TRANSITION", async () => {
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox" } });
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

const uploadReceipt = (name) =>
  payload.create({ collection: "receipts", data: {}, file: { data: Buffer.from(`receipt ${name}`), mimetype: "text/plain", name: `${name}.txt`, size: 9 + name.length } });

const readReceipt = (id, user) => payload.findByID({ collection: "receipts", id, depth: 0, overrideAccess: false, user });

test("a receipt linked to an attempt is readable only by the attempt's owner and admins", async () => {
  const receipt = await uploadReceipt(`linked-${seq}`);
  const unlinked = await uploadReceipt(`unlinked-${seq}`);
  const { attemptId } = await started();

  await submit(claim(attemptId, { receiptId: String(receipt.id) }));
  assert.equal(String((await getAttempt(attemptId)).receipt), String(receipt.id));

  assert.equal((await readReceipt(receipt.id, owner)).id, receipt.id);
  assert.equal((await readReceipt(receipt.id, admin)).id, receipt.id);
  await assert.rejects(readReceipt(receipt.id, stranger), (error) => error.status === 403);

  // Unlinked uploads keep the host's own rule.
  assert.equal((await readReceipt(unlinked.id, stranger)).id, unlinked.id);

  const listed = await payload.find({ collection: "receipts", depth: 0, overrideAccess: false, user: stranger, limit: 0, pagination: false });
  const ids = listed.docs.map((doc) => String(doc.id));

  assert.equal(ids.includes(String(receipt.id)), false);
  assert.equal(ids.includes(String(unlinked.id)), true);

  // Static file requests run the same rule, by filename.
  const readFile = async (doc, user) =>
    payload.collections.receipts.config.access.read({ req: await createLocalReq({ user }, payload), data: { filename: doc.filename }, isReadingStaticFile: true });

  assert.equal(await readFile(receipt, stranger), false);
  assert.equal(await readFile(receipt, owner), true);
  assert.equal(await readFile(unlinked, stranger), true);
});
