import assert from "node:assert/strict";
import os from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHealthManager, memoryCheck } from "@nexload-sdk/healthcheck";
import {
  containerMetricsCollector,
  containerResourceCheck,
  nodeRuntimeAdapter,
  processMetricsCollector
} from "../dist/index.js";
import { denyRead, fixture, fullOfCache, GiB, MiB, stub, usage } from "./support/helpers.mjs";

const run = async (check, runtime) => {
  const health = createHealthManager({ service: { name: "test" }, runtime, checks: [check] });

  return (await health.run("diagnostics")).checks[0];
};

/** One check of a cgroup v2 folder that uses this share of its limit. */
const atRatio = async (t, ratio, options = {}) => run(containerResourceCheck({
  root: await fixture(t, { "memory.current": ratio * 1_000, "memory.max": 1_000 }),
  platform: "linux",
  ...options,
}));

test("a cgroup full of page cache is healthy", async (t) => {
  const root = await fixture(t, fullOfCache);
  const result = await run(memoryCheck(), nodeRuntimeAdapter({ root, platform: "linux" }));

  assert.equal(result.status, "ok");
  assert.equal(result.metrics.availableRatio, 0.765625);
  assert.equal(result.metrics.usedRatio, 0.234375);
  assert.equal(result.metrics.availableBytes, 392 * MiB);
  assert.equal(result.metrics.constrainedBytes, 512 * MiB);
  assert.equal(result.metrics.totalBytes, 512 * MiB);
  assert.equal(result.details.source, "cgroup-v2");
});

test("a cgroup full of its own memory is unhealthy", async (t) => {
  const root = await fixture(t, { "memory.current": 500 * MiB, "memory.max": 512 * MiB, "memory.stat": "inactive_file 0" });

  assert.equal((await run(memoryCheck(), nodeRuntimeAdapter({ root, platform: "linux" }))).status, "unhealthy");
});

test("a limit without a usage file is measured against the process", async (t) => {
  stub(t, process, { memoryUsage: () => usage });
  const root = await fixture(t, { "memory.max": 512 * MiB });
  const memory = await nodeRuntimeAdapter({ root, platform: "linux" }).getMemory();

  assert.equal(memory.usedRatio, 0.5);
  assert.equal(memory.availableRatio, 0.5);
});

test("no limit on Node.js", async (t) => {
  stub(t, process, { constrainedMemory: () => 2 ** 64, availableMemory: () => 3 * GiB });
  const root = await fixture(t, { "memory.current": 5 * MiB, "memory.max": "max" });

  for (const processLimit of [true, false]) {
    const result = await run(memoryCheck(), nodeRuntimeAdapter({ root, platform: "linux", processLimit }));

    assert.equal(result.status, "ok");
    assert.equal(result.metrics.constrainedBytes, null);
    assert.equal(result.metrics.usedRatio, null);
    assert.equal(result.metrics.availableRatio, null);
    assert.equal(result.metrics.totalBytes, os.totalmem());
    assert.equal(result.metrics.availableBytes, 3 * GiB);
  }
});

test("a limit above the memory of the host is no limit", async (t) => {
  stub(t, os, { totalmem: () => GiB });
  const root = await fixture(t, { "memory.current": 5 * MiB, "memory.max": GiB + 4096 });
  const above = await nodeRuntimeAdapter({ root, platform: "linux" }).getMemory();

  assert.equal(above.constrainedBytes, null);
  assert.equal(above.availableRatio, null);
  assert.equal(above.totalBytes, GiB);
});

test("the limit of the process counts when the files give none", async (t) => {
  stub(t, process, { memoryUsage: () => usage, constrainedMemory: () => GiB });
  stub(t, os, { totalmem: () => 8 * GiB });
  const root = await fixture(t, { "memory.current": 7 * GiB, "memory.max": "max" });
  const memory = await nodeRuntimeAdapter({ root, platform: "linux", processLimit: true }).getMemory();

  assert.equal(memory.constrainedBytes, GiB);
  assert.equal(memory.usedRatio, 0.25);
  assert.equal(memory.availableBytes, 768 * MiB);
  assert.equal(memory.source, "process");
});

test("a limit that cannot be read is not \"no limit\"", async (t) => {
  let limit = 0;
  stub(t, process, { memoryUsage: () => usage, constrainedMemory: () => limit });
  stub(t, os, { totalmem: () => 8 * GiB });

  for (const [files, file] of [
    [{ "memory.current": GiB, "memory.max": 2 * GiB }, "memory.max"],
    [{ "memory/memory.usage_in_bytes": GiB, "memory/memory.limit_in_bytes": 2 * GiB }, "memory/memory.limit_in_bytes"],
  ]) {
    await t.test(file, async (st) => {
      const root = await fixture(st, files);
      denyRead(st, join(root, file));
      const runtime = nodeRuntimeAdapter({ root, platform: "linux", processLimit: true });

      limit = 0;
      const result = await run(memoryCheck(), runtime);
      assert.equal(result.status, "degraded");
      assert.equal(result.error.code, "METRIC_UNAVAILABLE");
      assert.equal(result.metrics.constrainedBytes, null);
      assert.equal(result.metrics.rssBytes, usage.rss);

      // The process can still know its limit.
      limit = GiB;
      const known = await run(memoryCheck(), runtime);
      assert.equal(known.status, "ok");
      assert.equal(known.metrics.constrainedBytes, GiB);
    });
  }

  // Another file does not matter for the limit.
  const root = await fixture(t, { "memory.current": 1, "memory.max": "max", "memory.high": "max" });
  denyRead(t, join(root, "memory.high"));
  limit = 0;
  assert.equal((await run(memoryCheck(), nodeRuntimeAdapter({ root, platform: "linux" }))).status, "ok");
});

