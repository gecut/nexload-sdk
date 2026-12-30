import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { defineMetricCollector, stringifyHealthJson } from "../dist/index.js";
import { check, countedController, deferred, delay, fakeRuntime, hang, manager, until } from "./support/helpers.mjs";

const LIMIT = { timeout: 2_000 };
const code = (report, index = 0) => report.checks[index].error?.code;

test("100 runs at the same time start a check once", LIMIT, async () => {
  let calls = 0;
  const health = manager(check(async () => {
    calls += 1;
    await delay(5);

    return { status: "ok", metrics: { calls } };
  }));
  const reports = await Promise.all(Array.from({ length: 100 }, () => health.run("readiness")));

  assert.equal(calls, 1);
  assert.equal(reports.length, 100);
  for (const report of reports) {
    assert.equal(report.status, "ok");
    assert.equal(report.checks[0].metrics.calls, 1);
  }

  await health.run("readiness");
  assert.equal(calls, 2);
});

test("runs after a timeout do not start the stuck check again", LIMIT, async () => {
  let calls = 0;
  const health = manager(check(() => {
    calls += 1;

    return hang();
  }), { defaults: { timeoutMs: 20 } });

  for (let index = 0; index < 20; index += 1) {
    const report = await health.run("readiness");
    assert.equal(code(report), "CHECK_TIMEOUT");
    assert.equal(report.checks[0].timedOut, true);
  }

  assert.equal(calls, 1);
});

test("a stuck check is started again after 30 seconds", LIMIT, async () => {
  const { clock, runtime } = fakeRuntime();
  let calls = 0;
  const health = manager(check(() => {
    calls += 1;

    return calls === 1 ? hang() : { status: "ok" };
  }), { defaults: { timeoutMs: 20 }, runtime });

  await health.run("readiness");
  clock.now += 29_999;
  assert.equal(code(await health.run("readiness")), "CHECK_TIMEOUT");
  assert.equal(calls, 1);
  clock.now += 1;
  assert.equal((await health.run("readiness")).status, "ok");
  assert.equal(calls, 2);
});

test("a check with a long timeout keeps its run for ten timeouts", LIMIT, async () => {
  const { clock, runtime } = fakeRuntime();
  const first = deferred();
  let calls = 0;
  const health = manager(check(() => {
    calls += 1;

    return first.promise;
  }), { runtime });

  const patient = health.run("readiness", { timeoutMs: 10_000 });
  await until(() => calls === 1);
  clock.now += 99_999;
  assert.equal(code(await health.run("readiness", { timeoutMs: 5 })), "CHECK_TIMEOUT");
  assert.equal(calls, 1);
  first.resolve({ status: "ok" });
  assert.equal((await patient).status, "ok");
});

test("a run waits for a late check and then starts its own", LIMIT, async () => {
  const first = deferred();
  let calls = 0;
  const health = manager(check(() => {
    calls += 1;

    return calls === 1 ? first.promise : { status: "ok", metrics: { calls } };
  }), { defaults: { timeoutMs: 100 } });

  assert.equal(code(await health.run("readiness")), "CHECK_TIMEOUT");
  const second = health.run("readiness");
  await delay(5);
  assert.equal(calls, 1);
  first.resolve({ status: "unhealthy" });
  const report = await second;

  assert.equal(calls, 2);
  assert.equal(report.status, "ok");
  assert.equal(report.checks[0].metrics.calls, 2);
});

test("a caller that aborts leaves the check running for the others", LIMIT, async () => {
  const gate = deferred();
  let signal;
  let calls = 0;
  const health = manager(check((ctx) => {
    calls += 1;
    signal = ctx.signal;

    return gate.promise;
  }));
  const controller = new AbortController();
  const first = health.run("readiness", { signal: controller.signal });
  const second = health.run("readiness");
  await until(() => calls === 1);
  controller.abort();

  const aborted = await first;
  assert.equal(code(aborted), "CHECK_ABORTED");
  assert.equal(aborted.checks[0].timedOut, false);
  assert.equal(signal.aborted, false);
  gate.resolve({ status: "ok" });
  assert.equal((await second).status, "ok");
  assert.equal(calls, 1);
});

