import assert from "node:assert/strict";
import os from "node:os";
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
const stubProcess = (t, values) => stub(t, process, values);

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

test("Bun reports the memory of the host when there is no limit", async (t) => {
  let limit = GiB;
  // The process uses 98 % of the host, which would be unhealthy against a real limit.
  stub(t, os, { totalmem: () => GiB });
  stubProcess(t, {
    memoryUsage: () => ({ ...usage, rss: 1_004 * MiB }),
    constrainedMemory: () => limit,
    availableMemory: () => 20 * MiB,
  });
  // On Node.js the same number is a limit: some containers show their limit as the host memory.
  assert.equal((await runMemory()).status, "unhealthy");

  stub(t, globalThis, { Bun: { version: "1.4.5" } });
  for (const value of [GiB, GiB + 1]) {
    limit = value;
    const none = await runMemory();
    assert.equal(none.status, "ok", `limit ${value}`);
    assert.equal(none.constrainedBytes, null);
    assert.equal(none.totalBytes, null);
    assert.equal(none.usedRatio, null);
    assert.equal(none.availableRatio, null);
    assert.equal(none.availableBytes, 20 * MiB);
  }

  limit = GiB - 1;
  assert.equal((await runMemory()).constrainedBytes, GiB - 1);

  // Without a way to read the host memory the number is taken as it is.
  limit = GiB;
  stubProcess(t, { getBuiltinModule: undefined });
  assert.equal((await runMemory()).constrainedBytes, GiB);
});

test("a limit that cannot be read is missing data", async () => {
  const unknown = await withSnapshot({ constrainedBytes: null, totalBytes: null, limitUnknown: true });
  assert.equal(unknown.status, "degraded");
  assert.equal(unknown.check.error.code, "METRIC_UNAVAILABLE");
  assert.equal(unknown.rssBytes, 100);

  assert.equal((await withSnapshot({ constrainedBytes: null, totalBytes: null, limitUnknown: false })).status, "ok");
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
