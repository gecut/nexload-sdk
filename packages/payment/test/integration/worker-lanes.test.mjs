import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { createSealer } from "@nexload-sdk/seal";

import { defineAdapter, mockDescriptor, PAYMENT_SEAL_PURPOSE, PaymentError } from "../../dist/index.js";
import { createPaymentServer } from "../../dist/server/index.js";

// How the worker orders and limits its calls, on a CMS object in memory that counts them.

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const sealedCredentials = await createSealer({ publicKey: keys.publicKey, purpose: PAYMENT_SEAL_PURPOSE }).seal({ merchant: "test" });
const payable = { amount: 1_000_000, unit: "IRR" };
const paid = { status: "paid", verifiedAmount: payable, refNumber: "r-1" };
const DAY = 24 * 60 * 60_000;
const ENDS = { paid: "paid", "already-verified": "paid", failed: "failed", cancelled: "cancelled" };
const never = () => new Promise(() => {});

/** An adapter of `type`. A call that the test gave no answer for fails. */
function adapterOf(type, { inquiry, cancel, update, verify, ...descriptor } = {}) {
  const unexpected = async () => assert.fail(`${type}: unexpected call`);

  return defineAdapter(
    { ...mockDescriptor, type, capabilities: { ...(inquiry ? { inquiry: true } : {}), ...(cancel ? { cancel: true } : {}), ...(update ? { update: true } : {}) }, ...descriptor },
    { request: unexpected, parseCallback: unexpected, verify: verify ?? unexpected, ...(inquiry ? { inquiry } : {}), ...(cancel ? { cancel } : {}), ...(update ? { update } : {}), redact: (raw) => raw },
  );
}

let seq = 0;
const attemptsOf = (methodType, count, extra = {}) =>
  Array.from({ length: count }, () => {
    seq += 1;

    return {
      attemptId: `a${seq}`,
      methodType,
      status: "redirected",
      authority: `auth-${seq}`,
      payable,
      mode: "sandbox",
      sealedCredentials,
      pastVerifyDeadline: false,
      createdAt: new Date().toISOString(),
      ...extra,
    };
  });
const tasksOf = (methodType, count) =>
  Array.from({ length: count }, () => {
    seq += 1;

    return {
      taskId: `t${seq}`,
      kind: "cancel",
      attemptId: `a${seq}`,
      methodType,
      mode: "sandbox",
      sealedCredentials,
      authority: `auth-${seq}`,
      payable,
      payload: {},
      tries: 0,
      updatedAt: new Date().toISOString(),
      claimedAt: new Date().toISOString(),
    };
  });

/**
 * A CMS in memory. Each attempt and task is given out until it has a report, as CMS does with one that is not due
 * again; `overrides` replaces operations. `reports` holds what the worker sent, with the time since the start.
 */
function fakeCms({ attempts = [], tasks = [], ...overrides }) {
  const startedAt = performance.now();
  const at = () => performance.now() - startedAt;
  const cms = {
    lists: 0,
    claims: [],
    reports: [],
    taskReports: [],
    begun: [],
    listStuckAttempts: async ({ limit }) => {
      cms.lists += 1;

      return { attempts: attempts.filter((a) => !cms.reports.some((r) => r.attemptId === a.attemptId)).slice(0, limit) };
    },
    recordVerification: async (input) => {
      cms.reports.push({ ...input, at: at() });

      const { status } = attempts.find((a) => a.attemptId === input.attemptId);

      return { attemptStatus: ENDS[input.result.status] ?? status, invoiceStatus: "open", invoiceId: "1" };
    },
    beginVerify: async ({ attemptId }) => {
      cms.begun.push(attemptId);

      return { state: "verify" };
    },
    claimTasks: async (input) => {
      cms.claims.push(input);

      return { tasks: tasks.filter((t) => !cms.taskReports.some((r) => r.taskId === t.taskId)).slice(0, input.limit) };
    },
    reportTask: async (input) => {
      cms.taskReports.push({ ...input, at: at() });

      return { status: "succeeded" };
    },
    ...overrides,
  };

  return cms;
}

