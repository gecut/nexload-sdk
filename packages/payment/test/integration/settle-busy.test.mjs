import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor } from "../../dist/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createServiceClient, usesTransactions } from "./fixture.mjs";
import { paid, setup } from "./verify-helpers.mjs";

// The callback and the worker report one payment on SQLite with transactions, which refunds need. SQLite refuses one of
// two transactions as busy instead of letting it wait. So a report can fail here, and the payment must be recorded
// all the same: at once by the other side, or by a later pass. On Postgres this is one more round of `settle-race`.
const CALLBACK_URL = "https://api.example.test/payment/callback";
const { parseCallback, redact } = mockAdapter();

// Payload pushes one schema only once per process. Each boot here has a database of its own.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

for (const round of [1, 2, 3]) {
  test(`a callback beside the worker on a database that can be busy, round ${round}`, async (t) => {
    const h = await setup();

    t.after(async () => {
      await h.destroy();
      // Payload answers endpoint calls with an instance that it keeps for the process. The next boot needs its own.
      globalThis._payload.delete("default");
    });
    assert.equal(await usesTransactions(h.payload), true);

    const asked = [Promise.withResolvers(), Promise.withResolvers()];
    let calls = 0;
    const answer = async () => {
      asked[calls]?.resolve();
      calls += 1;
      // Both reports leave together, whichever side asked last.
      await Promise.all(asked.map(({ promise }) => promise));

      return paid();
    };
    const server = createPaymentServer({
      cms: createServiceClient(h.payload, h.serviceToken),
      sealPrivateKeys: [h.keys.privateKey],
      callbackUrl: CALLBACK_URL,
      resultUrl: "https://shop.example.test/payment/result",
      adapters: [defineAdapter(mockDescriptor, { request: async () => ({}), verify: answer, inquiry: answer, parseCallback, redact })],
      logger: createTestLogger({ level: "debug" }).logger,
    });
    const worker = server.worker({ intervalMs: 3_600_000 });
    const attempt = await h.redirected({ methodData: { credentialsInput: { merchant: "merchant-busy" } } });
    const { attemptId, invoiceId, authority } = attempt;

    await h.age(attemptId, 5 * 60_000);

    const pass = worker.tick();

    await asked[0].promise;

    const request = new Request(`${CALLBACK_URL}/${attemptId}?${new URLSearchParams({ status: "success", authority })}`);
    const response = await server.handleCallback(attemptId, request);
    const shown = new URL(response.headers.get("Location")).searchParams.get("status");

    await pass;
    // An answer that was not recorded is `pending`, never `error` or `failed`.
    assert.ok(["paid", "pending"].includes(shown), shown);

    if ((await h.getAttempt(attemptId)).status !== "paid") {
      await h.setColumns("payment-attempts", attemptId, { nextReconcileAt: new Date(Date.now() - 1_000).toISOString() });
      await worker.tick();
    }
    await worker.stop();

    const successes = await h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { outcome: { equals: "succeeded" } }] });
    const events = await h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] });
    const invoice = await h.getInvoice(invoiceId);

    assert.deepEqual([(await h.getAttempt(attemptId)).status, invoice.status, String(invoice.paidAttempt)], ["paid", "paid", attemptId]);
    assert.deepEqual([successes, events], [1, 1]);
  });
}