test("containerResourceCheck thresholds and low confidence", async (t) => {
  const memory = { usageRatio: { degraded: 0.8, unhealthy: 0.95 } };

  assert.equal((await atRatio(t, 0.799, { memory })).status, "ok");
  assert.equal((await atRatio(t, 0.8, { memory })).status, "degraded");
  assert.equal((await atRatio(t, 0.949, { memory })).status, "degraded");
  assert.equal((await atRatio(t, 0.95, { memory })).status, "unhealthy");
  assert.equal((await atRatio(t, 0.99)).status, "ok");

  const low = await run(containerResourceCheck({ platform: "darwin", memory }));
  assert.equal(low.details.confidence, "low");
  assert.equal(low.status, "degraded");

  const cached = await run(containerResourceCheck({ root: await fixture(t, fullOfCache), platform: "linux", memory }));
  assert.equal(cached.status, "ok");
  assert.equal(cached.metrics.memoryCurrentBytes, 500 * MiB);
  assert.equal(cached.metrics.memoryWorkingSetBytes, 120 * MiB);
  assert.equal(cached.metrics.memoryUsageRatio, 0.234375);
});

test("process and container collectors", async (t) => {
  const root = await fixture(t, { ...fullOfCache, "cpu.max": "50000 100000" });
  const health = createHealthManager({
    service: { name: "test" },
    collectors: [processMetricsCollector(), containerMetricsCollector({ root, platform: "linux" })],
  });
  const report = await health.run("diagnostics");
  const metrics = Object.fromEntries(report.metrics.map((metric) => [metric.name, metric]));
  const units = Object.fromEntries(report.metrics.map(({ name, unit }) => [name, unit]));

  assert.deepEqual(units, {
    "process.pid": undefined,
    "process.memory.rss_bytes": "bytes",
    "process.memory.heap_total_bytes": "bytes",
    "process.memory.heap_used_bytes": "bytes",
    "process.cpu.user_seconds_total": "seconds",
    "process.cpu.system_seconds_total": "seconds",
    "process.resource.max_rss_bytes": "bytes",
    "process.resource.fs_read_total": "count",
    "process.resource.fs_write_total": "count",
    "container.detected": undefined,
    "container.cgroup.version": undefined,
    "container.memory.current_bytes": "bytes",
    "container.memory.working_set_bytes": "bytes",
    "container.memory.limit_bytes": "bytes",
    "container.memory.usage_ratio": "ratio",
    "container.cpu.quota_cpus": "count",
    "container.cpu.effective_cpus": "count",
    "container.cpu.cpuset_cpus": "count",
  });
  assert.equal(metrics["process.pid"].value, process.pid);
  assert.equal(metrics["process.cpu.user_seconds_total"].type, "counter");
  assert.equal(metrics["container.memory.current_bytes"].value, 500 * MiB);
  assert.equal(metrics["container.memory.working_set_bytes"].value, 120 * MiB);
  assert.equal(metrics["container.cpu.quota_cpus"].value, 0.5);
  assert.equal(report.resources.container.memory.workingSetBytes, 120 * MiB);
});

test("getCpu gives a difference when the earlier snapshot holds a zero", () => {
  const adapter = nodeRuntimeAdapter();
  const { userMicros } = adapter.getCpu();
  const delta = adapter.getCpu({ userMicros, systemMicros: 0, availableParallelism: 1 });

  assert.ok(userMicros > 0);
  assert.ok(delta.userMicros < userMicros);
});

test("getCpu, uptime and runtime info", () => {
  const adapter = nodeRuntimeAdapter();
  const start = adapter.getCpu();
  const end = performance.now() + 20;
  while (performance.now() < end);
  const delta = adapter.getCpu(start);
  const total = adapter.getCpu();

  assert.ok(delta.userMicros + delta.systemMicros > 0);
  assert.ok(delta.userMicros < total.userMicros);
  assert.equal(start.availableParallelism, os.availableParallelism());
  assert.ok(adapter.uptimeSeconds() > 0);
  assert.ok(adapter.now() > 0);
  assert.deepEqual(adapter.getRuntimeInfo(), {
    name: "node",
    version: process.version,
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
  });
});