function workerOf(cms, adapters, { worker, ...options } = {}) {
  const log = createTestLogger({ level: "debug" });
  const server = createPaymentServer({
    cms: { payment: cms },
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters,
    logger: log.logger,
    ...options,
  });

  return { worker: server.worker({ intervalMs: 3_600_000, ...worker }), log, eventsOf: (event) => log.entries.filter((entry) => entry.event === event) };
}

/** Counts the calls and how many run at once. */
function counted(run) {
  const calls = { total: 0, running: 0, most: 0 };
  const call = async (ctx) => {
    calls.total += 1;
    calls.running += 1;
    calls.most = Math.max(calls.most, calls.running);

    try {
      return await run(ctx, calls.total);
    } finally {
      calls.running -= 1;
    }
  };

  return { calls, call };
}

test("a hung provider does not delay another provider or the tasks", async () => {
  const slow = { total: 0 };
  const cms = fakeCms({ attempts: [...attemptsOf("slow", 49), ...attemptsOf("fast", 1)], tasks: tasksOf("fast", 1) });
  const { worker } = workerOf(
    cms,
    [
      adapterOf("slow", {
        inquiry: () => {
          slow.total += 1;

          return never();
        },
      }),
      adapterOf("fast", { inquiry: async () => paid, cancel: async () => ({ status: "succeeded" }) }),
    ],
    { adapterTimeoutMs: 200 },
  );

  await worker.tick();

  const settled = cms.reports.filter((r) => r.result.status === "paid");
  const waiting = cms.reports.filter((r) => r.result.status === "retryable");

  assert.equal(settled.length, 1);
  assert.ok(settled[0].at < 150, `recorded after ${settled[0].at} ms`);
  assert.ok(cms.taskReports[0].at < 150, `task reported after ${cms.taskReports[0].at} ms`);
  assert.equal(waiting.length, 49, "each attempt gives up its slot");
  assert.ok(waiting.every((r) => r.abandoned === undefined && r.result.failureCode === "GATEWAY_TIMEOUT"), "no answer never ends an attempt");
  assert.ok(slow.total <= 7, `${slow.total} calls to a provider that hangs`);
});

test("a provider that answers again resets the count of timeouts", async () => {
  const cms = fakeCms({ attempts: attemptsOf("odd", 12) });
  let calls = 0;
  let turn = Promise.resolve();
  /** The answers come one after another: two timeouts, then `pending`, and again. */
  const inquiry = () => {
    calls += 1;

    const isAnswer = calls % 3 === 0;
    const mine = turn
      .then(() => sleep(3))
      .then(() => {
        if (!isAnswer) throw new DOMException("late", "TimeoutError");

        return { status: "pending" };
      });

    turn = mine.then(
      () => {},
      () => {},
    );

    return mine;
  };

  await workerOf(cms, [adapterOf("odd", { inquiry })]).worker.tick();
  assert.equal(calls, 12, "every attempt is asked");
  assert.equal(cms.reports.filter((r) => r.abandoned === true).length, 4);
});

test("attempts that hang on every pass do not keep the others from being asked about", async () => {
  // As many as there are lanes, and always the first ones that CMS lists.
  const first = attemptsOf("p", 5);
  const hung = first.map((a) => a.attemptId);
  const healthy = attemptsOf("p", 20);
  const attempts = [...first, ...healthy];
  const settled = new Set();
  const cms = fakeCms({ attempts, listStuckAttempts: async () => ({ attempts: attempts.filter((a) => !settled.has(a.attemptId)) }) });
  const inquiry = async (ctx) => {
    if (hung.includes(ctx.attempt.id)) return never();
    settled.add(ctx.attempt.id);

    return paid;
  };
  const { worker } = workerOf(cms, [adapterOf("p", { inquiry })], { adapterTimeoutMs: 20 });

  for (let pass = 0; pass < 30 && settled.size < healthy.length; pass += 1) await worker.tick();
  assert.equal(settled.size, healthy.length);
});

