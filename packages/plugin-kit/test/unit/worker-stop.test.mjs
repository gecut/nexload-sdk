import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test, { afterEach } from "node:test";

import { createWorkerLoop, withDeadline } from "../../dist/api/index.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const timers = () => process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;

/** A promise with its `open()`, to hold a pass until the test lets it go. */
function gate() {
  let open;
  const opened = new Promise((resolve) => {
    open = resolve;
  });

  return { opened, open };
}

function fakeLog() {
  const entries = [];
  const record = (level) => (fields, message) => entries.push({ level, fields, message });

  return { entries, debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error") };
}

const cleanups = [];

// A failed assertion must not leave a schedule behind that keeps the test process alive.
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function loop(pass, overrides = {}) {
  const log = fakeLog();
  const { events, ...rest } = overrides;
  const worker = createWorkerLoop({
    intervalMs: 5,
    pass,
    log,
    events: { started: "demo.worker.started", stopped: "demo.worker.stopped", slow: "demo.worker.pass_slow", stopTimedOut: "demo.worker.stop_timed_out", ...events },
    label: "Demo worker",
    ...rest,
  });

  cleanups.push(() => void worker.stop({ timeoutMs: 0 }).catch(() => {}));

  return { worker, log };
}

/** A loop whose pass has started and ends only when the test calls `open()`. */
async function heldLoop(overrides) {
  const held = gate();
  const entered = gate();
  const seen = { passes: 0 };
  const made = loop(async (shouldStop, signal) => {
    seen.passes += 1;
    Object.assign(seen, { shouldStop, signal });
    entered.open();
    await held.opened;
  }, overrides);
  const running = made.worker.tick();

  cleanups.push(held.open);
  await entered.opened;

  return { ...made, seen, running, open: held.open };
}

const eventsOf = (log) => log.entries.map((entry) => entry.fields.event);

async function elapsed(work) {
  const from = performance.now();

  await work();

  return performance.now() - from;
}

test("stop resolves at its limit when the pass never settles", async () => {
  const { worker, log, seen } = await heldLoop();
  const took = await elapsed(() => worker.stop({ timeoutMs: 50 }));

  assert.ok(took >= 40 && took < 500, `took ${took} ms`);
  assert.equal(log.entries.length, 1);

  const [entry] = log.entries;

  assert.equal(entry.level, "warn");
  assert.equal(entry.message, "Demo worker stopped waiting for its running pass");
  assert.deepEqual(entry.fields, { event: "demo.worker.stop_timed_out", waitedMs: entry.fields.waitedMs, outcome: "failure" });
  assert.ok(Number.isInteger(entry.fields.waitedMs) && entry.fields.waitedMs >= 40);
  assert.equal(seen.signal.aborted, true);
  assert.equal(seen.signal.reason.name, "AbortError");
  assert.equal(worker.status().state, "stopping");
  assert.notEqual(worker.status().runningSince, null);
});

test("a pass that ends after the limit starts nothing and logs no second closing line", async () => {
  const { worker, log, seen, running, open } = await heldLoop();

  worker.start();
  await worker.stop({ timeoutMs: 10 });
  open();
  await running;
  await sleep(30);
  await worker.stop();

  assert.equal(seen.passes, 1);
  assert.equal(worker.status().state, "stopped");
  assert.deepEqual(eventsOf(log), ["demo.worker.started", "demo.worker.stop_timed_out"]);
});

test("a pass that ends with the reason of its signal is a failure without an error line", async () => {
  const wrappers = { "no wrapper": undefined, "a wrapper": (pass) => pass() };

  for (const [name, runPass] of Object.entries(wrappers)) {
    const entered = gate();
    const { worker, log } = loop(
      (_shouldStop, signal) =>
        withDeadline(
          60_000,
          () => {
            entered.open();

            return new Promise(() => {});
          },
          () => new Error("timeout"),
          { signal },
        ),
      { runPass },
    );
    const running = worker.tick();

    await entered.opened;
    await worker.stop({ timeoutMs: 10 });
    await running;

    // The warning of `stop()` already told it.
    assert.deepEqual(eventsOf(log), ["demo.worker.stop_timed_out"], name);
    assert.equal(worker.status().lastPass.outcome, "failure", name);
  }
});

test("a pass that fails for another reason after the limit is logged", async () => {
  const held = gate();
  const entered = gate();
  const { worker, log } = loop(async () => {
    entered.open();
    await held.opened;
    throw new Error("the CMS is down");
  });
  const running = worker.tick();

  await entered.opened;
  await worker.stop({ timeoutMs: 10 });
  held.open();
  await running;
  assert.deepEqual(eventsOf(log), ["demo.worker.stop_timed_out", "worker.pass_failed"]);
});

test("the pass signal stays quiet while stop still waits", async () => {
  let signal;
  const { worker, log } = loop(async (_shouldStop, given) => {
    signal = given;
    await sleep(30);
  });

  void worker.tick();
  await sleep(5);
  await worker.stop({ timeoutMs: 1_000 });

  assert.equal(signal.aborted, false);
  assert.deepEqual(eventsOf(log), ["demo.worker.stopped"]);
});

test("a limit of 0 does not wait", async () => {
  const { worker, log, seen } = await heldLoop();
  const took = await elapsed(() => worker.stop({ timeoutMs: 0 }));

  assert.ok(took < 40, `took ${took} ms`);
  assert.equal(seen.signal.aborted, true);
  assert.deepEqual(eventsOf(log), ["demo.worker.stop_timed_out"]);
});

test("a limit of 0 without a running pass is a normal stop", async () => {
  const idle = loop(async () => {});

  idle.worker.start();
  await idle.worker.stop({ timeoutMs: 0 });
  assert.deepEqual(eventsOf(idle.log), ["demo.worker.started", "demo.worker.stopped"]);

  // The pass of this tick has not begun yet, so it never does.
  let passes = 0;
  const pending = loop(async () => {
    passes += 1;
  });
  const ticking = pending.worker.tick();

  await pending.worker.stop({ timeoutMs: 0 });
  assert.deepEqual(eventsOf(pending.log), ["demo.worker.stopped"]);
  assert.equal(pending.worker.status().state, "stopped");
  await ticking;
  assert.equal(passes, 0);
});

test("a limit above what a timer can hold waits for the pass", async () => {
  for (const timeoutMs of [Number.POSITIVE_INFINITY, 2 ** 31]) {
    const { worker, log, seen, open } = await heldLoop();
    let resolved = false;
    const stopping = worker.stop({ timeoutMs }).then(() => {
      resolved = true;
    });

    await sleep(20);
    assert.equal(resolved, false, `timeoutMs: ${timeoutMs}`);
    open();
    await stopping;
    assert.equal(seen.signal.aborted, false);
    assert.deepEqual(eventsOf(log), ["demo.worker.stopped"]);
  }
});

test("a signal ends the wait", async () => {
  const later = await heldLoop();
  const controller = new AbortController();

  setTimeout(() => controller.abort(), 20);
  const took = await elapsed(() => later.worker.stop({ signal: controller.signal }));

  assert.ok(took >= 10 && took < 500, `took ${took} ms`);
  assert.equal(later.seen.signal.aborted, true);
  assert.deepEqual(eventsOf(later.log), ["demo.worker.stop_timed_out"]);

  const already = await heldLoop();

  await already.worker.stop({ timeoutMs: 60_000, signal: AbortSignal.abort() });
  assert.equal(already.seen.signal.aborted, true);
  assert.deepEqual(eventsOf(already.log), ["demo.worker.stop_timed_out"]);
});

test("two stop calls at once both wait and log once", async () => {
  const { worker, log, open } = await heldLoop();
  let resolved = 0;
  const stops = [worker.stop(), worker.stop({ timeoutMs: 60_000 })].map((stopping) => stopping.then(() => (resolved += 1)));

  await sleep(20);
  assert.equal(resolved, 0);
  open();
  await Promise.all(stops);
  assert.deepEqual(eventsOf(log), ["demo.worker.stopped"]);
});

test("a second stop with a shorter limit returns first", async () => {
  const { worker, log, open } = await heldLoop();
  let firstResolved = false;
  const first = worker.stop().then(() => {
    firstResolved = true;
  });

  await worker.stop({ timeoutMs: 20 });
  assert.equal(firstResolved, false);
  open();
  await first;
  assert.deepEqual(eventsOf(log), ["demo.worker.stop_timed_out"]);
});

test("a pass that stops its own loop does not hang", async () => {
  let passes = 0;
  const { worker, log } = loop(async () => {
    passes += 1;
    await worker.stop({ timeoutMs: 20 });
  });

  worker.start();
  await worker.tick();
  await sleep(20);

  assert.equal(passes, 1);
  assert.equal(worker.status().state, "stopped");
  assert.deepEqual(eventsOf(log), ["demo.worker.started", "demo.worker.stop_timed_out"]);
});

test("stop drops a queued pass", async () => {
  const { worker, seen, running, open } = await heldLoop();
  const queued = worker.tick();
  const stopping = worker.stop();

  open();
  await Promise.all([running, queued, stopping]);
  assert.equal(seen.passes, 1);
});

test("a wrong timeoutMs still stops the schedule", async () => {
  for (const timeoutMs of [Number.NaN, -1, "20"]) {
    let passes = 0;
    const { worker } = loop(async () => {
      passes += 1;
    });

    worker.start();
    await assert.rejects(worker.stop({ timeoutMs }), { name: "RangeError", message: /timeoutMs/ }, `timeoutMs: ${timeoutMs}`);
    await sleep(30);
    assert.equal(passes, 0);
  }
});

test("two loops stopped together share one limit and start no new call", async () => {
  const loops = [await heldLoop(), await heldLoop()];
  let stopping;
  const took = await elapsed(async () => {
    stopping = loops.map(({ worker }) => worker.stop({ timeoutMs: 300 }));
    // Both know it before the first wait, so neither starts a provider call while the other one ends.
    assert.deepEqual(
      loops.map(({ seen }) => seen.shouldStop()),
      [true, true],
    );
    await Promise.all(stopping);
  });

  // One after the other would take 600 ms.
  assert.ok(took < 550, `took ${took} ms`);
  for (const { log } of loops) assert.deepEqual(eventsOf(log), ["demo.worker.stop_timed_out"]);
});

test("a slow pass warns once", async () => {
  const { worker, log } = loop(() => sleep(80), { slowAfterMs: 20 });

  await worker.tick();

  assert.deepEqual(log.entries, [{ level: "warn", fields: { event: "demo.worker.pass_slow", limitMs: 20, outcome: "failure" }, message: "Demo worker pass is slow" }]);
});

test("a pass that ends in time gives no slow warning", async () => {
  const before = timers();
  const { worker, log } = loop(async () => {}, { slowAfterMs: 20 });

  await worker.tick();
  assert.equal(timers(), before);
  await sleep(40);
  assert.deepEqual(log.entries, []);
});

test("a slowAfterMs that a timer cannot hold is refused", () => {
  for (const slowAfterMs of [Number.NaN, 0, -1, 2 ** 31]) {
    assert.throws(() => loop(async () => {}, { slowAfterMs }), { name: "RangeError", message: /slowAfterMs/ }, `slowAfterMs: ${slowAfterMs}`);
  }
});

test("the event names have defaults", async () => {
  const { worker, log } = await heldLoop({ slowAfterMs: 10, events: { slow: undefined, stopTimedOut: undefined } });

  await sleep(30);
  await worker.stop({ timeoutMs: 0 });
  assert.deepEqual(eventsOf(log), ["worker.pass_slow", "worker.stop_timed_out"]);
});

test("a throwing logger does not break a slow pass or a stop at its limit", async () => {
  const fail = () => {
    throw new Error("log destination is gone");
  };
  const { worker, seen } = await heldLoop({ slowAfterMs: 5, log: { debug: fail, info: fail, warn: fail, error: fail } });

  await sleep(20);
  await worker.stop({ timeoutMs: 10 });
  assert.equal(seen.signal.aborted, true);
});

test("stop leaves no timer and no listener", async () => {
  const before = timers();
  const { signal } = new AbortController();
  const drained = await heldLoop({ intervalMs: 60_000, slowAfterMs: 60_000 });

  drained.worker.start();

  const stopping = drained.worker.stop({ timeoutMs: 60_000, signal });

  assert.equal(getEventListeners(signal, "abort").length, 1);
  drained.open();
  await stopping;
  assert.equal(timers(), before);
  assert.equal(getEventListeners(signal, "abort").length, 0);

  const abandoned = await heldLoop({ intervalMs: 60_000, slowAfterMs: 60_000 });

  abandoned.worker.start();
  await abandoned.worker.stop({ timeoutMs: 20, signal });
  assert.equal(timers(), before);
  assert.equal(getEventListeners(signal, "abort").length, 0);
});
