import assert from "node:assert/strict";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  parseCpuList,
  readContainerResourceSnapshot
} from "../dist/index.js";
import { denyRead, fixture, fullOfCache, GiB, MiB, stub, usage } from "./support/helpers.mjs";

const hostCpus = os.cpus().length;
const allCpus = `0-${hostCpus - 1}`;
const read = (root, options = {}) => readContainerResourceSnapshot({ root, platform: "linux", ...options });

test("parseCpuList counts ranges", () => {
  assert.equal(parseCpuList("0-3,6"), 5);
  assert.equal(parseCpuList("0"), 1);
});

test("cgroup v2 preserves fractional CPU quota", async () => {
  const root = await makeTemp();
  await writeFile(join(root, "memory.current"), "134217728");
  await writeFile(join(root, "memory.max"), "268435456");
  await writeFile(join(root, "memory.high"), "max");
  await writeFile(join(root, "cpu.max"), "50000 100000");
  await writeFile(join(root, "cpuset.cpus.effective"), "0-3");

  const snapshot = await readContainerResourceSnapshot({ root, platform: "linux" });
  assert.equal(snapshot.cgroupVersion, 2);
  assert.equal(snapshot.memory.limitBytes, 268435456);
  assert.equal(snapshot.cpu.quotaCpus, 0.5);
});

test("cgroup v1 unlimited sentinel is treated as no memory limit", async () => {
  const root = await makeTemp();
  await mkdir(join(root, "memory"), { recursive: true });
  await mkdir(join(root, "cpu"), { recursive: true });
  await mkdir(join(root, "cpuset"), { recursive: true });
  await writeFile(join(root, "memory/memory.usage_in_bytes"), "1000");
  await writeFile(join(root, "memory/memory.limit_in_bytes"), String(2 ** 62));
  await writeFile(join(root, "cpu/cpu.cfs_quota_us"), "-1");
  await writeFile(join(root, "cpu/cpu.cfs_period_us"), "100000");
  await writeFile(join(root, "cpuset/cpuset.cpus"), "0-1");

  const snapshot = await readContainerResourceSnapshot({ root, platform: "linux" });
  assert.equal(snapshot.cgroupVersion, 1);
  assert.equal(snapshot.memory.limitBytes, null);
  assert.equal(snapshot.cpu.quotaCpus, null);
  assert.equal(snapshot.cpu.cpusetCpus, 2);
});

test("non-linux falls back without detecting cgroups", async () => {
  const snapshot = await readContainerResourceSnapshot({ root: await makeTemp(), platform: "darwin" });
  assert.equal(snapshot.detected, false);
  assert.equal(snapshot.cgroupVersion, null);
});

test("v2 working set leaves out inactive_file", async (t) => {
  const { memory } = await read(await fixture(t, fullOfCache));

  assert.equal(memory.currentBytes, 500 * MiB);
  assert.equal(memory.workingSetBytes, 120 * MiB);
  assert.equal(memory.usageRatio, 0.234375);
});

test("v1 working set leaves out total_inactive_file", async (t) => {
  const { memory, cgroupVersion } = await read(await fixture(t, {
    "memory/memory.usage_in_bytes": 500 * MiB,
    "memory/memory.limit_in_bytes": 512 * MiB,
    "memory/memory.stat": `inactive_file 1\ntotal_inactive_file ${380 * MiB}`,
  }));

  assert.equal(cgroupVersion, 1);
  assert.equal(memory.currentBytes, 500 * MiB);
  assert.equal(memory.workingSetBytes, 120 * MiB);
  assert.equal(memory.usageRatio, 0.234375);
});