test("at most five calls per provider run at once", async () => {
  const one = counted(() => sleep(10).then(() => paid));
  const two = counted(() => sleep(10).then(() => paid));
  const cms = fakeCms({ attempts: [...attemptsOf("one", 20), ...attemptsOf("two", 20)] });
  const { worker } = workerOf(cms, [adapterOf("one", { inquiry: one.call }), adapterOf("two", { inquiry: two.call })]);

  await worker.tick();
  assert.deepEqual([one.calls.total, two.calls.total], [20, 20]);
  assert.deepEqual([one.calls.most, two.calls.most], [5, 5]);
});

test("a CMS that does not answer is not counted against the provider", async () => {
  const { calls, call } = counted(async () => paid);
  const sent = [];
  const recordVerification = (input) => {
    sent.push(input.result.status);

    return never();
  };
  const cms = fakeCms({ attempts: attemptsOf("one", 20), recordVerification });
  const { worker, eventsOf } = workerOf(cms, [adapterOf("one", { inquiry: call })], { cmsTimeoutMs: 20 });

  await worker.tick();
  assert.equal(calls.total, 20);

  const failed = eventsOf("payment.reconcile.attempt_failed");

  assert.equal(failed.length, 20);
  assert.ok(failed.every((entry) => entry.isRescheduled === false));
  assert.deepEqual(sent, Array(20).fill("paid"), "CMS may still be storing the result, so nothing else is sent");
});

test("a confirmed payment is sent once more after a short CMS error", async () => {
  for (const status of ["paid", "already-verified"]) {
    const attempts = attemptsOf("p", 1, { status: "verifying" });
    const sent = [];
    const cms = fakeCms({
      attempts,
      recordVerification: async ({ result }) => {
        sent.push(result.status);
        if (sent.length === 1) throw new Error("connection reset");

        return { attemptStatus: "paid", invoiceStatus: "paid", invoiceId: "1" };
      },
    });
    const { worker, eventsOf } = workerOf(cms, [adapterOf("p", { inquiry: async () => ({ ...paid, status }) })]);

    await worker.tick();
    assert.deepEqual(sent, [status, status]);
    assert.equal(eventsOf("payment.reconcile.completed")[0].recorded, 1);
    assert.equal(eventsOf("payment.reconcile.attempt_failed").length, 0);

    const [retry, ...more] = eventsOf("payment.verification.record_retried");

    assert.equal(more.length, 0);
    assert.deepEqual([retry.level, retry.attemptId, retry.outcome], ["warn", attempts[0].attemptId, "retry"]);
  }
});

test("a confirmed payment that CMS refuses, or another answer that it cannot store, is not sent again", async () => {
  const cases = [
    [paid, new PaymentError("INVALID_TRANSITION"), ["paid"]],
    [{ status: "failed", failureCode: "-2" }, new Error("connection reset"), ["failed", "retryable"]],
  ];

  for (const [answer, error, expected] of cases) {
    const sent = [];
    const cms = fakeCms({
      attempts: attemptsOf("p", 1, { status: "verifying" }),
      recordVerification: async ({ result }) => {
        sent.push(result.status);

        throw error;
      },
    });

    await workerOf(cms, [adapterOf("p", { inquiry: async () => answer })]).worker.tick();
    assert.deepEqual(sent, expected);
  }
});

test("open attempts give one error line per pass", async () => {
  const old = new Date(Date.now() - 2 * DAY).toISOString();
  const pending = adapterOf("p", { inquiry: async () => ({ status: "pending" }) });
  const attempts = attemptsOf("p", 30, { status: "verifying", createdAt: old });
  const { worker, eventsOf } = workerOf(fakeCms({ attempts }), [pending]);

  await worker.tick();

  const [line, ...more] = eventsOf("payment.attempt.unresolved");

  assert.equal(more.length, 0);
  assert.equal(line.level, "error");
  assert.equal(line.count, 30);
  assert.equal(line.attemptIds.length, 20);
  assert.ok(line.attemptIds.every((id) => attempts.some((a) => a.attemptId === id)));
  assert.deepEqual(line.providers, ["p"]);

  const young = workerOf(fakeCms({ attempts: attemptsOf("p", 30, { status: "verifying" }) }), [pending]);

  await young.worker.tick();
  assert.equal(young.eventsOf("payment.attempt.unresolved").length, 0);
});

