import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { mockSmsDescriptor } from "../../dist/index.js";
import { smsPlugin } from "../../dist/payload/index.js";

import { setup } from "./fixture.mjs";
import { providerTypes, templates } from "./templates.mjs";

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const valid = { sealPublicKey: keys.publicKey, serviceToken: "s".repeat(32), isAdmin: () => false, providerTypes, templates };

test("plugin options are validated at config time", () => {
  assert.equal(typeof smsPlugin(valid), "function");
  assert.equal(typeof smsPlugin({ ...valid, retry: { maxTries: 20, baseDelayMs: 1000, maxDelayMs: 1000 } }), "function");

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
  ];

  for (const override of invalid) assert.throws(() => smsPlugin({ ...valid, ...override }), TypeError, JSON.stringify(Object.keys(override)));
});

test("plugin adds both collections and the prefixed operations; a call without the token is refused", async () => {
  const h = await setup();

  try {
    assert.ok(h.payload.collections["sms-providers"]);
    assert.ok(h.payload.collections["sms-messages"]);
    assert.ok(h.payload.config.endpoints.some((endpoint) => /claim-?messages/i.test(endpoint.path)));
    await assert.rejects(h.anonymous.sms.claimMessages({ limit: 1, leaseMs: 1000 }));
    assert.ok(h.logs.some((entry) => entry.event === "sms.service_token.rejected"));
  } finally {
    await h.destroy();
  }
});