test("the signal of a check aborts when its last caller aborts", LIMIT, async () => {
  let signal;
  const health = manager(check((ctx) => {
    signal = ctx.signal;

    return hang();
  }));
  const first = new AbortController();
  const second = new AbortController();
  const runs = [first, second].map((controller) => health.run("readiness", { signal: controller.signal }));
  await until(() => signal);
  first.abort(new Error("first"));
  await runs[0];
  assert.equal(signal.aborted, false);

  const reason = new Error("second");
  second.abort(reason);
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason, reason);
  assert.equal((await runs[1]).checks[0].error.causeMessage, "second");
});

test("an abort after the answer does not reach the check", LIMIT, async () => {
  let signal;
  const controller = new AbortController();
  const health = manager(check((ctx) => {
    signal = ctx.signal;

    return { status: "ok" };
  }));
  await health.run("readiness", { signal: controller.signal });
  controller.abort();
  assert.equal(signal.aborted, false);
});

test("aborted runs of a stuck check do not pile up", LIMIT, async () => {
  let calls = 0;
  const health = manager(check(() => {
    calls += 1;

    return hang();
  }));

  for (let index = 0; index < 20; index += 1) {
    const controller = new AbortController();
    const run = health.run("readiness", { signal: controller.signal });
    await delay(1);
    controller.abort();
    assert.equal(code(await run), "CHECK_ABORTED");
  }

  assert.equal(calls, 1);
});

test("an abort in the same tick as the run does not start the check", LIMIT, async () => {
  let calls = 0;
  const health = manager(check((ctx) => {
    calls += 1;

    // Like many clients, it listens for an abort but does not look for an earlier one.
    return calls === 1 && ctx.signal.aborted ? hang() : { status: "ok" };
  }), { defaults: { timeoutMs: 100 } });
  const controller = new AbortController();
  const aborted = health.run("readiness", { signal: controller.signal });
  controller.abort();
  const patient = health.run("readiness");

  assert.equal(code(await aborted), "CHECK_ABORTED");
  assert.equal((await patient).status, "ok");
  assert.equal((await health.run("readiness")).status, "ok");
  assert.equal(calls, 2);
});

test("callers that share a check can edit their own report", LIMIT, async () => {
  const health = manager(check(async () => {
    await delay(5);

    return {
      status: "unhealthy",
      metrics: { size: 1 },
      details: { queue: "mail" },
      error: { code: "QUEUE_FULL", message: "The queue is full." },
    };
  }));
  const [first, second] = await Promise.all([health.run("readiness"), health.run("readiness")]);
  const [edited] = first.checks;
  edited.metrics.size = 2;
  delete edited.details.queue;
  edited.error.message = "changed";

  assert.deepEqual(second.checks[0].metrics, { size: 1 });
  assert.deepEqual(second.checks[0].details, { queue: "mail" });
  assert.deepEqual(second.checks[0].error, { code: "QUEUE_FULL", message: "The queue is full." });
});

test("details that a copy would run or lose reach the report as they are", LIMIT, async () => {
  let reads = 0;
  const lazy = { ok: 1, get broken() { reads += 1; throw new Error("boom"); } };
  const health = manager([
    check(() => ({ status: "ok", details: lazy }), { name: "getter" }),
    check(() => ({ status: "ok", details: new Map([["rows", 1]]) }), { name: "map" }),
  ]);
  const report = await health.run("readiness");

  assert.equal(report.status, "ok");
  assert.equal(reads, 0);
  assert.notEqual(report.checks[0].details, lazy);
  assert.deepEqual(
    JSON.parse(stringifyHealthJson(report, { includeDetails: true })).checks.map((item) => item.details),
    [{ ok: 1, broken: "[unserializable]" }, { rows: 1 }],
  );
});

test("an Error given as the error of a result keeps its message", LIMIT, async () => {
  const error = Object.assign(new Error("The queue is full."), { code: "QUEUE_FULL" });
  const [result] = (await manager(check(() => ({ status: "unhealthy", error }))).run("readiness")).checks;

  assert.equal(result.error.code, "QUEUE_FULL");
  assert.equal(result.error.message, "The queue is full.");
});