test("an old attempt whose confirmed payment cannot be stored is in the error line of each pass", async () => {
  const [old] = attemptsOf("p", 1, { status: "verifying", createdAt: new Date(Date.now() - 5 * DAY).toISOString() });
  const [young] = attemptsOf("p", 1, { status: "verifying" });
  const error = new Error("the row cannot be written");
  const failures = {
    "the record fails": async ({ result }) => {
      if (result.status === "paid") throw error;

      return { attemptStatus: "verifying", invoiceStatus: "open", invoiceId: "1" };
    },
    "every call fails": async () => {
      throw error;
    },
    "CMS does not answer": never,
  };

  for (const [name, recordVerification] of Object.entries(failures)) {
    const cms = fakeCms({ attempts: [old, young], recordVerification });
    const { worker, eventsOf } = workerOf(cms, [adapterOf("p", { inquiry: async () => paid })], { cmsTimeoutMs: 20 });

    await worker.tick();
    await worker.tick();

    const lines = eventsOf("payment.attempt.unresolved");

    assert.equal(lines.length, 2, name);
    assert.ok(lines.every((line) => line.level === "error" && line.count === 1), name);
    assert.deepEqual(lines[0].attemptIds, [old.attemptId], name);
  }
});

test("a pending answer lets CMS end the attempt, and any other unfinished one does not", async () => {
  const answers = { pending: { status: "pending", failureCode: "-1", providerRef: { trace: "7" } }, retryable: { status: "retryable", providerRef: { trace: "8" } } };

  for (const [status, answer] of Object.entries(answers)) {
    const cms = fakeCms({ attempts: attemptsOf("p", 1) });

    await workerOf(cms, [adapterOf("p", { inquiry: async () => answer })]).worker.tick();

    const [{ at: _at, attemptId: _id, ...report }] = cms.reports;

    assert.deepEqual(
      report,
      status === "pending"
        ? { result: { status: "retryable", failureCode: "-1", providerRef: { trace: "7" } }, abandoned: true }
        : { result: { status: "retryable", failureCode: "PENDING", providerRef: { trace: "8" } } },
    );
    assert.deepEqual(cms.begun, [], "the customer's attempt does not move");
  }

  // Without inquiry `verify` was asked. Its `pending` can mean a payment that is not settled yet.
  const cms = fakeCms({ attempts: attemptsOf("v", 1, { status: "verifying" }) });

  await workerOf(cms, [adapterOf("v", { verify: async () => ({ status: "pending" }) })]).worker.tick();
  assert.equal(cms.reports[0].abandoned, undefined);
});

test("a task does not start when its lease could run out first", async () => {
  const starts = [];
  let claimedAt;
  const cms = fakeCms({
    claimTasks: async () => {
      claimedAt = performance.now();

      return { tasks: tasksOf("c", 4) };
    },
    reportTask: () => sleep(90).then(() => ({ status: "succeeded" })),
  });
  const cancel = async () => {
    starts.push(performance.now() - claimedAt);
    await sleep(290);

    return { status: "succeeded" };
  };
  const { worker, eventsOf } = workerOf(cms, [adapterOf("c", { cancel })], { adapterTimeoutMs: 300, cmsTimeoutMs: 100, worker: { leaseMs: 1_000 } });

  await worker.tick();
  assert.ok(starts.length >= 1 && starts.length < 4, `${starts.length} tasks ran`);
  assert.ok(starts.every((ms) => ms <= 605), `started at ${starts}`);
  assert.equal(eventsOf("payment.tasks.completed")[0].skipped, 4 - starts.length);
});

