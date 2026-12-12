import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createLocalReq } from "payload";

import { isPaymentError, mockDescriptor } from "../../dist/index.js";
import { createInvoice } from "../../dist/payload/index.js";

import { createPaymentTestPayload } from "./fixture.mjs";

/** Gateway types beside `mock`: one that needs Delivery after payment, one that is BNPL (needs items). */
const deliverDescriptor = { ...mockDescriptor, type: "mock-deliver", capabilities: { ...mockDescriptor.capabilities, deliver: true } };
const bnplDescriptor = { ...mockDescriptor, type: "mock-bnpl", capabilities: { ...mockDescriptor.capabilities, cancel: true }, requiresItems: true };
const methodTypes = [mockDescriptor, deliverDescriptor, bnplDescriptor];

export const money = (amount, unit = "IRR") => ({ amount, unit });

/** Boots a Payload instance with helpers to drive an attempt to `redirected` and record results. */
export async function setup(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "payment-verify-"));
  const env = await createPaymentTestPayload({ dir, methodTypes, ...options });
  const { payload, owner, client, serviceToken } = env;
  const auth = { headers: { Authorization: `Bearer ${serviceToken}` } };
  const ownerId = String(owner.id);
  let seq = 0;

  const h = {
    ...env,
    req: () => createLocalReq({}, payload),
    begin: (attemptId) => client.payment.beginVerify({ attemptId }, auth),
    record: (attemptId, result) => client.payment.recordVerification({ attemptId, result }, auth),
    fail: (attemptId, code) => client.payment.failAttempt({ attemptId, code }, auth),
    getAttempt: (id) => payload.findByID({ collection: "payment-attempts", id, depth: 0 }),
    getInvoice: (id) => payload.findByID({ collection: "payment-invoices", id, depth: 0 }),
    find: (collection, where) => payload.find({ collection, where, depth: 0, limit: 0, pagination: false }).then((r) => r.docs),
    count: (collection, where) => payload.count({ collection, where }).then((r) => r.totalDocs),

    /** Creates an invoice and a method, starts an attempt and attaches an authority: the attempt is `redirected`. */
    async redirected({ type = "mock", amount = money(1_000_000), items, providerRef } = {}) {
      seq += 1;
      const method = await payload.create({ collection: "payment-methods", data: { type, title: type, isEnabled: true, mode: "sandbox" } });
      const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: `o-${seq}` }, owner: owner.id, amount, ...(items ? { items } : {}) });
      const started = await client.payment.startAttempt(
        { ownerId, invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: `k-${seq}`, expectedPayable: amount },
        auth,
      );
      const authority = `AUTH-${seq}`;

      await client.payment.attachAuthority(
        { attemptId: started.attemptId, authority, redirect: { method: "GET", url: `https://mock.test/pay/${authority}` }, ...(providerRef ? { providerRef } : {}) },
        auth,
      );

      return { attemptId: started.attemptId, invoiceId: invoice.id, authority, type };
    },

    /** As `redirected`, then `beginVerify`: the attempt is `verifying`. */
    async verifying(input) {
      const attempt = await h.redirected(input);

      await h.begin(attempt.attemptId);

      return attempt;
    },

    async destroy() {
      await payload.destroy();
      await rm(dir, { recursive: true, force: true });
    },
  };

  return h;
}

/** Operation errors cross the in-process client as typed errors; match by code wherever it surfaces. */
export const operationCode = (code) => (error) => {
  const actual = error?.code ?? error?.cause?.code;

  assert.equal(actual === code || (isPaymentError(error) && error.code === code), true, `expected ${code}, got ${error?.name} ${actual} ${error?.message}`);

  return true;
};

/** A provider success for the default 1,000,000 IRR attempt. */
export const paid = (amount = money(1_000_000)) => ({ status: "paid", verifiedAmount: amount, refNumber: "ref-1", cardMasked: "6037-99**-****-1111" });
