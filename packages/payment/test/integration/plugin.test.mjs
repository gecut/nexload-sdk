import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq } from "payload";

import { transition } from "@nexload-sdk/payload-db";
import { afterCommitPlugin } from "@nexload-sdk/payload-hooks";

import { mockDescriptor } from "../../dist/index.js";
import { paymentPlugin } from "../../dist/payload/index.js";

import { createPaymentTestPayload } from "./fixture.mjs";

const keys = generateKeyPairSync("x25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const valid = {
  sealPublicKey: keys.publicKey,
  serviceToken: "s".repeat(32),
  ownerCollection: "users",
  isAdmin: () => false,
  methodTypes: [mockDescriptor],
};

test("plugin options are validated at config time", () => {
  assert.equal(typeof paymentPlugin(valid), "function");

  const invalid = [
    { isAdmin: undefined },
    { ownerCollection: "" },
    { serviceToken: "short" },
    { sealPublicKey: "not-a-key" },
    { sealPublicKey: keys.privateKey },
    { sealPublicKey: { keyId: "x", publicKey: keys.publicKey } },
    { methodTypes: [mockDescriptor, mockDescriptor] },
    { methodTypes: [{ ...mockDescriptor, type: "card-to-card" }] },
    { attemptTtlMs: 0 },
  ];

  for (const override of invalid) {
    assert.throws(() => paymentPlugin({ ...valid, ...override }), TypeError, JSON.stringify(override));
  }
});

test("a malformed sealPublicKey is a TypeError with a fixed message that never quotes the value", () => {
  for (const sealPublicKey of ["not-a-key", keys.privateKey, "", undefined]) {
    assert.throws(
      () => paymentPlugin({ ...valid, sealPublicKey }),
      (error) => {
        assert.equal(error instanceof TypeError, true);
        assert.equal(error.message, "paymentPlugin: sealPublicKey must be an SPKI PEM public key.");

        return true;
      },
    );
  }
});

test("works next to afterCommitPlugin; concurrent transitions have one winner", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "payment-plugin-"));
  const { payload, owner, destroy } = await createPaymentTestPayload({ dir, plugins: [afterCommitPlugin()], transactions: false });

  try {
    const invoice = await payload.create({
      collection: "payment-invoices",
      data: { ref: { type: "order", refId: "o-1" }, owner: owner.id, amount: { amount: 1000, unit: "IRT" } },
    });
    const attempt = await payload.create({
      collection: "payment-attempts",
      data: {
        invoice: invoice.id,
        methodSnapshot: { type: "mock", title: "Mock", adjustmentPercent: 0 },
        baseAmount: { amount: 1000, unit: "IRT" },
        adjustmentAmount: { amount: 0, unit: "IRT" },
        payableAmount: { amount: 1000, unit: "IRT" },
        idempotencyKey: "k",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    });

    const results = await Promise.all(
      ["redirected", "failed", "cancelled", "expired"].map(async (status) =>
        transition(await createLocalReq({}, payload), "payment-attempts", attempt.id, "created", { status }),
      ),
    );
    const winners = results.filter((doc) => doc !== null);

    assert.equal(winners.length, 1);

    const stored = await payload.findByID({ collection: "payment-attempts", id: attempt.id });

    assert.equal(stored.status, winners[0].status);
  } finally {
    await destroy();
    await rm(dir, { recursive: true, force: true });
  }
});