test("a partial refund reaches the provider with the amount and items that stay, or not at all", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: { amount: 400_000, unit: "IRR" } }];
  const remaining = { amount: 400_000, unit: "IRR" };
  const [whole, withoutItems, unsupported] = [...tasksOf("p", 2), ...tasksOf("none", 1)].map((task) => ({ ...task, kind: "update", payload: { amount: remaining, items } }));

  withoutItems.payload = { amount: remaining };

  const asked = [];
  const cms = fakeCms({ tasks: [whole, withoutItems, unsupported] });
  const { worker } = workerOf(cms, [
    adapterOf("p", {
      update: async (ctx) => {
        asked.push([ctx.attempt.id, ctx.amount, ctx.items]);

        return { status: "succeeded", refNumber: "u-1" };
      },
    }),
    adapterOf("none"),
  ]);

  await worker.tick();
  // A call without the items could give back the whole purchase.
  assert.deepEqual(asked, [[whole.attemptId, remaining, items]]);
  assert.deepEqual(
    cms.taskReports.map(({ taskId, outcome, error }) => [taskId, outcome, error]),
    [
      [whole.taskId, "succeeded", undefined],
      [withoutItems.taskId, "failed", "INVALID_TASK_PAYLOAD"],
      [unsupported.taskId, "failed", "METHOD_UNAVAILABLE"],
    ],
  );
});

test("a task report that CMS cannot store is logged once, and the other tasks go on", async () => {
  const [lost, next] = tasksOf("p", 2);
  const cms = fakeCms({ tasks: [lost, next] });
  const { reportTask } = cms;
  const { worker, log, eventsOf } = workerOf(
    {
      ...cms,
      reportTask: async (input) => {
        if (input.taskId === lost.taskId) throw new Error("connection reset");

        return reportTask(input);
      },
    },
    [adapterOf("p", { cancel: async () => ({ status: "succeeded" }) })],
  );

  await worker.tick();
  assert.deepEqual(cms.taskReports.map(({ taskId }) => taskId), [next.taskId]);
  assert.deepEqual(eventsOf("payment.task.report_failed").map(({ level, taskId, outcome }) => [level, taskId, outcome]), [["warn", lost.taskId, "retry"]]);

  const [summary] = log.entries.filter((entry) => entry.event === "payment.tasks.completed");

  assert.deepEqual([summary.claimed, summary.succeeded, summary.unreported], [2, 1, 1]);
});

test("a claim asks for as many tasks as fit in the lease", async () => {
  const cms = fakeCms({});

  await workerOf(cms, []).worker.tick();
  assert.deepEqual(cms.claims, [{ limit: 3, leaseMs: 120_000 }]);

  const quick = fakeCms({});

  await workerOf(quick, [], { adapterTimeoutMs: 10, cmsTimeoutMs: 10 }).worker.tick();
  assert.equal(quick.claims[0].limit, 20);
});

test("a full batch that stored something is followed at once", async () => {
  const full = fakeCms({ attempts: attemptsOf("p", 120) });
  const first = workerOf(full, [adapterOf("p", { inquiry: async () => paid })], { worker: { intervalMs: 50 } });

  first.worker.start();
  // One interval to the first pass; the next two must not wait for another.
  while (full.lists < 3) await sleep(2);
  assert.ok(full.reports.at(-1).at < 145, `the third pass followed after ${full.reports.at(-1).at} ms`);
  await first.worker.stop();
  assert.equal(full.reports.length, 120);

  // Nothing final: the attempts stay listed, so another pass at once would only repeat the questions.
  const open = attemptsOf("p", 60);
  const stuck = fakeCms({ attempts: open, listStuckAttempts: async () => ({ attempts: open.slice(0, 50) }) });
  const second = workerOf(stuck, [adapterOf("p", { inquiry: async () => ({ status: "pending" }) })]);

  second.worker.start();
  await second.worker.tick();
  assert.equal(second.worker.status().lastPass.more, false);
  await second.worker.stop();

  // A full claim of tasks that were all done says the same.
  const queue = fakeCms({ tasks: tasksOf("p", 10) });
  const third = workerOf(queue, [adapterOf("p", { cancel: async () => ({ status: "succeeded" }) })]);

  await third.worker.tick();
  assert.equal(third.worker.status().lastPass.more, true);
});

