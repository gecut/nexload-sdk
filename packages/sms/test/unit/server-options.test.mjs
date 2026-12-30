import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineSmsTemplates, isSmsError, mockSmsDescriptor, SmsError } from "../../dist/index.js";
import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const templates = defineSmsTemplates([mockSmsDescriptor], { otp: { tokens: ["token"], providers: { mock: { template: "otp" } } } });
const valid = { cms: { sms: {} }, sealPrivateKeys: [keys.privateKey], adapters: [mockSmsAdapter()], templates, logger: createTestLogger().logger };

test("options are validated", () => {
  assert.equal(typeof createSmsServer(valid).sendNow, "function");
  assert.throws(() => createSmsServer({ ...valid, cms: undefined }), TypeError);
  assert.throws(() => createSmsServer({ ...valid, adapters: [] }), TypeError);
  assert.throws(() => createSmsServer({ ...valid, adapters: [mockSmsAdapter(), mockSmsAdapter()] }), /duplicate adapter type "mock"/);
  assert.throws(() => createSmsServer({ ...valid, templates: {} }), TypeError);
  assert.throws(() => createSmsServer({ ...valid, adapterTimeoutMs: 0 }), TypeError);
});

test("a time that a timer cannot hold is refused", () => {
  for (const name of ["adapterTimeoutMs", "cmsTimeoutMs"]) {
    for (const value of [0, -1, Number.NaN, Infinity, 2 ** 31, "5000"]) {
      assert.throws(() => createSmsServer({ ...valid, [name]: value }), (error) => error instanceof TypeError && error.message.includes(name), `${name} ${value}`);
    }

    assert.doesNotThrow(() => createSmsServer({ ...valid, [name]: 2 ** 31 - 1 }));
  }

  for (const value of [-1, Number.NaN, 2 ** 31, "0"]) assert.throws(() => createSmsServer({ ...valid, recordWaitMs: value }), /recordWaitMs/, String(value));
  for (const value of [0, 1, 2 ** 31 - 1, Infinity]) assert.doesNotThrow(() => createSmsServer({ ...valid, recordWaitMs: value }));
});

test("one SmsError class across entries", async () => {
  const server = await import("../../dist/server/index.js");

  assert.equal(typeof server.createSmsServer, "function");
  assert.equal(isSmsError(new SmsError("PROVIDER_ERROR")), true);
});

test("batch budget counts report time", async () => {
  const limits = [];
  const cms = { sms: { claimMessages: async ({ limit }) => (limits.push(limit), { provider: null, messages: [] }) } };
  const server = createSmsServer({ ...valid, cms, adapterTimeoutMs: 5_000 });

  await server.worker({ leaseMs: 60_000 }).tick();
  // floor(60 000 / (5 000 + 1 000 report allowance)) - 1
  assert.deepEqual(limits, [9]);
});
