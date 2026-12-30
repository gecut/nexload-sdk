import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq } from "payload";

import { cancelInvoice, createInvoice } from "../../dist/payload/index.js";

import { createPaymentTestPayload, isPostgres } from "./fixture.mjs";

// The SQLite run boots the SQLite adapter as it is without options, the Postgres run boots the Postgres adapter with
// `transactionOptions: false`.
const refusal = {
  name: "TypeError",
  message: isPostgres
    ? /"postgres" runs without transactions.*Remove `transactionOptions: false` from postgresAdapter\.$/
    : /"sqlite" runs without transactions.*Add `transactionOptions: \{\}` to sqliteAdapter\.$/,
};

// Payload pushes one schema only once per process. Each boot here has a database of its own.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "payment-transactions-"));

  t.after(() => rm(dir, { recursive: true, force: true }));

  return dir;
}

test("Payload does not start on an adapter without transactions", async (t) => {
  let hostRan = false;
  const onInit = () => {
    hostRan = true;
  };

  await assert.rejects(createPaymentTestPayload({ dir: await tempDir(t), transactions: false, onInit }), refusal);
  assert.equal(hostRan, false);
});

test("Payload starts on an adapter with transactions and runs the onInit of the host", async (t) => {
  let hostRan = false;
  const onInit = () => {
    hostRan = true;
  };
  const { destroy } = await createPaymentTestPayload({ dir: await tempDir(t), onInit });

  await destroy();
  assert.equal(hostRan, true);
});

test("a script that starts Payload without a database connection is not kept waiting", { timeout: 20_000 }, async (t) => {
  for (const transactions of [true, false]) {
    let hostRan = false;
    const onInit = () => {
      hostRan = true;
    };
    const { payload } = await createPaymentTestPayload({ dir: await tempDir(t), transactions, disableDBConnect: true, onInit });

    assert.ok(payload.collections["payment-invoices"]);
    assert.equal(hostRan, true);
  }
});

test("a script that starts Payload without onInit is refused at the first operation of several writes", async (t) => {
  const { payload, owner, destroy } = await createPaymentTestPayload({ dir: await tempDir(t), transactions: false, disableOnInit: true });

  t.after(destroy);

  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "1" }, owner: owner.id, amount: { amount: 1000, unit: "IRT" } });

  await assert.rejects(cancelInvoice(await createLocalReq({}, payload), invoice.id), refusal);
  assert.equal((await payload.findByID({ collection: "payment-invoices", id: invoice.id })).status, "open");
});
