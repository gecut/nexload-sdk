import assert from "node:assert/strict";
import process from "node:process";
import { test } from "node:test";

import { createHealthManager } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";

import { startChild, temporaryDirectory } from "./fixture/run.mjs";

test("repeated work leaves no listener, timer, socket or memory behind", async (t) => {
  const child = startChild("process.mjs", { args: ["--scenario=growth", `--directory=${await temporaryDirectory(t)}`], commandArgs: ["--expose-gc"], limitMs: 90_000 });
  const { code, signal } = await child.ended;

  assert.deepEqual({ code, signal }, { code: 0, signal: null }, child.output());

  const samples = child.linesOf("sample");
  const [first, ...rest] = samples;
  const last = rest.at(-1);

  t.diagnostic(`heap ${samples.map(({ heapUsed }) => (heapUsed / 1e6).toFixed(2)).join(" ")} MB, objects ${samples.map(({ objects }) => objects).join(" ")}, timers ${last.timers}, sockets ${last.sockets}`);
  assert.equal(samples.length, 6);
  for (const sample of samples) {
    assert.equal(sample.abortListeners, 0);
    assert.deepEqual(sample.signalListeners, first.signalListeners);
    assert.ok(sample.timers <= first.timers, `timers ${sample.timers}`);
    assert.ok(sample.sockets <= first.sockets + 2, `sockets ${sample.sockets}`);
    assert.deepEqual(sample.health, { payload: "ok", shutdown: "ok", web: "ok" });
  }
  // 200 rounds: less than two objects and 5 KB for each one.
  assert.ok(last.objects - first.objects < 400, `objects ${last.objects - first.objects}`);
  assert.ok(last.heapUsed - first.heapUsed < 1_000_000, `heap ${last.heapUsed - first.heapUsed}`);
  assert.deepEqual([last.sent, last.callbacks, last.problems], [480, 240, 0]);
});

test("many managers leave one listener for each signal", () => {
  const before = process.listenerCount("SIGTERM");
  const managers = Array.from({ length: 50 }, () => createHealthManager({ service: { name: "lifecycle" }, runtime: nodeRuntimeAdapter(), shutdownSignals: ["SIGTERM"] }));

  assert.equal(process.listenerCount("SIGTERM"), before + 1);
  for (const manager of managers) manager.dispose();
  assert.equal(process.listenerCount("SIGTERM"), before);
});