test("without memory.stat the working set is the usage", async (t) => {
  const limited = { "memory.current": 300, "memory.max": 400 };
  const workingSet = async (files) => (await read(await fixture(t, files))).memory.workingSetBytes;

  assert.equal(await workingSet(limited), 300);
  assert.equal(await workingSet({ ...limited, "memory.stat": "anon 1" }), 300);
  assert.equal(await workingSet({ ...limited, "memory.stat": "inactive_file x" }), 300);
  assert.equal(await workingSet({ ...limited, "memory.stat": "inactive_file 0" }), 300);
  // The two files are read at different times.
  assert.equal(await workingSet({ ...limited, "memory.stat": "inactive_file 301" }), 0);
  assert.equal(await workingSet({ "memory.max": 400, "memory.stat": "inactive_file 1" }), null);
});

test("a cpuset with every CPU is no limit", async (t) => {
  for (const files of [
    { "cpuset.cpus.effective": allCpus, "cpu.max": "max 100000", "memory.current": 5, "memory.max": "max" },
    { "cpuset/cpuset.cpus": allCpus, "cpu/cpu.cfs_quota_us": -1 },
  ]) {
    const snapshot = await read(await fixture(t, files));

    assert.equal(snapshot.detected, true);
    assert.equal(snapshot.cpu.cpusetCpus, hostCpus);
    assert.equal(snapshot.cpu.isLimited, false);
    assert.equal(snapshot.memory.isLimited, false);
    assert.equal(snapshot.confidence, "medium");
    assert.equal(snapshot.isContainerLikely, null);
  }
});

test("a smaller cpuset or a quota is a limit", async (t) => {
  const limited = async (files) => {
    const snapshot = await read(await fixture(t, files));
    assert.equal(snapshot.cpu.isLimited, true);
    assert.equal(snapshot.confidence, "high");
    assert.equal(snapshot.isContainerLikely, true);

    return snapshot.cpu;
  };

  if (hostCpus > 1) {
    assert.equal((await limited({ "cpuset.cpus.effective": "0" })).effectiveCpuCount, 1);
    assert.equal((await limited({ "cpuset/cpuset.cpus": "0" })).effectiveCpuCount, 1);
  }

  assert.equal((await limited({ "cpu.max": "50000 100000", "cpuset.cpus.effective": allCpus })).quotaCpus, 0.5);
  const v1 = await limited({ "cpu/cpu.cfs_quota_us": 50000, "cpu/cpu.cfs_period_us": 100000 });
  assert.equal(v1.quotaCpus, 0.5);
  assert.equal(v1.effectiveCpuCount, 0.5);
});

test("without a limit in the files the process gives it", async (t) => {
  let limit = GiB;
  stub(t, process, { memoryUsage: () => usage, constrainedMemory: () => limit });
  stub(t, os, { totalmem: () => 8 * GiB });
  const root = await fixture(t, { "memory.current": 11 * GiB, "memory.max": "max" });

  const own = await read(root, { processLimit: true });
  assert.equal(own.memory.limitBytes, GiB);
  assert.equal(own.memory.isLimited, true);
  assert.equal(own.memory.source, "process");
  assert.equal(own.memory.workingSetBytes, usage.rss);
  assert.equal(own.memory.usageRatio, 0.25);
  assert.equal(own.memory.currentBytes, 11 * GiB);
  assert.equal(own.confidence, "medium");
  assert.equal(own.isContainerLikely, true);

  // Another folder describes another group, so the process is asked only on request.
  assert.equal((await read(root)).memory.limitBytes, null);

  // Without any file the process still knows its limit.
  const bare = await read(await fixture(t, {}), { processLimit: true });
  assert.equal(bare.detected, false);
  assert.equal(bare.memory.limitBytes, GiB);
  assert.equal(bare.memory.source, "process");

  // A limit in the files wins.
  const files = await read(await fixture(t, fullOfCache), { processLimit: true });
  assert.equal(files.memory.limitBytes, 512 * MiB);
  assert.equal(files.memory.source, "cgroup-v2");

  // Values that mean "no limit".
  for (const value of [2 ** 64, 9 * GiB, 0, undefined]) {
    limit = value;
    const none = await read(root, { processLimit: true });
    assert.equal(none.memory.limitBytes, null, `limit ${value}`);
    assert.equal(none.memory.isLimited, false);
    assert.equal(none.memory.source, "cgroup-v2");
    assert.equal(none.isContainerLikely, null);
  }
});

