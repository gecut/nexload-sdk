import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { mockDescriptor } from "../../dist/index.js";
import { paymentPlugin } from "../../dist/payload/index.js";

const { publicKey } = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const plugin = paymentPlugin({ sealPublicKey: publicKey, serviceToken: "s".repeat(32), ownerCollection: "users", isAdmin: () => false, methodTypes: [mockDescriptor] });

/** Runs the `onInit` of a config with the plugin on an adapter, and returns the calls in order. `id` null: no transactions. */
async function init(name, id, { isConnected = true } = {}) {
  const calls = [];
  const payload = {
    db: {
      name,
      drizzle: isConnected ? {} : undefined,
      beginTransaction: async () => (calls.push("begin"), id),
      commitTransaction: async () => void calls.push("commit"),
      rollbackTransaction: async (ended) => void calls.push(`rollback ${ended}`),
    },
  };

  await plugin({ collections: [], onInit: () => void calls.push("host") }).onInit(payload);

  return calls;
}

test("an adapter without transactions stops the init with the setting to change", async () => {
  await assert.rejects(init("sqlite", null), (error) => {
    assert.equal(error instanceof TypeError, true);
    assert.match(error.message, /^paymentPlugin: .*"sqlite" runs without transactions.*Add `transactionOptions: \{\}` to sqliteAdapter\.$/);

    return true;
  });
  await assert.rejects(init("postgres", null), { name: "TypeError", message: /"postgres" runs without transactions.*Remove `transactionOptions: false` from postgresAdapter\.$/ });
  await assert.rejects(init("other", null), { name: "TypeError", message: /"other" runs without transactions.*Use postgresAdapter or sqliteAdapter\.$/ });
});

test("MongoDB stops the init with and without a replica set", async () => {
  for (const id of [null, "session-1"]) {
    await assert.rejects(init("mongoose", id), { name: "TypeError", message: /"mongoose" is not supported\. Use postgresAdapter or sqliteAdapter\.$/ });
  }
});

test("an adapter with transactions goes on to the onInit of the host and leaves no transaction open", async () => {
  assert.deepEqual(await init("postgres", "tx-1"), ["begin", "rollback tx-1", "host"]);
});

test("an adapter that was not connected is not asked for a transaction, which would never come", async () => {
  for (const name of ["postgres", "sqlite"]) assert.deepEqual(await init(name, null, { isConnected: false }), ["host"]);
  // Its name is enough to refuse it.
  await assert.rejects(init("mongoose", null, { isConnected: false }), { name: "TypeError", message: /"mongoose" is not supported/ });
});