test("a short budget does not cancel a check for others", LIMIT, async () => {
  const gate = deferred();
  let calls = 0;
  let signal;
  const health = manager(check((ctx) => {
    calls += 1;
    signal = ctx.signal;

    return gate.promise;
  }));
  const short = health.run("readiness", { budgetMs: 10 });
  const patient = health.run("readiness");

  assert.equal(code(await short), "CHECK_TIMEOUT");
  assert.equal(signal.aborted, false);
  gate.resolve({ status: "ok" });
  assert.equal((await patient).status, "ok");
  assert.equal(calls, 1);
});

test("a short timeout does not fail a check for others", LIMIT, async () => {
  let calls = 0;
  const health = manager(check(async (ctx) => {
    calls += 1;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 60);
      ctx.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(ctx.signal.reason);
      });
    });

    return { status: "ok" };
  }));
  const short = health.run("readiness", { timeoutMs: 10 });
  const patient = health.run("readiness");

  assert.equal(code(await short), "CHECK_TIMEOUT");
  assert.equal((await patient).status, "ok");
  assert.equal(calls, 2);
});

test("two managers with the same definition run it for themselves", LIMIT, async () => {
  const names = [];
  const shared = check(async (ctx) => {
    names.push(ctx.service.name);
    await delay(5);

    return { status: "ok", metrics: { service: ctx.service.name } };
  });
  const reports = await Promise.all(["one", "two"].map((name) => manager(shared, { service: { name } }).run("readiness")));

  assert.deepEqual(names.toSorted(), ["one", "two"]);
  assert.deepEqual(reports.map((report) => report.checks[0].metrics.service), ["one", "two"]);
});

test("another scope or profile is another run", LIMIT, async () => {
  const seen = [];
  const run = async (ctx) => {
    seen.push(`${ctx.scope}:${ctx.profile}`);
    await delay(5);

    return { status: "ok" };
  };
  const byScope = manager(check(run, { scopes: ["readiness", "diagnostics"] }));
  await Promise.all([byScope.run("readiness"), byScope.run("diagnostics")]);
  assert.deepEqual(seen.splice(0).toSorted(), ["diagnostics:summary", "readiness:summary"]);

  const byProfile = manager(check(run));
  await Promise.all([byProfile.run("readiness", { profile: "probe" }), byProfile.run("readiness", { profile: "full" })]);
  assert.deepEqual(seen.toSorted(), ["readiness:full", "readiness:probe"]);
});

test("a check that throws at once cannot end the process", { timeout: 20_000 }, () => {
  const script = `
    import { createHealthManager } from ${JSON.stringify(new URL("../dist/index.js", import.meta.url).href)};
    const make = (retries) => createHealthManager({
      service: { name: "test" },
      defaults: { timeoutMs: 20 },
      checks: [{ name: "broken", scopes: ["readiness"], retries, run() { throw new Error("boom"); } }],
    });
    const retried = await make({ attempts: 1, delayMs: 60 }).run("readiness");
    const controller = new AbortController();
    const aborted = await make().run("readiness", { signal: controller.signal });
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 40));
    process.stdout.write([retried, aborted].map((report) => report.checks[0].error.code + report.checks[0].attempt).join());
  `;
  const child = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
  });

  assert.equal(child.stderr, "");
  assert.equal(child.status, 0);
  assert.equal(child.stdout, "CHECK_THROWN2,CHECK_THROWN1");
});

test("a check without a result is a check that threw", LIMIT, async () => {
  const report = await manager(check(() => undefined)).run("readiness");
  assert.equal(report.status, "unhealthy");
  assert.equal(code(report), "CHECK_THROWN");
});

test("an error keeps its stack only when asked", LIMIT, async () => {
  const health = manager(check(() => { throw new Error("boom"); }));
  const [plain, full] = await Promise.all([
    health.run("readiness"),
    health.run("readiness", { includeStacks: true }),
  ]);

  assert.equal(plain.checks[0].error.stack, undefined);
  assert.match(full.checks[0].error.stack, /boom/);
});

