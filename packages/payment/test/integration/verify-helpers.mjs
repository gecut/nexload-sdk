import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createLocalReq, createPayloadRequest } from "payload";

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
  const tokens = new Map();
  let seq = 0;

  /** The session token of `user`, from one login. Parallel calls then only read, so they race on what they test. */
  const login = (user) => {
    if (!tokens.has(user.email)) {
      tokens.set(user.email, payload.login({ collection: "users", data: { email: user.email, password: "secret-password-123" } }).then((r) => r.token));
    }

    return tokens.get(user.email);
  };

  const h = {
    ...env,
    login,
    req: () => createLocalReq({}, payload),
    begin: (attemptId) => client.payment.beginVerify({ attemptId }, auth),
    record: (attemptId, result, extra = {}) => client.payment.recordVerification({ attemptId, result, ...extra }, auth),
    fail: (attemptId, code) => client.payment.failAttempt({ attemptId, code }, auth),
    getAttempt: (id) => payload.findByID({ collection: "payment-attempts", id, depth: 0 }),
    getInvoice: (id) => payload.findByID({ collection: "payment-invoices", id, depth: 0 }),
    find: (collection, where) => payload.find({ collection, where, depth: 0, limit: 0, pagination: false }).then((r) => r.docs),
    count: (collection, where) => payload.count({ collection, where }).then((r) => r.totalDocs),

    /** Creates an invoice and a method and starts an attempt on them: the attempt is `created`. */
    async created({ type = "mock", amount = money(1_000_000), payable = amount, items, methodData = {} } = {}) {
      seq += 1;
      const idempotencyKey = `k-${seq}`;
      const method = await payload.create({ collection: "payment-methods", data: { type, title: type, isEnabled: true, mode: "sandbox", ...(type === "card-to-card" ? {} : { credentialsInput: { merchant: "m" } }), ...methodData } });
      const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: `o-${seq}` }, owner: owner.id, amount, ...(items ? { items } : {}) });
      const started = await client.payment.startAttempt(
        { ownerId, invoiceId: invoice.id, methodId: String(method.id), idempotencyKey, expectedPayable: payable },
        auth,
      );

      return { attemptId: started.attemptId, invoiceId: invoice.id, methodId: String(method.id), type, idempotencyKey, payable };
    },

    /** Gives a `created` attempt an authority and a redirect, as API does once the provider answered. */
    attach: (attemptId, { authority = `AUTH-${attemptId}`, providerRef } = {}) =>
      client.payment.attachAuthority(
        { attemptId, authority, redirect: { method: "GET", url: `https://mock.test/pay/${authority}` }, ...(providerRef ? { providerRef } : {}) },
        auth,
      ),

    /** As `created`, then `attach`: the attempt is `redirected`. */
    async redirected({ providerRef, ...input } = {}) {
      const attempt = await h.created(input);
      const authority = `AUTH-${attempt.attemptId}`;

      await h.attach(attempt.attemptId, { authority, providerRef });

      return { ...attempt, authority };
    },

    /** Starts an attempt again with its key, as a customer does who reloads the payment page. */
    replay: ({ invoiceId, methodId, idempotencyKey, payable }) =>
      client.payment.startAttempt({ ownerId, invoiceId, methodId, idempotencyKey, expectedPayable: payable }, auth),

    /** As `redirected`, then `beginVerify`: the attempt is `verifying`. */
    async verifying(input) {
      const attempt = await h.redirected(input);

      await h.begin(attempt.attemptId);

      return attempt;
    },

    /** Calls a collection endpoint `POST /api/<collection>/:id/<action>` as Payload's REST router would, as `user` (or anonymous). */
    async adminPost(collection, action, id, user, body = {}) {
      const endpoint = payload.collections[collection].config.endpoints.find((e) => e.method === "post" && e.path === `/:id/${action}`);

      assert.ok(endpoint, `no ${action} endpoint on ${collection}`);

      const headers = { "Content-Type": "application/json" };

      if (user) headers.Authorization = `JWT ${await login(user)}`;

      const request = new Request(`http://localhost:3000/api/${collection}/${id}/${action}`, { method: "POST", headers, body: JSON.stringify(body) });
      const req = await createPayloadRequest({ config: payload.config, request });

      req.routeParams = { id: String(id) };

      const response = await endpoint.handler(req);

      return { status: response.status, body: await response.json() };
    },

    /** Sets raw columns on a row, bypassing hooks (for example to backdate `updatedAt`). */
    async setColumns(collection, id, values) {
      const db = payload.db;
      const table = db.tables[db.tableNameMap.get(collection.replaceAll("-", "_"))];

      await db.drizzle.update(table).set(values).where(db.operators.equals(table.id, id));
    },

    /** Makes an attempt older by `ms`: every time of its row moves back and the next reconcile time is not set. */
    async age(attemptId, ms) {
      const attempt = await h.getAttempt(attemptId);
      const back = (value) => (value ? new Date(Date.parse(value) - ms).toISOString() : null);

      await h.setColumns("payment-attempts", attemptId, {
        createdAt: back(attempt.createdAt),
        updatedAt: back(attempt.updatedAt),
        expiresAt: back(attempt.expiresAt),
        redirectedAt: back(attempt.redirectedAt),
        nextReconcileAt: null,
      });
    },

    async destroy() {
      await env.destroy();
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
