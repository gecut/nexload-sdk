import assert from "node:assert/strict";
import os from "node:os";
import test from "node:test";
import {
  createHealthManager,
  genericRuntimeAdapter,
  memoryCheck
} from "@nexload-sdk/healthcheck";
import {
  bunRuntimeAdapter,
  bunRuntimeInfoCheck,
  bunServerMetricsCheck
} from "../dist/index.js";

// These tests run on Node.js with a fake Bun global. real-bun.test.mjs uses Bun itself.
const MiB = 2 ** 20;
const GiB = 2 ** 30;

function stub(t, target, values) {
  for (const [name, value] of Object.entries(values)) {
    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(target, name, descriptor);
      else delete target[name];
    });
  }
}

const fakeBun = (t) => stub(t, globalThis, { Bun: { version: "1.4.5", revision: "abc" } });

const fakeMemory = (t, limit) => stub(t, process, {
  memoryUsage: () => ({ rss: 256 * MiB, heapTotal: 3, heapUsed: 2, external: 1, arrayBuffers: 1 }),
  constrainedMemory: () => limit,
  availableMemory: () => 10 * MiB,
});

const manager = (check, runtime = bunRuntimeAdapter()) => createHealthManager({
  service: { name: "test" },
  runtime,
  checks: [check],
});

test("the adapter reports Bun and its memory limit", async (t) => {
  fakeBun(t);
  fakeMemory(t, GiB);
  const adapter = bunRuntimeAdapter();

  assert.equal(adapter.name, "bun");
  assert.deepEqual(adapter.getRuntimeInfo(), {
    name: "bun",
    version: "1.4.5",
    revision: "abc",
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
  });
  assert.ok(adapter.uptimeSeconds() > 0);
  assert.ok(adapter.now() > 0);
  assert.deepEqual(adapter.getMemory(), genericRuntimeAdapter().getMemory());
  assert.equal(adapter.getMemory().constrainedBytes, GiB);

  const { checks: [result] } = await manager(memoryCheck()).run("readiness");
  assert.equal(result.status, "ok");
  assert.equal(result.metrics.availableRatio, 0.75);
});

test("no limit on Bun is healthy", async (t) => {
  fakeBun(t);
  // Less than the process uses, so a limit of this size would be unhealthy.
  stub(t, os, { totalmem: () => 200 * MiB });

  // Bun gives the memory of the host when there is no limit.
  for (const limit of [200 * MiB, 2 ** 64]) {
    fakeMemory(t, limit);
    const { status, checks: [result] } = await manager(memoryCheck()).run("readiness");

    assert.equal(status, "ok", `limit ${limit}`);
    assert.equal(result.metrics.constrainedBytes, null);
    assert.equal(result.metrics.usedRatio, null);
    assert.equal(result.metrics.availableRatio, null);
  }
});

test("the adapter adds no signal support", () => {
  assert.equal(bunRuntimeAdapter().onShutdown, undefined);
});

test("bunRuntimeInfoCheck", async (t) => {
  fakeBun(t);
  const { checks: [result] } = await manager(bunRuntimeInfoCheck()).run("diagnostics");
  assert.equal(result.name, "bun.runtime");
  assert.equal(result.status, "ok");
  assert.equal(result.details.version, "1.4.5");
  assert.ok(result.metrics.uptimeSeconds > 0);

  const other = { ...bunRuntimeAdapter(), getRuntimeInfo: () => ({ name: "node" }) };
  const live = await manager(bunRuntimeInfoCheck({ scopes: ["liveness"] }), other).run("liveness");
  assert.equal(live.checks[0].status, "degraded");
});

test("bunServerMetricsCheck", async () => {
  const run = async (server, options, scope = "diagnostics") =>
    (await manager(bunServerMetricsCheck(server, options)).run(scope)).checks;

  const [full] = await run({ pendingRequests: 0, pendingWebSockets: 3 });
  assert.equal(full.name, "bun.server.metrics");
  assert.equal(full.status, "ok");
  assert.deepEqual(full.metrics, { pendingRequests: 0, pendingWebSockets: 3 });

  const [empty] = await run({});
  assert.deepEqual(empty.metrics, { pendingRequests: null, pendingWebSockets: null });

  assert.equal((await run({}, { scopes: ["readiness"] })).length, 0);
  assert.equal((await run({}, { scopes: ["readiness"] }, "readiness")).length, 1);
});