test("an aborted signal gives CHECK_ABORTED without starting the check", LIMIT, async () => {
  let calls = 0;
  const health = manager(check(() => {
    calls += 1;

    return hang();
  }, { retries: { attempts: 3 } }));
  const report = await health.run("readiness", { signal: AbortSignal.abort() });

  assert.equal(calls, 0);
  assert.equal(code(report), "CHECK_ABORTED");
  assert.equal(report.checks[0].status, "unhealthy");
  assert.equal(report.checks[0].attempt, 1);
});

test("checks behind the concurrency limit end when the run aborts", LIMIT, async () => {
  let calls = 0;
  const stuck = () => {
    calls += 1;

    return hang();
  };
  const controller = new AbortController();
  const health = manager(["a", "b", "c"].map((name) => check(stuck, { name })), { defaults: { concurrency: 1 } });
  const run = health.run("readiness", { signal: controller.signal });
  await until(() => calls === 1);
  controller.abort();
  const report = await run;

  assert.deepEqual(report.checks.map((item) => item.error.code), ["CHECK_ABORTED", "CHECK_ABORTED", "CHECK_ABORTED"]);
  assert.equal(calls, 1);
});

test("an abort in a retry delay gives a report", LIMIT, async () => {
  let calls = 0;
  const controller = new AbortController();
  const health = manager(check(() => {
    calls += 1;

    return { status: "degraded", metrics: { calls } };
  }, { retries: { attempts: 2, delayMs: 60_000, retryOn: ["degraded"] } }));
  const run = health.run("readiness", { signal: controller.signal });
  await until(() => calls === 1);
  await delay(5);
  controller.abort(new Error("stop"));
  const [result] = (await run).checks;

  assert.equal(result.status, "degraded");
  assert.equal(result.error.code, "CHECK_ABORTED");
  assert.equal(result.error.causeMessage, "stop");
  assert.equal(result.attempt, 1);
  assert.deepEqual(result.metrics, { calls: 1 });
  assert.equal(calls, 1);
});

for (const [backoff, waits] of [
  ["none", [10, 10, 10]],
  ["linear", [10, 20, 30]],
  ["exponential", [10, 20, 40]],
]) {
  test(`retry delays grow as configured: ${backoff}`, LIMIT, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const turn = () => new Promise((resolve) => { setImmediate(resolve); });
    let calls = 0;
    const health = manager(check(() => {
      calls += 1;

      return { status: "unhealthy" };
    }, { retries: { attempts: 3, delayMs: 10, backoff } }));
    const run = health.run("readiness");
    await turn();

    for (const [index, wait] of waits.entries()) {
      t.mock.timers.tick(wait - 1);
      await turn();
      assert.equal(calls, index + 1);
      t.mock.timers.tick(1);
      await turn();
      assert.equal(calls, index + 2);
    }

    assert.equal((await run).checks[0].attempt, 4);
  });
}

test("a retry delay that a timer cannot hold is capped", LIMIT, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const waits = [];
  const mocked = globalThis.setTimeout;
  globalThis.setTimeout = (callback, ms, ...rest) => {
    waits.push(ms);

    return mocked(callback, ms, ...rest);
  };
  t.after(() => { globalThis.setTimeout = mocked; });

  const controller = new AbortController();
  const run = manager(check(() => ({ status: "unhealthy" }), {
    retries: { attempts: 1, delayMs: 2 ** 40 },
  })).run("readiness", { signal: controller.signal });
  await new Promise((resolve) => { setImmediate(resolve); });
  controller.abort();
  await run;

  assert.equal(Math.max(...waits), 2 ** 31 - 1);
});

test("retryOn names the statuses to retry", LIMIT, async () => {
  const seen = { degraded: 0, unhealthy: 0 };
  const retries = { attempts: 1, retryOn: ["degraded"] };
  const health = manager(Object.keys(seen).map((status) => check(() => {
    seen[status] += 1;

    return { status };
  }, { name: status, retries })));
  await health.run("readiness");

  assert.deepEqual(seen, { degraded: 2, unhealthy: 1 });
});

test("1000 runs leave no listener on the caller's signal", { timeout: 20_000 }, async () => {
  const parent = countedController();
  const health = manager(["a", "b", "c", "d", "e"].map((name) => check(async () => ({ status: "ok" }), { name })), {
    collectors: [defineMetricCollector({ name: "metrics", collect: () => ({ metrics: [] }) })],
  });

  for (let index = 0; index < 1_000; index += 1) {
    await health.run("readiness", { signal: parent.signal });
  }

  assert.ok(parent.added() >= 1_000);
  assert.equal(parent.left(), 0);
});

