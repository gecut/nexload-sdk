import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { createWorkerLoop } from "../../dist/api/index.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `done` returns true, at most `limitMs`. The assertion after it tells what was missing. */
async function until(done, limitMs = 500) {
  const end = performance.now() + limitMs;

  while (!done() && performance.now() < end) await sleep(2);
}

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

const workers = [];

// A failed assertion must not leave a schedule behind that keeps the test process alive.
afterEach(() => {
  for (const worker of workers.splice(0)) void worker.stop().catch(() => {});
});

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

  workers.push(worker);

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
  // Calls made during one pass share the next one, so two rounds give two more passes.
  await Promise.all([worker.tick(), worker.tick()]);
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

test("a throwing logger does not end the schedule, tick or stop", async (t) => {
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  const fail = () => {
    throw new Error("log destination is gone");
  };
  let passes = 0;
  const { worker } = loop(
    async () => {
      passes += 1;
      throw new Error("boom");
    },
    { log: { debug: fail, info: fail, warn: fail, error: fail } },
  );

  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));

  worker.start();
  await sleep(80);
  assert.ok(passes >= 5, `expected the schedule to survive, got ${passes}`);

  const before = passes;

  await worker.tick();
  assert.ok(passes > before);
  await worker.stop();
  await sleep(10);
  assert.deepEqual(unhandled, []);
});

test("50 tick calls during one pass run one more pass", async () => {
  const first = gate();
  let passes = 0;
  let ended = 0;
  const { worker } = loop(async () => {
    passes += 1;
    if (passes === 1) await first.opened;
    else await sleep(10);
    ended += 1;
  });
  const running = worker.tick();

  await until(() => passes === 1);

  const endedAtResolve = [];
  const ticks = Array.from({ length: 50 }, () => worker.tick().then(() => endedAtResolve.push(ended)));

  first.open();
  await Promise.all([running, ...ticks]);

  assert.equal(passes, 2);
  assert.deepEqual(endedAtResolve, Array.from({ length: 50 }, () => 2));

  // The queue is empty again: a later call runs a pass of its own.
  await worker.tick();
  assert.equal(passes, 3);
});

test("a tick between the end of a pass and the start of the queued one overlaps nothing", async () => {
  let active = 0;
  let peak = 0;
  let passes = 0;
  const { worker } = loop(async () => {
    active += 1;
    peak = Math.max(peak, active);
    passes += 1;
    await sleep(5);
    active -= 1;
  });
  const first = worker.tick();
  // Registered before the queued pass is, so it runs at the moment the first pass has ended.
  const between = first.then(() => worker.tick());

  await Promise.all([first, worker.tick(), between]);

  assert.equal(peak, 1);
  assert.equal(passes, 2);
});

test("a full pass is followed at once by the next", async () => {
  let passes = 0;
  const { worker } = loop(
    async () => {
      passes += 1;

      return { more: passes < 5 };
    },
    { intervalMs: 60_000 },
  );

  worker.start();
  await worker.tick();
  await until(() => passes >= 5);
  assert.equal(passes, 5);
  await sleep(50);
  assert.equal(passes, 5);
  await worker.stop();
});

test("start during a pass of a tick schedules the passes after it", async () => {
  const held = gate();
  let passes = 0;
  const { worker } = loop(async () => {
    passes += 1;
    if (passes === 1) await held.opened;
  });
  const running = worker.tick();

  await until(() => passes === 1);
  worker.start();
  // Longer than the interval: the schedule waits for the end of the running pass.
  await sleep(30);
  assert.equal(passes, 1);

  held.open();
  await running;
  await until(() => passes >= 3);
  assert.ok(passes >= 3, `expected scheduled passes, got ${passes}`);
  await worker.stop();
});

test("a failed pass waits the interval whatever it says about more work", async () => {
  const failing = {
    reported: async () => ({ more: true, outcome: "failure" }),
    thrown: async () => {
      throw new Error("boom");
    },
  };

  for (const [name, result] of Object.entries(failing)) {
    let passes = 0;
    const { worker } = loop(
      () => {
        passes += 1;

        return result();
      },
      { intervalMs: 60_000 },
    );

    worker.start();
    await worker.tick();
    await sleep(50);
    assert.equal(passes, 1, name);
    assert.equal(worker.status().lastPass.outcome, "failure", name);
    await worker.stop();
  }
});

