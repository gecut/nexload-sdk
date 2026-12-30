import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { execFile, spawnSync } from "node:child_process";
import test, { afterEach } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { getLogContext, traceHeaders, withLogContext } from "@nexload-sdk/logger";

import { createWorkerLoop } from "../../dist/api/index.js";

const NEW_ID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `done` returns true, at most `limitMs`. The assertion after it tells what was missing. */
async function until(done, limitMs = 1_000) {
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

/** A log that also keeps the log context each line was written in. */
function fakeLog() {
  const entries = [];
  const record = (level) => (fields, message) => entries.push({ level, fields, message, context: getLogContext() });

  return { entries, debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error") };
}

const cleanups = [];

// A failed assertion must not leave a schedule behind that keeps the test process alive.
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function loop(pass, overrides = {}) {
  const log = fakeLog();
  const worker = createWorkerLoop({
    intervalMs: 5,
    pass,
    log,
    events: { started: "demo.worker.started", stopped: "demo.worker.stopped", failed: "demo.worker.failed" },
    label: "Demo worker",
    ...overrides,
  });

  cleanups.push(() => void worker.stop({ timeoutMs: 0 }).catch(() => {}));

  return { worker, log };
}

const failures = (log) => log.entries.filter((entry) => entry.level === "error");

/** Collects the unhandled rejections of `work`. Node reports them once the microtasks are done, so it waits a little. */
async function unhandledDuring(work) {
  const seen = [];
  const listener = (reason) => seen.push(reason);

  process.on("unhandledRejection", listener);
  try {
    await work();
    await sleep(10);
  } finally {
    process.off("unhandledRejection", listener);
  }

  return seen;
}

test("scheduled passes do not carry the bindings of the caller of start", async () => {
  const request = new AsyncLocalStorage();
  const seen = [];
  const { worker } = loop(async () => {
    seen.push({ ...getLogContext(), request: request.getStore() });
    // What a pass leaves behind in its own context does not reach the next one either.
    request.enterWith("left behind");
  });

  request.run("first request", () => withLogContext({ traceId: "first-request", customerId: 42 }, () => worker.start()));
  await until(() => seen.length >= 3);
  await worker.stop();

  assert.ok(seen.length >= 3, `got ${seen.length} passes`);
  for (const context of seen) {
    assert.deepEqual(context, { traceId: context.traceId, request: undefined });
    assert.match(context.traceId, NEW_ID);
  }
  assert.equal(new Set(seen.map(({ traceId }) => traceId)).size, seen.length);
});

test("the schedule after a tick does not carry the bindings of its caller", async () => {
  const seen = [];
  // `more` makes the next pass follow at once; the third one waits the interval.
  const { worker } = loop(async () => {
    seen.push(getLogContext());

    return { more: seen.length === 1 };
  });

  worker.start();
  await withLogContext({ traceId: "caller-trace", customerId: 42 }, () => worker.tick());
  await until(() => seen.length >= 3);

  assert.ok(seen.length >= 3, `got ${seen.length} passes`);
  assert.deepEqual(seen[0], { traceId: "caller-trace", customerId: 42 });
  for (const context of seen.slice(1, 3)) {
    assert.deepEqual(Object.keys(context), ["traceId"]);
    assert.match(context.traceId, NEW_ID);
  }
});

test("lines and trace headers of one pass share its trace id", async () => {
  const seen = [];
  const { worker, log } = loop(
    async () => {
      seen.push(getLogContext().traceId);
      await sleep(30);
      seen.push(getLogContext().traceId, traceHeaders()["x-trace-id"]);
      throw new Error("the CMS is down");
    },
    { slowAfterMs: 10 },
  );

  worker.start();
  await until(() => failures(log).length > 0);

  assert.match(seen[0], NEW_ID);
  assert.deepEqual(seen.slice(0, 3), [seen[0], seen[0], seen[0]]);

  const lines = log.entries.filter((entry) => entry.level !== "info").slice(0, 2);

  // The loop's own lines about the pass: it was slow, then it failed.
  assert.deepEqual(
    lines.map((entry) => [entry.level, entry.context.traceId]),
    [
      ["warn", seen[0]],
      ["error", seen[0]],
    ],
  );
});

test("tick keeps the trace id of its caller", async () => {
  const seen = [];
  const { worker } = loop(async () => {
    seen.push(getLogContext());
  });

  await withLogContext({ traceId: "caller-trace", customerId: 42 }, () => worker.tick());
  await worker.tick();
  await withLogContext({ customerId: 42 }, () => worker.tick());

  assert.deepEqual(seen[0], { traceId: "caller-trace", customerId: 42 });
  assert.match(seen[1].traceId, NEW_ID);
  assert.equal(seen[2].customerId, 42);
  assert.match(seen[2].traceId, NEW_ID);
  assert.notEqual(seen[1].traceId, seen[2].traceId);
});

test("a shared tick runs in the context of its first caller", async () => {
  const held = gate();
  const seen = [];
  const { worker } = loop(async () => {
    seen.push(getLogContext().traceId);
    await held.opened;
  });
  const ticks = ["running-pass", "first-caller", "second-caller"].map((traceId) => withLogContext({ traceId }, () => worker.tick()));

  held.open();
  await Promise.all(ticks);
  assert.deepEqual(seen, ["running-pass", "first-caller"]);
});

test("runPass wraps scheduled passes and ticks", async () => {
  const host = new AsyncLocalStorage();
  const seen = [];
  const { worker } = loop(
    async () => {
      seen.push({ host: host.getStore(), traceId: getLogContext().traceId });
    },
    // The trace id of the pass is already set, so a host can take it over.
    { runPass: (pass) => host.run({ traceId: getLogContext().traceId }, pass) },
  );

  await withLogContext({ traceId: "caller-trace" }, () => worker.tick());
  worker.start();
  await until(() => seen.length >= 2);

  assert.deepEqual(seen[0], { host: { traceId: "caller-trace" }, traceId: "caller-trace" });
  assert.match(seen[1].traceId, NEW_ID);
  assert.deepEqual(seen[1].host, { traceId: seen[1].traceId });
  assert.equal(worker.status().lastPass.outcome, "success");
});

test("a runPass that calls the pass twice runs it once", async () => {
  let passes = 0;
  const { worker } = loop(
    async () => {
      passes += 1;
    },
    { runPass: async (pass) => void (await Promise.all([pass(), pass()])) },
  );

  await worker.tick();
  assert.equal(passes, 1);
});

test("a runPass that rejects early does not let passes overlap", async () => {
  let running = 0;
  let peak = 0;
  let passes = 0;
  const { worker, log } = loop(
    async () => {
      passes += 1;
      running += 1;
      peak = Math.max(peak, running);
      await sleep(20);
      running -= 1;
      if (passes === 2) throw new Error("the pass failed too");
    },
    {
      runPass: async (pass) => {
        void pass();
        throw new Error("the host wrapper failed");
      },
    },
  );
  const unhandled = await unhandledDuring(async () => {
    await Promise.all([worker.tick(), worker.tick()]);
  });

  assert.equal(passes, 2);
  assert.equal(peak, 1);
  assert.deepEqual(unhandled, []);
  assert.equal(worker.status().lastPass.outcome, "failure");
  // One line per pass; the error of the pass itself wins.
  assert.deepEqual(
    failures(log).map((entry) => entry.fields.err.message),
    ["the host wrapper failed", "the pass failed too"],
  );
});

test("a runPass that never runs the pass is a failure", async () => {
  let passes = 0;
  let late;
  const { worker, log } = loop(
    async () => {
      passes += 1;
    },
    {
      runPass: async (pass) => {
        late = pass;
      },
    },
  );

  await worker.tick();
  assert.equal(worker.status().lastPass.outcome, "failure");
  assert.equal(failures(log).length, 1);
  assert.match(failures(log)[0].fields.err.message, /runPass/);

  // The turn of this pass is over: a late call must not run beside the next one.
  await assert.rejects(late(), /runPass/);
  assert.equal(passes, 0);
});

/** A wrapper that does not wait: it calls the pass some microtasks after it was called itself. */
const callsLate = (microtasks) => async (pass) => {
  void (async () => {
    for (let count = 0; count < microtasks; count += 1) await null;
    await pass();
  })().catch(() => {});
};

test("a pass that a runPass calls around its own end runs or is a failure", async () => {
  const results = [];

  for (let microtasks = 0; microtasks < 6; microtasks += 1) {
    let passes = 0;
    const { worker, log } = loop(
      async () => {
        passes += 1;
      },
      { runPass: callsLate(microtasks) },
    );

    await worker.tick();
    // A call that came too late must not run the pass afterwards.
    await sleep(2);
    results.push({ passes, outcome: worker.status().lastPass?.outcome, lines: failures(log).map((entry) => entry.fields.err.message) });
  }

  const ran = { passes: 1, outcome: "success", lines: [] };
  const missed = { passes: 0, outcome: "failure", lines: ["runPass ended without calling the pass."] };

  assert.deepEqual(results[0], ran);
  assert.deepEqual(results.at(-1), missed);
  for (const [microtasks, result] of results.entries()) assert.deepEqual(result, result.passes === 1 ? ran : missed, `${microtasks} microtasks`);
});

test("a pass that never began does not take over the more of the pass before it", async () => {
  let wrapped = 0;
  let passes = 0;
  const { worker, log } = loop(
    async () => {
      passes += 1;

      return { more: true };
    },
    {
      intervalMs: 60_000,
      runPass(pass) {
        wrapped += 1;

        // Two microtasks: right after the wrapper ended, while the loop is closing the turn.
        return wrapped === 1 ? pass() : callsLate(2)(pass);
      },
    },
  );

  worker.start();
  await worker.tick();
  await sleep(30);

  // The first pass had more work, so the second turn followed at once; that one failed and the third waits.
  assert.deepEqual({ wrapped, passes }, { wrapped: 2, passes: 1 });
  assert.equal(worker.status().lastPass.outcome, "failure");
  assert.equal(failures(log).length, 1);
});

test("a runPass that swallows the error still counts as a failure", async () => {
  let caught;
  const { worker, log } = loop(
    async () => {
      throw new Error("the CMS is down");
    },
    {
      runPass: (pass) =>
        withLogContext({ job: "demo" }, pass).catch((error) => {
          caught = error;
        }),
    },
  );

  await worker.tick();
  assert.equal(caught.message, "the CMS is down");
  assert.equal(worker.status().lastPass.outcome, "failure");
  assert.deepEqual(
    failures(log).map((entry) => [entry.fields.err, entry.context.job]),
    // The line is written inside the wrapper, so it has what the host bound.
    [[caught, "demo"]],
  );
});

for (const [name, result] of [
  ["a good pass", { more: true }],
  ["a pass that handled its own failure", { more: true, outcome: "failure" }],
]) {
  test(`a runPass that fails after ${name} makes the loop wait its interval`, async () => {
    let passes = 0;
    const { worker, log } = loop(
      async () => {
        passes += 1;

        return result;
      },
      {
        intervalMs: 60_000,
        async runPass(pass) {
          await pass();
          throw new Error("the host wrapper failed");
        },
      },
    );

    worker.start();
    await worker.tick();
    await sleep(20);
    assert.equal(passes, 1);
    assert.equal(worker.status().lastPass.outcome, "failure");
    // The pass itself threw nothing, so the line of the loop tells what the wrapper did.
    assert.deepEqual(
      failures(log).map((entry) => entry.fields.err.message),
      ["the host wrapper failed"],
    );
  });
}

test("a pass does not begin when stop came while runPass was preparing", async () => {
  const entered = gate();
  const prepared = gate();
  let passes = 0;
  const { worker, log } = loop(
    async () => {
      passes += 1;
    },
    {
      async runPass(pass) {
        entered.open();
        await prepared.opened;
        await pass();
      },
    },
  );
  const running = worker.tick();

  await entered.opened;
  await worker.stop({ timeoutMs: 0 });
  prepared.open();
  await running;

  assert.equal(passes, 0);
  assert.deepEqual(worker.status(), { state: "stopped", runningSince: null, lastPass: null });
  assert.deepEqual(failures(log), []);
});

const hasBun = spawnSync("bun", ["--version"]).status === 0;

for (const runtime of ["node", "bun"]) {
  test(`a stopped worker lets the ${runtime} process exit`, { skip: runtime === "bun" && !hasBun && "bun is not installed" }, async () => {
    const command = runtime === "node" ? process.execPath : runtime;
    // A process that does not exit is killed at the limit, and the call rejects.
    const { stdout } = await promisify(execFile)(command, [fileURLToPath(new URL("../process/worker.mjs", import.meta.url))], { timeout: 5_000, killSignal: "SIGKILL" });
    const { contexts, events } = JSON.parse(stdout);

    assert.deepEqual(events, ["started", "stop_timed_out"]);
    assert.equal(contexts.length, 3);
    for (const context of contexts) {
      assert.deepEqual(context, { traceId: context.traceId, request: null });
      assert.match(context.traceId, NEW_ID);
    }
    assert.equal(new Set(contexts.map(({ traceId }) => traceId)).size, 3);
  });
}