test("a budget ends the run and names the pending checks", LIMIT, async () => {
  const health = manager([
    check(() => ({ status: "ok" }), { name: "fine" }),
    check(hang, { name: "stuck", timeoutMs: 1_000 }),
  ]);
  const report = await health.run("readiness", { budgetMs: 40 });

  assert.deepEqual(report.checks.map((item) => [item.name, item.status, item.error?.code]), [
    ["fine", "ok", undefined],
    ["stuck", "unhealthy", "CHECK_TIMEOUT"],
  ]);
  assert.ok(report.durationMs < 500, `took ${report.durationMs} ms`);
});

test("a budget covers the checks that wait for a slot", LIMIT, async () => {
  let calls = 0;
  const health = manager(["a", "b", "c"].map((name) => check(() => {
    calls += 1;

    return hang();
  }, { name })), {
    defaults: { concurrency: 1 },
    collectors: [defineMetricCollector({ name: "late", collect: () => ({ metrics: [] }) })],
  });
  const report = await health.run("readiness", { budgetMs: 40 });

  assert.deepEqual(report.checks.map((item) => item.error.code), ["CHECK_TIMEOUT", "CHECK_TIMEOUT", "CHECK_TIMEOUT"]);
  assert.equal(report.metrics[0].name, "collector.late.up");
  assert.equal(calls, 1);
  assert.ok(report.durationMs < 500, `took ${report.durationMs} ms`);
});

test("a budget that ends in a retry delay keeps the last result", LIMIT, async () => {
  const error = { code: "QUEUE_FULL", message: "The queue is full." };
  const health = manager(check(() => ({ status: "unhealthy", error }), { retries: { attempts: 1, delayMs: 60_000 } }));
  const [result] = (await health.run("readiness", { budgetMs: 40 })).checks;

  assert.deepEqual(result.error, error);
  assert.equal(result.timedOut, false);
  assert.equal(result.attempt, 1);
});

test("a wrong time is refused", LIMIT, async () => {
  const refused = { name: "HEALTHCHECK_INVALID_CONFIG" };
  const collector = (timeoutMs) => defineMetricCollector({ name: "metrics", timeoutMs, collect: () => ({ metrics: [] }) });
  const health = manager([]);

  for (const wrong of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY, 2 ** 31, "100"]) {
    assert.throws(() => manager([], { defaults: { timeoutMs: wrong } }), refused);
    assert.throws(() => manager(check(hang, { timeoutMs: wrong })), refused);
    assert.throws(() => health.register(check(hang, { timeoutMs: wrong })), refused);
    assert.throws(() => manager([], { collectors: [collector(wrong)] }), refused);
    assert.throws(() => health.registerCollector(collector(wrong)), refused);
    await assert.rejects(health.run("readiness", { timeoutMs: wrong }), refused);
    await assert.rejects(health.run("readiness", { budgetMs: wrong }), refused);
  }

  assert.equal((await health.run("readiness")).checks.length, 0);
  manager(check(hang, { timeoutMs: 2 ** 31 - 1 }));
});

test("a retry policy without attempts does not retry", LIMIT, async () => {
  let calls = 0;
  const health = manager(check(() => {
    calls += 1;

    return { status: "unhealthy" };
  }, { retries: { delayMs: 1 } }));
  await health.run("readiness");
  assert.equal(calls, 1);
});

test("a wrong retry policy is refused", LIMIT, () => {
  const refused = { name: "HEALTHCHECK_INVALID_CONFIG" };
  const health = manager([]);

  for (const retries of [
    { attempts: Number.NaN },
    { attempts: -1 },
    { attempts: 1.5 },
    { attempts: 1, delayMs: Number.NaN },
    { attempts: 1, delayMs: -1 },
  ]) {
    assert.throws(() => manager(check(hang, { retries })), refused);
    assert.throws(() => health.register(check(hang, { retries })), refused);
  }

  manager(check(hang, { retries: { attempts: 0, delayMs: 0 } }));
});
