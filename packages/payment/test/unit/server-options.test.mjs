import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapterDescriptor, mockDescriptor, PaymentError } from "../../dist/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

const { privateKey } = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });

const create = (options = {}) =>
  createPaymentServer({
    cms: { payment: {} },
    sealPrivateKeys: [privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [],
    logger: createTestLogger().logger,
    ...options,
  });

test("a deadline that a timer cannot hold is refused at creation", () => {
  for (const name of ["adapterTimeoutMs", "eligibilityTimeoutMs", "cmsTimeoutMs"]) {
    for (const value of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY, 2 ** 31, "500"]) {
      assert.throws(
        () => create({ [name]: value }),
        (error) => {
          assert.equal(error instanceof RangeError, true, `${name} ${value}: ${error}`);
          assert.match(error.message, new RegExp(name));

          return true;
        },
      );
    }
    assert.ok(create({ [name]: 1 }));
    assert.ok(create({ [name]: 2 ** 31 - 1 }));
    assert.ok(create({ [name]: undefined }));
  }
});

test("credentialsTtlMs 0 means no cache, and NaN is refused", () => {
  assert.ok(create({ credentialsTtlMs: 0 }));
  assert.throws(() => create({ credentialsTtlMs: Number.NaN }));
});

test("a relative URL and an adapter type given twice are refused", () => {
  assert.throws(() => create({ callbackUrl: "/payment/callback" }), TypeError);
  assert.throws(() => create({ resultUrl: "/payment/result" }), TypeError);
  assert.throws(() => create({ adapters: [mockAdapter(), mockAdapter()] }), /"mock" is registered twice/);
});

test("a call that CMS does not answer ends with CMS_TIMEOUT", async () => {
  let signal;
  const hang = (_input, init) => {
    signal = init.signal;

    return new Promise(() => {});
  };
  const server = create({ cms: { payment: { listMethods: hang } }, cmsTimeoutMs: 30 });
  const error = await server.listMethods({ invoiceId: "1", ownerId: "1" }).catch((caught) => caught);

  assert.equal(error instanceof PaymentError, true);
  assert.equal(error.code, "CMS_TIMEOUT");
  assert.deepEqual(error.details, { timeoutMs: 30 });
  assert.match(error.messageFa, /[\u0600-\u06FF]/);
  assert.equal(signal.aborted, true, "the request itself ends too");
});

test("a descriptor says whether its provider sends the authority back", () => {
  assert.equal(defineAdapterDescriptor({ ...mockDescriptor, callbackAuthority: "none" }).callbackAuthority, "none");
  assert.equal(defineAdapterDescriptor({ ...mockDescriptor, callbackAuthority: "required" }).callbackAuthority, "required");
  assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, callbackAuthority: "optional" }), /callbackAuthority/);
});

test("a service token that is too short is refused, so an empty variable never opens the connection test route", async () => {
  for (const serviceToken of ["", "x".repeat(31), 42]) assert.throws(() => create({ serviceToken }), TypeError);
  assert.ok(create({ serviceToken: "x".repeat(32) }));

  const response = await create().handleConnectionTest(new Request("https://api.example.test/t", { method: "POST", headers: { Authorization: "Bearer undefined" } }));

  assert.equal(response.status, 503);
});
