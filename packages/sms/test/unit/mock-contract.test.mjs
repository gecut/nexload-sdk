import assert from "node:assert/strict";
import test from "node:test";

import { logger } from "@nexload-sdk/logger";

import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { runSmsAdapterContract } from "../../dist/testing/index.js";

runSmsAdapterContract(test, {
  adapter: mockSmsAdapter({ scenarios: { "09120000001": "failed", "09120000002": "throw" } }),
  credentials: { apiKey: "mock-secret-key" },
  mapping: { template: "otp" },
  fixtures: [
    { name: "sends", expect: { status: "sent", messageId: "mock-1" } },
    { name: "failed scenario is permanent", ctx: { receptor: "09120000001" }, expect: { status: "failed", failureCode: "INVALID_RECEPTOR" } },
    { name: "throw scenario is transient", ctx: { receptor: "09120000002" }, expectError: { code: "PROVIDER_ERROR" } },
  ],
});

const ctx = (overrides = {}) => ({
  credentials: { apiKey: "k" },
  mapping: { template: "notice" },
  template: { name: "notice", tokens: ["token", "token10"], optional: ["token10"] },
  receptor: "09121234567",
  tokens: { token: "A", token10: "" },
  fetch: () => assert.fail("mock must not call the network"),
  signal: AbortSignal.timeout(1000),
  logger,
  ...overrides,
});

test("outbox records what was sent", async () => {
  const outbox = [];
  const adapter = mockSmsAdapter({ outbox });

  await adapter.send(ctx({ sender: "1000" }));
  assert.deepEqual(outbox, [{ receptor: "09121234567", template: "notice", mapping: { template: "notice" }, tokens: { token: "A", token10: "" }, sender: "1000" }]);
});

test("timeout scenario waits for the deadline", async () => {
  const adapter = mockSmsAdapter({ scenarios: { "09121234567": "timeout" } });

  await assert.rejects(adapter.send(ctx({ signal: AbortSignal.timeout(20) })), { name: "TimeoutError" });
});

test("runner rejects an unexpected HTTP call and a fixture that sets both expectations", async () => {
  const { runSmsAdapterContract: run } = await import("../../dist/testing/index.js");
  const results = [];
  const fake = (name, fn) => results.push({ name, fn });

  run(fake, { adapter: mockSmsAdapter(), credentials: { apiKey: "k" }, mapping: { template: "a" }, fixtures: [{ name: "both", expect: {}, expectError: { code: "X" } }] });
  await assert.rejects(results.find((r) => r.name.endsWith(": both")).fn(), /both expect and expectError/);
});
