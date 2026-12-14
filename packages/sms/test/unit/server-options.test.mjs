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

test("one SmsError class across entries", async () => {
  const server = await import("../../dist/server/index.js");

  assert.equal(typeof server.createSmsServer, "function");
  assert.equal(isSmsError(new SmsError("PROVIDER_ERROR")), true);
});