test("stop with a limit cuts off an inquiry but not a refund", async () => {
  const signals = {};
  const hang = (name) => (ctx) => {
    signals[name] = ctx.signal;

    return never();
  };
  const [open] = attemptsOf("v", 1, { status: "verifying" });
  const cms = fakeCms({ attempts: [...attemptsOf("i", 1), open], tasks: tasksOf("c", 1) });
  const { worker, log } = workerOf(cms, [adapterOf("i", { inquiry: hang("inquiry") }), adapterOf("v", { verify: hang("verify") }), adapterOf("c", { cancel: hang("cancel") })], {
    adapterTimeoutMs: 800,
  });
  const pass = worker.tick();

  while (Object.keys(signals).length < 3) await sleep(2);

  const from = performance.now();

  await worker.stop({ timeoutMs: 50 });
  assert.ok(performance.now() - from < 500);
  assert.equal(worker.status().state, "stopping");
  assert.deepEqual([signals.inquiry.aborted, signals.verify.aborted, signals.cancel.aborted], [true, false, false]);

  await pass;
  assert.equal(worker.status().state, "stopped");
  assert.deepEqual(cms.reports.map((r) => r.attemptId), [open.attemptId], "only the verify has a report");
  assert.equal(cms.taskReports[0].outcome, "retry", "the task still gets its report");
  assert.equal(log.entries.some((entry) => entry.level === "error"), false);
  assert.equal(log.entries.some((entry) => entry.event === "payment.provider.inquiry_failed" && entry.provider === "i"), false);
  assert.equal(log.entries.filter((entry) => entry.event === "payment.worker.stop_timed_out").length, 1);
  assert.equal(log.entries.find((entry) => entry.event === "payment.reconcile.completed").abandoned, 1);
});

test("a stop while CMS moves an attempt to verifying starts no verify", async () => {
  let moved;
  const begun = new Promise((resolve) => {
    moved = resolve;
  });
  let isBeginning = false;
  const cms = fakeCms({
    attempts: attemptsOf("v", 1),
    beginVerify: () => {
      isBeginning = true;

      return begun;
    },
  });
  // Without an answer of the test, `verify` fails and leaves a report.
  const { worker, eventsOf } = workerOf(cms, [adapterOf("v")]);
  const pass = worker.tick();

  while (!isBeginning) await sleep(2);
  await worker.stop({ timeoutMs: 20 });
  moved({ state: "verify" });
  await pass;
  assert.deepEqual(cms.reports, []);
  assert.equal(eventsOf("payment.provider.inquiry_failed").length, 0);
  assert.equal(eventsOf("payment.reconcile.completed")[0].abandoned, 1);
});

test("a hung CMS ends the pass at its deadline", async () => {
  const cms = fakeCms({ listStuckAttempts: never, claimTasks: never });
  const { worker, eventsOf } = workerOf(cms, [], { cmsTimeoutMs: 50 });
  const from = performance.now();

  await worker.tick();
  assert.ok(performance.now() - from < 1_000);
  assert.equal(worker.status().lastPass.outcome, "failure");
  assert.equal(eventsOf("payment.reconcile.failed").length, 1);
  assert.equal(eventsOf("payment.tasks.failed").length, 1);
});

test("status shows a failed pass", async () => {
  let isDown = true;
  const cms = fakeCms({
    listStuckAttempts: async () => {
      if (isDown) throw new Error("CMS is down");

      return { attempts: [] };
    },
  });
  const { worker } = workerOf(cms, []);

  await worker.tick();
  assert.equal(worker.status().lastPass.outcome, "failure");
  assert.equal(cms.claims.length, 1, "the tasks still run");
  isDown = false;
  await worker.tick();
  assert.equal(worker.status().lastPass.outcome, "success");
});

test("a pass that runs past its lease gives one warning", async () => {
  const cms = fakeCms({ attempts: attemptsOf("v", 30, { status: "verifying" }) });
  // Six rounds of 20 ms.
  const { worker, eventsOf } = workerOf(cms, [adapterOf("v", { verify: () => sleep(20).then(() => paid) })], { adapterTimeoutMs: 40, cmsTimeoutMs: 20, worker: { leaseMs: 61 } });

  await worker.tick();
  assert.equal(eventsOf("payment.worker.slow").length, 1);
});