test("on Bun a process limit equal to the memory of the host is no limit", async (t) => {
  stub(t, process, { memoryUsage: () => usage, constrainedMemory: () => 8 * GiB });
  stub(t, os, { totalmem: () => 8 * GiB });
  const root = await fixture(t, { "memory.current": GiB, "memory.max": "max" });

  assert.equal((await read(root, { processLimit: true })).memory.limitBytes, 8 * GiB);

  stub(t, globalThis, { Bun: { version: "1.4.5" } });
  const { memory, isContainerLikely } = await read(root, { processLimit: true });
  assert.equal(memory.limitBytes, null);
  assert.equal(memory.source, "cgroup-v2");
  assert.equal(isContainerLikely, null);
});

test("without a root option the process is asked by default", async (t) => {
  // The host is this small so that no limit in the files of this machine can be the lower one.
  stub(t, process, { memoryUsage: () => usage, constrainedMemory: () => 4096 });
  stub(t, os, { totalmem: () => 8192 });

  const { memory } = await readContainerResourceSnapshot({ platform: "linux" });
  assert.equal(memory.limitBytes, 4096);
  assert.equal(memory.source, "process");

  const files = await readContainerResourceSnapshot({ platform: "linux", processLimit: false });
  assert.equal(files.memory.limitBytes, null);
});

test("a limit in the files above the memory of the host is no limit", async (t) => {
  let limit = 0;
  stub(t, process, { memoryUsage: () => usage, constrainedMemory: () => limit });
  stub(t, os, { totalmem: () => 8 * GiB });

  for (const files of [
    { "memory.current": GiB, "memory.max": 9 * GiB },
    { "memory/memory.usage_in_bytes": GiB, "memory/memory.limit_in_bytes": 9 * GiB },
  ]) {
    const root = await fixture(t, files);
    limit = 0;
    const none = await read(root, { processLimit: true });
    assert.equal(none.memory.limitBytes, null);
    assert.equal(none.memory.isLimited, false);
    assert.equal(none.memory.usageRatio, null);
    assert.equal(none.memory.workingSetBytes, GiB);
    assert.equal(none.confidence, "medium");
    assert.equal(none.isContainerLikely, null);

    // It does not hide a smaller limit of the process.
    limit = GiB;
    const own = await read(root, { processLimit: true });
    assert.equal(own.memory.limitBytes, GiB);
    assert.equal(own.memory.source, "process");
  }

  const equal = await read(await fixture(t, { "memory.current": GiB, "memory.max": 8 * GiB }));
  assert.equal(equal.memory.limitBytes, 8 * GiB);
  assert.equal(equal.memory.usageRatio, 0.125);
});

test("an unreadable file is a warning, also for root", async (t) => {
  const root = await fixture(t, { "memory.current": 5, "memory.max": 10 });
  denyRead(t, join(root, "memory.max"));

  assert.deepEqual((await read(root)).warnings, [`permission-denied:${join(root, "memory.max")}`]);
});

test("a file without permission is a warning", async (t) => {
  if (process.getuid?.() === 0) return t.skip("root reads every file");
  const root = await fixture(t, { "memory.current": 5, "memory.max": 10 });
  await chmod(join(root, "memory.max"), 0o000);

  assert.deepEqual((await read(root)).warnings, [`permission-denied:${join(root, "memory.max")}`]);
});

test("parseCpuList refuses bad input", () => {
  for (const value of ["3-1", "a", "", "1-b", ",", null]) {
    assert.equal(parseCpuList(value), null, `list ${value}`);
  }
});

async function makeTemp() {
  const path = join(os.tmpdir(), `healthcheck-${Date.now()}-${Math.random()}`);
  await mkdir(path, { recursive: true });
  return path;
}
