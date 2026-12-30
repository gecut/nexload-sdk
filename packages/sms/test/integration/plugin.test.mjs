import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { mockSmsDescriptor } from "../../dist/index.js";
import { purgeSmsMessages, smsPlugin } from "../../dist/payload/index.js";

import { setup } from "./fixture.mjs";
import { providerTypes, templates } from "./templates.mjs";

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const valid = { sealPublicKey: keys.publicKey, serviceToken: "s".repeat(32), isAdmin: () => false, providerTypes, templates };
const events = [];
const h = await setup({ pluginOptions: { onSettled: (event) => events.push(event) } });

test.after(() => h.destroy());

test("plugin options are validated at config time", () => {
  assert.equal(typeof smsPlugin(valid), "function");
  assert.equal(typeof smsPlugin({ ...valid, retry: { maxTries: 20, baseDelayMs: 1000, maxDelayMs: 1000 } }), "function");
  for (const retention of [undefined, { sentMs: 1 }, { failedMs: Number.MAX_SAFE_INTEGER }]) assert.equal(typeof smsPlugin({ ...valid, retention }), "function");

  const invalid = [
    { isAdmin: undefined },
    { serviceToken: "short" },
    { sealPublicKey: "not-a-key" },
    { sealPublicKey: keys.privateKey },
    { providerTypes: [] },
    { providerTypes: [mockSmsDescriptor, mockSmsDescriptor] },
    { templates: {} },
    { retry: { maxTries: 0 } },
    { retry: { maxTries: 1.5 } },
    { retry: { baseDelayMs: 0 } },
    { retry: { maxTries: 21 } },
    { retry: { baseDelayMs: 1000, maxDelayMs: 999 } },
    { retention: null },
    { retention: {} },
    { retention: { sentMs: undefined } },
    { retention: { sentMs: 0 } },
    { retention: { sentMs: 1.5 } },
    { retention: { sentMs: "1000" } },
    { retention: { sentMs: Infinity } },
    { retention: { failedMs: Number.NaN } },
    { retention: { sentMs: 1000, failedMs: -1 } },
  ];

  for (const override of invalid) assert.throws(() => smsPlugin({ ...valid, ...override }), TypeError, JSON.stringify(Object.keys(override)));
});

test("plugin adds both collections and the prefixed operations; a call without the token is refused", async () => {
  assert.ok(h.payload.collections["sms-providers"]);
  assert.ok(h.payload.collections["sms-messages"]);
  assert.ok(h.payload.config.endpoints.some((endpoint) => /claim-?messages/i.test(endpoint.path)));
  await assert.rejects(h.anonymous.sms.claimMessages({ limit: 1, leaseMs: 1000 }));
  assert.ok(h.logs.some((entry) => entry.event === "sms.service_token.rejected"));
});

test("without the retention option a purge is refused", async () => {
  await assert.rejects(purgeSmsMessages(await h.req()), (error) => error instanceof TypeError && /smsPlugin.*retention/.test(error.message));
});

test("a host sees each operation once", async () => {
  events.length = 0;
  await h.claim();
  await assert.rejects(h.anonymous.sms.claimMessages({ limit: 1, leaseMs: 1000 }));

  assert.deepEqual(events.map(({ operation, status, code }) => [operation.name, status, code]), [
    ["sms.claimMessages", 200, undefined],
    ["sms.claimMessages", 401, "UNAUTHORIZED"],
  ]);
});

test("failures cannot be left out of the log without an observer", () => {
  const config = { collections: [] };

  assert.throws(() => smsPlugin({ ...valid, logFailures: false })(config), TypeError);
  assert.equal(typeof smsPlugin({ ...valid, logFailures: false, onSettled: () => {} })(config), "object");
});