test("a full pass is not followed by another once stop was called", async () => {
  let passes = 0;
  const { worker } = loop(async () => {
    passes += 1;
    await sleep(10);

    return { more: true };
  });

  worker.start();
  await until(() => passes >= 2);
  await worker.stop();

  const atStop = passes;

  await sleep(30);
  assert.equal(passes, atStop);
});

test("tick without start runs one pass", async () => {
  let passes = 0;
  const { worker } = loop(async () => {
    passes += 1;

    return { more: true };
  });

  await worker.tick();
  await sleep(30);

  assert.equal(passes, 1);
  assert.equal(worker.status().state, "idle");
  assert.equal(worker.status().lastPass.more, true);
});

test("a tick restarts the interval", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });

  let passes = 0;
  const { worker } = loop(
    async () => {
      passes += 1;
    },
    { intervalMs: 1_000 },
  );

  worker.start();
  t.mock.timers.tick(900);
  await worker.tick();
  assert.equal(passes, 1);

  t.mock.timers.tick(999);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(passes, 1);

  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(passes, 2);
  await worker.stop();
});

test("status tells the state, the running pass and the last result", async () => {
  const held = gate();
  let passes = 0;
  const { worker } = loop(
    async () => {
      passes += 1;
      if (passes === 1) await held.opened;
      else throw new Error("quotes a secret");
    },
    { intervalMs: 60_000 },
  );

  assert.deepEqual(worker.status(), { state: "idle", runningSince: null, lastPass: null });

  worker.start();

  const first = worker.tick();

  await until(() => passes === 1);

  const during = worker.status();

  assert.equal(during.state, "started");
  assert.equal(new Date(during.runningSince).toISOString(), during.runningSince);
  assert.equal(during.lastPass, null);

  held.open();
  await first;

  const succeeded = worker.status();

  assert.equal(succeeded.runningSince, null);
  assert.deepEqual(succeeded.lastPass, { startedAt: during.runningSince, durationMs: succeeded.lastPass.durationMs, outcome: "success", more: false });
  assert.ok(Number.isInteger(succeeded.lastPass.durationMs));

  await worker.tick();

  const failed = worker.status();

  assert.equal(failed.lastPass.outcome, "failure");
  assert.doesNotMatch(JSON.stringify(failed), /quotes a secret/);

  failed.state = "stopped";
  failed.lastPass.outcome = "success";
  assert.equal(worker.status().state, "started");
  assert.equal(worker.status().lastPass.outcome, "failure");

  await worker.stop();
  assert.equal(worker.status().state, "stopped");
});

test("status says stopping while stop waits for the running pass", async () => {
  const held = gate();
  let inside = false;
  const { worker } = loop(async () => {
    inside = true;
    await held.opened;
  });
  const running = worker.tick();

  await until(() => inside);

  const stopping = worker.stop();

  assert.equal(worker.status().state, "stopping");
  assert.notEqual(worker.status().runningSince, null);

  held.open();
  await Promise.all([running, stopping]);
  assert.equal(worker.status().state, "stopped");
  assert.equal(worker.status().runningSince, null);
});

test("durationMs is not negative when the clock steps back", async (t) => {
  const real = Date.now();
  let now = real;

  t.mock.method(Date, "now", () => now);

  const { worker, log } = loop(async () => {
    now = real - 60_000;
    throw new Error("boom");
  });

  await worker.tick();

  assert.ok(log.entries.find((entry) => entry.level === "error").fields.durationMs >= 0);
  assert.ok(worker.status().lastPass.durationMs >= 0);
});

test("an interval that a timer cannot hold is refused", () => {
  for (const intervalMs of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY, 2 ** 31]) {
    assert.throws(() => loop(async () => {}, { intervalMs }), { name: "RangeError", message: /intervalMs/ }, `intervalMs: ${intervalMs}`);
  }
});
