import assert from "node:assert/strict";
import test from "node:test";
import {
  runtimeInfoCheck,
  runtimeMetricsCollector,
  shutdownCheck,
  startupCheck,
  timerLagCheck
} from "../dist/index.js";
import { fakeRuntime, hang, manager } from "./support/helpers.mjs";

test("shutdownCheck fails readiness and leaves liveness alone", async () => {
  const health = manager(shutdownCheck());
  assert.equal((await health.run("readiness")).status, "ok");

  health.setShutdownState(true, "deploy");
  const readiness = await health.run("readiness");
  assert.equal(readiness.status, "unhealthy");
  assert.deepEqual(readiness.checks[0].metrics, { shuttingDown: true });
  assert.deepEqual(readiness.checks[0].details, { reason: "deploy" });

  const liveness = await health.run("liveness");
  assert.equal(liveness.status, "ok");
  assert.equal(liveness.summary.total, 0);

  const asked = manager(shutdownCheck({ scopes: ["liveness"] }));
  asked.setShutdownState(true);
  assert.equal((await asked.run("liveness")).status, "unhealthy");
});

test("startupCheck", async () => {
  const run = async (options) => (await manager(startupCheck(options)).run("startup"));

  const waiting = await run({ isStarted: () => false });
  assert.equal(waiting.status, "unhealthy");
  assert.deepEqual(waiting.checks[0].metrics, { started: false });
  assert.equal((await run({ isStarted: () => true })).status, "ok");
  assert.equal((await run({ isStarted: async () => true })).status, "ok");
  assert.equal((await run({ isStarted: async () => false })).status, "unhealthy");

  const slow = await run({ isStarted: hang, timeoutMs: 5 });
  assert.equal(slow.checks[0].error.code, "CHECK_TIMEOUT");
});

test("timerLagCheck thresholds", async () => {
  const measure = async (lagMs, options = {}) => {
    // The check reads the clock twice: before and after its sleep.
    const times = [1_000, 1_000 + 1 + lagMs];

    return timerLagCheck({ sampleMs: 1, ...options }).run({
      now: () => times.shift(),
      signal: new AbortController().signal,
    });
  };

  for (const [lagMs, status] of [[0, "ok"], [99, "ok"], [100, "degraded"], [499, "degraded"], [500, "unhealthy"]]) {
    assert.deepEqual(await measure(lagMs), { status, metrics: { lagMs, sampleMs: 1 } });
  }

  // A timer may fire a little early. That is no negative lag.
  assert.equal((await measure(-1)).metrics.lagMs, 0);
  assert.equal((await measure(5, { thresholds: { degradedMs: 5, unhealthyMs: 10 } })).status, "degraded");
});

test("runtimeInfoCheck and runtimeMetricsCollector", async () => {
  const { runtime } = fakeRuntime();
  const info = { name: "node", version: "v22.12.0", pid: 7 };
  const run = (overrides) => manager(runtimeInfoCheck(), {
    collectors: [runtimeMetricsCollector()],
    runtime: { ...runtime, uptimeSeconds: () => 12, getRuntimeInfo: () => info, ...overrides },
  }).run("diagnostics");

  const report = await run();
  assert.equal(report.status, "ok");
  assert.deepEqual(report.checks[0].metrics, { uptimeSeconds: 12 });
  assert.deepEqual(report.checks[0].details, info);
  assert.deepEqual(report.metrics, [
    { name: "runtime.info", value: 1, type: "info", labels: { runtime: "node", version: "v22.12.0" } },
    { name: "service.uptime_seconds", value: 12, unit: "seconds", type: "gauge" }
  ]);

  const unknown = await run({ getRuntimeInfo: () => ({ name: "unknown" }) });
  assert.deepEqual(unknown.metrics[0].labels, { runtime: "unknown", version: "unknown" });
});
