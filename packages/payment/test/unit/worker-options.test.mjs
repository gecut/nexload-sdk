import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor } from "../../dist/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

const { privateKey } = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });

function create(options = {}) {
  const log = createTestLogger();
  const server = createPaymentServer({
    cms: { payment: { listStuckAttempts: async () => ({ attempts: [] }), claimTasks: async () => ({ tasks: [] }) } },
    sealPrivateKeys: [privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [],
    logger: log.logger,
    ...options,
  });

  return { server, log };
}

/** Starts and stops a worker; returns the timing that it logged. */
async function timingOf(options, workerOptions) {
  const { server, log } = create(options);
  const worker = server.worker(workerOptions);

  worker.start();
  await worker.stop();

  const { intervalMs, leaseMs } = log.entries.find((entry) => entry.event === "payment.worker.started");

  return { intervalMs, leaseMs };
}

const asking = (reconcileAfterMs) => {
  const mock = mockAdapter();
  const descriptor = { ...mockDescriptor, type: `mock-${reconcileAfterMs}`, timing: { ...mockDescriptor.timing, reconcileAfterMs } };

  return defineAdapter(descriptor, { request: mock.request, verify: mock.verify, inquiry: mock.inquiry, parseCallback: mock.parseCallback, redact: mock.redact });
};

test("timing that cannot work is refused when the worker is created", () => {
  const { server } = create({ adapterTimeoutMs: 300, cmsTimeoutMs: 100 });

  for (const intervalMs of [Number.NaN, 0, -1, 2 ** 31]) assert.throws(() => server.worker({ intervalMs }), { name: "RangeError", message: /intervalMs/ });
  for (const leaseMs of [Number.NaN, 0, 1000.5, Number.POSITIVE_INFINITY, 400]) assert.throws(() => server.worker({ leaseMs }), { name: "RangeError", message: /leaseMs/ });

  assert.ok(server.worker({ intervalMs: 1, leaseMs: 401 }));
  // Longer than a timer can hold: the lease is only a time to CMS.
  assert.ok(server.worker({ leaseMs: 2 ** 32 }));
});

test("an adapter that is asked again after 30 days does not break the worker", async () => {
  const days = 24 * 60 * 60_000;

  assert.equal((await timingOf({ adapters: [asking(30 * days)] })).intervalMs, 2 ** 31 - 1);
  assert.equal((await timingOf({ adapters: [asking(30 * days), asking(45_000)] })).intervalMs, 45_000);
  assert.equal((await timingOf({ adapters: [asking(1_000)] })).intervalMs, 30_000);
});

test("the default lease has room for two calls at their deadlines", async () => {
  assert.equal((await timingOf({})).leaseMs, 120_000);
  assert.equal((await timingOf({ adapterTimeoutMs: 100_000, cmsTimeoutMs: 20_000 })).leaseMs, 240_000);
  assert.equal((await timingOf({ adapterTimeoutMs: 100_000.25, cmsTimeoutMs: 20_000 })).leaseMs, 240_001);
});

test("status before, during and after the life of a worker", async () => {
  const worker = create().server.worker();

  assert.deepEqual(worker.status(), { state: "idle", runningSince: null, lastPass: null });
  worker.start();
  assert.equal(worker.status().state, "started");
  await worker.tick();

  const { lastPass } = worker.status();

  assert.equal(lastPass.outcome, "success");
  assert.equal(lastPass.more, false);
  assert.ok(Date.parse(lastPass.startedAt) > 0);
  await worker.stop();
  assert.equal(worker.status().state, "stopped");
});

test("runPass wraps each pass", async () => {
  const seen = [];
  const { server, log } = create();
  const worker = server.worker({
    runPass: async (pass) => {
      seen.push("before");
      await pass();
      seen.push("after");
    },
  });

  await worker.tick();
  assert.deepEqual(seen, ["before", "after"]);
  assert.equal(log.entries.some((entry) => entry.level === "error"), false);
});
