import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq } from "payload";

import { createInvoice } from "../../dist/payload/index.js";

import { createPaymentTestPayload } from "./fixture.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// SQLite runs without transactions here (libsql fails concurrent ones with SQLITE_BUSY); the unique
// `idempotencyScope` index still decides the race.
const dir = await mkdtemp(path.join(tmpdir(), "payment-start-race-"));
const { payload, owner, client, serviceToken } = await createPaymentTestPayload({ dir, transactions: false });

test.after(async () => {
  await payload.destroy();
  await rm(dir, { recursive: true, force: true });
});

const money = (amount, unit = "IRR") => ({ amount, unit });
const auth = { headers: { Authorization: `Bearer ${serviceToken}` } };

test("concurrent starts with one key create one attempt", async () => {
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox" } });
  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "race" }, owner: owner.id, amount: money(1_000_000) });
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId: String(owner.id), idempotencyKey: "race-key", expectedPayable: money(1_000_000) };
  const results = await Promise.all(Array.from({ length: 5 }, () => client.payment.startAttempt(input, auth)));

  assert.equal(new Set(results.map((r) => r.attemptId)).size, 1);

  const rows = await payload.find({ collection: "payment-attempts", where: { invoice: { equals: invoice.id } }, limit: 0, pagination: false });

  assert.equal(rows.docs.length, 1);
});

test("concurrent attaches of different authorities: exactly one wins", async () => {
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox" } });
  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "race-2" }, owner: owner.id, amount: money(1_000_000) });
  const { attemptId } = await client.payment.startAttempt(
    { invoiceId: invoice.id, methodId: String(method.id), ownerId: String(owner.id), idempotencyKey: "k", expectedPayable: money(1_000_000) },
    auth,
  );
  const redirect = { method: "GET", url: "https://mock.test/pay" };
  const authorities = ["A-1", "A-2", "A-3"];
  const results = await Promise.allSettled(authorities.map((authority) => client.payment.attachAuthority({ attemptId, authority, redirect }, auth)));
  const stored = await payload.findByID({ collection: "payment-attempts", id: attemptId });

  assert.equal(stored.status, "redirected");
  assert.deepEqual(
    results.map((r) => r.status),
    authorities.map((authority) => (authority === stored.authority ? "fulfilled" : "rejected")),
  );
  for (const r of results.filter((r) => r.status === "rejected")) assert.equal(r.reason?.code ?? r.reason?.cause?.code, "INVALID_TRANSITION");
});
