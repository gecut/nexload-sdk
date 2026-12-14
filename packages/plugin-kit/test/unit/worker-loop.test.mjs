import assert from "node:assert/strict";
import test from "node:test";

import { createWorkerLoop } from "../../dist/api/index.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeLog() {
  const entries = [];
  const record = (level) => (fields, message) => entries.push({ level, fields, message });

  return { entries, debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error") };
}

function loop(pass, overrides = {}) {
  const log = fakeLog();
  const worker = createWorkerLoop({
    intervalMs: 5,
    pass,
    log,
    events: { started: "demo.worker.started", stopped: "demo.worker.stopped" },
    startedFields: { intervalMs: 5 },
    label: "Demo worker",
    ...overrides,
  });

  return { worker, log };
}

test("start runs passes on the interval and logs the started event with its fields", async () => {
  let passes = 0;
  const { worker, log } = loop(async () => {
    passes += 1;
  });

  worker.start();
  await sleep(60);
  await worker.stop();

  assert.ok(passes >= 3, `expected several passes, got ${passes}`);
  assert.deepEqual(log.entries.find((entry) => entry.fields.event === "demo.worker.started"), { level: "info", fields: { event: "demo.worker.started", intervalMs: 5 }, message: "Demo worker started" });
  assert.equal(log.entries.filter((entry) => entry.fields.event === "demo.worker.stopped").length, 1);
});

test("start twice schedules one loop and logs one started event", async () => {
  const { worker, log } = loop(async () => {});

  worker.start();
  worker.start();
  await worker.stop();

  assert.equal(log.entries.filter((entry) => entry.fields.event === "demo.worker.started").length, 1);
});

test("tick queues behind a running pass and never overlaps it", async () => {
  let active = 0;
  let peak = 0;
  let passes = 0;
  const { worker } = loop(async () => {
    active += 1;
    peak = Math.max(peak, active);
    passes += 1;
    await sleep(20);
    active -= 1;
  });

  worker.start();
  await sleep(10);
  await Promise.all([worker.tick(), worker.tick()]);
  await worker.stop();

  assert.equal(peak, 1);
  assert.ok(passes >= 3);
});

test("a throwing pass is logged and the next pass still runs", async () => {
  let passes = 0;
  const { worker, log } = loop(async () => {
    passes += 1;
    if (passes === 1) throw new Error("boom");
  });

  await worker.tick();
  await worker.tick();

  assert.equal(passes, 2);
  const failure = log.entries.find((entry) => entry.level === "error");

  assert.ok(failure);
  assert.equal(failure.fields.err.message, "boom");
  assert.equal(failure.fields.outcome, "failure");
});

test("a throwing scheduled pass does not stop the schedule", async () => {
  let passes = 0;
  const { worker } = loop(async () => {
    passes += 1;
    throw new Error("boom");
  });

  worker.start();
  await sleep(60);
  await worker.stop();

  assert.ok(passes >= 3, `expected the schedule to survive, got ${passes}`);
});

test("stop before start leaves no timer and no pass", async () => {
  let passes = 0;
  const { worker } = loop(async () => {
    passes += 1;
  });

  await worker.stop();
  await sleep(30);

  assert.equal(passes, 0);
});

test("start after stop does nothing", async () => {
  let passes = 0;
  const { worker, log } = loop(async () => {
    passes += 1;
  });

  await worker.stop();
  worker.start();
  await sleep(30);
  await worker.tick();

  assert.equal(passes, 0);
  assert.equal(log.entries.some((entry) => entry.fields.event === "demo.worker.started"), false);
});

test("shouldStop is false during a pass until stop was called, then true", async () => {
  const seen = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let entered;
  const inside = new Promise((resolve) => {
    entered = resolve;
  });
  const { worker } = loop(async (shouldStop) => {
    seen.push(shouldStop());
    entered();
    await gate;
    seen.push(shouldStop());
  });

  const ticking = worker.tick();

  await inside;
  const stopping = worker.stop();

  release();
  await Promise.all([ticking, stopping]);

  assert.deepEqual(seen, [false, true]);
});

test("stop waits for the running pass", async () => {
  let finished = false;
  const { worker } = loop(async () => {
    await sleep(30);
    finished = true;
  });

  const ticking = worker.tick();

  await sleep(5);
  await worker.stop();

  assert.equal(finished, true);
  await ticking;
});
