import assert from "node:assert/strict";
import test from "node:test";
import {
  autoRuntimeAdapter,
  genericRuntimeAdapter,
  memoryCheck
} from "../dist/index.js";
import { fakeRuntime, manager } from "./support/helpers.mjs";

const MiB = 2 ** 20;
const GiB = 2 ** 30;

const usage = {
  rss: 200 * MiB,
  heapTotal: 80 * MiB,
  heapUsed: 60 * MiB,
  external: 4 * MiB,
  arrayBuffers: MiB,
};

/** Replaces functions of `process` until the test ends. */
function stubProcess(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const descriptor = Object.getOwnPropertyDescriptor(process, name);
    Object.defineProperty(process, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(process, name, descriptor);
      else delete process[name];
    });
  }
}

async function runMemory(options, managerOptions = {}) {
  const report = await manager(memoryCheck(options), managerOptions).run("readiness");

  return { status: report.status, check: report.checks[0], ...report.checks[0].metrics };
}

/** The check with a runtime that reports exactly this snapshot. */
function withSnapshot(snapshot, options) {
  const { runtime } = fakeRuntime();

  return runMemory(options, {
    runtime: {
      ...runtime,
      getMemory: () => snapshot === undefined ? undefined : ({
        rssBytes: 100,
        heapTotalBytes: null,
        heapUsedBytes: null,
        externalBytes: null,
        arrayBuffersBytes: null,
        constrainedBytes: 1_000,
        availableBytes: null,
        totalBytes: 1_000,
        usedRatio: null,
        availableRatio: null,
        source: "test",
        ...snapshot,
      }),
    },
  });
}

test("no limit is healthy with a null ratio", async (t) => {
  // cgroup v2 without a limit reads as 2 ** 64 - 1, v1 as a value near 2 ** 63.
  for (const limit of [18446744073709552000, 2 ** 60, 0, undefined]) {
    stubProcess(t, {
      memoryUsage: () => usage,
      constrainedMemory: () => limit,
      availableMemory: () => 10 * GiB,
    });
    const result = await runMemory();

    assert.equal(result.status, "ok", `limit ${limit}`);
    assert.equal(result.constrainedBytes, null);
    assert.equal(result.totalBytes, null);
    assert.equal(result.usedRatio, null);
    assert.equal(result.availableRatio, null);
    assert.equal(result.availableBytes, 10 * GiB);
    assert.equal(result.rssBytes, 200 * MiB);
    assert.equal((await runMemory({ usedRatio: { degraded: 0.9, unhealthy: 0.95 } })).status, "ok");
  }
});

test("a runtime without the limit functions has no limit", async (t) => {
  stubProcess(t, { memoryUsage: () => usage, constrainedMemory: undefined, availableMemory: undefined });
  const result = await runMemory();

  assert.equal(result.status, "ok");
  assert.equal(result.constrainedBytes, null);
  assert.equal(result.availableBytes, null);
});

test("a limit is measured against the memory of the process", async (t) => {
  stubProcess(t, {
    memoryUsage: () => usage,
    constrainedMemory: () => GiB,
    // The page cache fills the rest of the limit.
    availableMemory: () => 10 * MiB,
  });
  const result = await runMemory();

  assert.equal(result.status, "ok");
  assert.equal(result.constrainedBytes, GiB);
  assert.equal(result.totalBytes, GiB);
  assert.equal(result.availableBytes, 824 * MiB);
  assert.equal(result.availableRatio, 1 - (200 / 1024));
  assert.equal(result.usedRatio, 200 / 1024);
  assert.equal(autoRuntimeAdapter().getMemory().usedRatio, 200 / 1024);
});

test("memory above the limit leaves nothing available", async (t) => {
  stubProcess(t, { memoryUsage: () => usage, constrainedMemory: () => 150 * MiB, availableMemory: () => GiB });
  const memory = genericRuntimeAdapter().getMemory();

  assert.equal(memory.availableBytes, 0);
  assert.equal(memory.availableRatio, 0);
  assert.equal((await runMemory()).status, "unhealthy");
});

test("memoryCheck thresholds", async () => {
  for (const [availableRatio, expected] of [
    [0.16, "ok"],
    [0.15, "degraded"],
    [0.06, "degraded"],
    [0.05, "unhealthy"],
  ]) {
    assert.equal((await withSnapshot({ availableRatio })).check.status, expected, `available ${availableRatio}`);
  }

  const usedRatio = { degraded: 0.9, unhealthy: 0.95 };

  for (const [used, expected] of [
    [0.89, "ok"],
    [0.9, "degraded"],
    [0.95, "unhealthy"],
  ]) {
    const result = await withSnapshot({ availableRatio: 0.5, usedRatio: used }, { usedRatio });
    assert.equal(result.check.status, expected, `used ${used}`);
  }

  // A limit without a ratio is missing data, not a missing limit.
  assert.equal((await withSnapshot({})).check.status, "degraded");
  assert.equal((await withSnapshot({ availableRatio: 0.5 }, { usedRatio })).check.status, "degraded");
  assert.equal((await withSnapshot({ constrainedBytes: null, totalBytes: null }, { usedRatio })).check.status, "ok");
});

test("without memory data the check is degraded", async (t) => {
  const { runtime } = fakeRuntime();
  const missing = await runMemory({}, { runtime });
  assert.equal(missing.check.status, "degraded");
  assert.equal(missing.check.error.code, "METRIC_UNAVAILABLE");

  const empty = await withSnapshot({ rssBytes: null, constrainedBytes: null, heapUsedBytes: 5 });
  assert.equal(empty.check.status, "degraded");
  assert.equal(empty.check.error.code, "METRIC_UNAVAILABLE");
  assert.equal(empty.heapUsedBytes, 5);

  stubProcess(t, { memoryUsage: undefined, constrainedMemory: () => GiB, availableMemory: () => GiB });
  const auto = await runMemory();
  assert.equal(auto.check.status, "degraded");
  assert.equal(auto.check.error.code, "METRIC_UNAVAILABLE");
  assert.equal(auto.availableRatio, null);
});
