import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import process from "node:process";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { getLogContext, withLogContext } from "@nexload-sdk/logger";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createLane } from "../dist/lane.js";
import { advance } from "./clock.mjs";

const SENT = { status: "sent" };
const DOWN = { status: "retry", error: new Error("down") };

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const eventsOf = (entries, event) => entries.filter((e) => e.event === event);
const numbered = (from, to) =>
  Array.from({ length: to - from + 1 }, (_, i) => `t${from + i}`);

/** The targets of one committed change. */
function change(tags, { expire = [], meta = {}, paths = [], traceIds = [] } = {}) {
  return {
    tags: new Set(tags),
    expire: new Set(expire),
    paths: new Map(paths.map((path) => [`|${path}`, { path }])),
    meta,
    traceIds: new Set(traceIds),
  };
}

/** A lane on the mock clock. `answer(batch, number, context)` gives the outcome of each request. */
function setup(t, answer = () => SENT, options = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { logger, entries } = createTestLogger();
  const requests = [];
  const load = { open: 0, peak: 0 };
  const lane = createLane({
    logger,
    retries: 2,
    retryForMs: 60_000,
    transport: async (batch, meta, context) => {
      requests.push({
        at: Date.now(),
        batch,
        meta,
        context,
        logContext: getLogContext(),
      });
      load.open += 1;
      load.peak = Math.max(load.peak, load.open);

      try {
        return await answer(batch, requests.length, context);
      } finally {
        load.open -= 1;
      }
    },
    ...options,
  });

  return {
    entries,
    lane,
    load,
    requests,
    sentTags: () => requests.map(({ batch }) => batch.tags),
  };
}

test("300 batches during one slow request become one more request", async (t) => {
  const { entries, lane, load, sentTags } = setup(t, async () => {
    await wait(200);

    return SENT;
  });

  for (let i = 0; i < 300; i += 1) {
    lane.push(change([`p${i % 20}`, "catalog", "home"]));
  }
  await advance(t, 400);
  await lane.idle();

  assert.equal(sentTags().length, 2);
  assert.equal(load.peak, 1);
  assert.equal(new Set(sentTags().flat()).size, 22);
  assert.equal(sentTags()[1].length, 22);
  assert.deepEqual(
    eventsOf(entries, "revalidate.batch.flushed").map((e) => e.tagCount),
    [3, 22],
  );
  assert.equal(lane.givenUp, 0);
});

test("the first batch leaves in the same turn as the push", (t) => {
  const { lane, requests } = setup(t);

  lane.push(change(["a"], { expire: ["a"], paths: ["/shop"] }));

  assert.deepEqual(
    requests.map(({ batch }) => batch),
    [{ tags: ["a"], paths: [{ path: "/shop" }], expire: ["a"] }],
  );
});

test("a change without targets sends nothing", async (t) => {
  const { entries, lane, requests } = setup(t);

  lane.push(change([]));
  await lane.idle();

  assert.deepEqual(requests, []);
  assert.deepEqual(entries, []);
});

test("a web app that is down for 30 s gets everything", async (t) => {
  const { entries, lane, requests } = setup(t, () =>
    Date.now() < 30_000 ? DOWN : SENT,
  );

  for (const tag of ["at-0", "at-10", "at-20"]) {
    lane.push(change([tag]));
    await advance(t, 10_000);
  }
  await advance(t, 6000);
  await lane.idle();

  const arrived = requests
    .filter(({ at }) => at >= 30_000)
    .flatMap(({ batch }) => batch.tags);
  assert.deepEqual(arrived.toSorted(), ["at-0", "at-10", "at-20"]);
  assert.ok(entries.every(({ level }) => level !== "error"));
  assert.equal(lane.givenUp, 0);
});

test("the lane gives up after 60 s, once, and keeps no timer", async (t) => {
  const { entries, lane, requests } = setup(t, () => DOWN);
  const timers = t.mock.method(globalThis, "setTimeout").mock;
  const settled = [];

  lane.push(change(["a", "b"], { paths: ["/shop"] }));
  void lane.idle().then(() => settled.push(Date.now()));
  await advance(t, 59_990);
  assert.deepEqual(eventsOf(entries, "revalidate.batch.flushed"), []);
  assert.deepEqual(settled, []);
  await advance(t, 5200);

  const flushed = eventsOf(entries, "revalidate.batch.flushed");
  assert.equal(flushed.length, 1);
  assert.equal(flushed[0].level, "error");
  assert.equal(flushed[0].outcome, "failed");
  assert.equal(flushed[0].tagCount, 2);
  assert.equal(flushed[0].pathCount, 1);
  assert.equal(flushed[0].err.message, "down");
  assert.equal(settled.length, 1);
  assert.equal(lane.givenUp, 3);
  // The last request is not followed by a pause, so each pause has ended and nothing is left on the clock.
  assert.equal(timers.callCount(), requests.length - 1);

  const { length } = requests;
  await advance(t, 20_000, 1000);
  assert.equal(requests.length, length);
});

test("retryForMs: 0 gives up after `retries` more requests", async (t) => {
  const { entries, lane, requests } = setup(t, () => DOWN, { retryForMs: 0 });

  lane.push(change(["a"]));
  await advance(t, 1000);
  await lane.idle();
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map(({ context }) => context.attempt),
    [1, 2, 3],
  );
  assert.equal(eventsOf(entries, "revalidate.batch.flushed").length, 1);

  // The pauses of the next change begin at the shortest one again.
  lane.push(change(["b"]));
  await advance(t, 1000);
  await lane.idle();
  assert.equal(requests.length, 6);
});

test("a target that arrives late has its own 60 s", async (t) => {
  const { entries, lane, requests } = setup(t, () =>
    Date.now() < 100_000 ? DOWN : SENT,
  );

  lane.push(change(["early"]));
  await advance(t, 50_000);
  lane.push(change(["late"]));
  await advance(t, 56_000);
  await lane.idle();

  const arrived = requests
    .filter(({ at }) => at >= 100_000)
    .flatMap(({ batch }) => batch.tags);
  assert.deepEqual(arrived, ["late"]);
  assert.equal(lane.givenUp, 1);
  assert.deepEqual(
    eventsOf(entries, "revalidate.batch.flushed").map((e) => [
      e.outcome,
      e.tagCount,
    ]),
    [
      ["failed", 1],
      ["ok", 1],
    ],
  );
});

test("a large change that arrives late in an outage has its own 60 s", async (t) => {
  const { lane, requests } = setup(t, () =>
    Date.now() < 100_000 ? DOWN : SENT,
  );

  lane.push(change(["early"]));
  await advance(t, 50_000, 50);
  lane.push(change(numbered(1, 2000)));
  await advance(t, 56_000, 50);
  await lane.idle();

  const arrived = requests
    .filter(({ at }) => at >= 100_000)
    .flatMap(({ batch }) => batch.tags);
  assert.deepEqual(arrived.toSorted(), numbered(1, 2000).toSorted());
  assert.equal(lane.givenUp, 1);
});

test("a target that a new change asks for again starts its 60 s again", async (t) => {
  const { lane, requests } = setup(t, () =>
    Date.now() < 100_000 ? DOWN : SENT,
  );

  lane.push(change(["a"], { expire: ["a"] }));
  await advance(t, 50_000);
  lane.push(change(["a"]));
  await advance(t, 56_000);
  await lane.idle();

  assert.deepEqual(requests.at(-1).batch, {
    tags: ["a"],
    paths: [],
    expire: ["a"],
  });
  assert.equal(lane.givenUp, 0);
});

test("a large change to a web app that is down ends after 60 s too", async (t) => {
  // 40 requests of 50 tags: there is no time to try each of them more than once.
  const { entries, lane, requests } = setup(t, () => DOWN);

  lane.push(change(numbered(1, 2000)));
  await advance(t, 66_000, 50);
  await lane.idle();

  assert.equal(lane.givenUp, 2000);
  assert.deepEqual(
    eventsOf(entries, "revalidate.batch.flushed").map((e) => [
      e.outcome,
      e.tagCount,
    ]),
    [["failed", 2000]],
  );
  assert.ok(requests.length < 40);
});

test("canRetry tells if a target of the request would be kept", async (t) => {
  const kept = [];
  const { lane } = setup(
    t,
    (_batch, _number, { canRetry }) => {
      kept.push(canRetry());

      return DOWN;
    },
    { retryForMs: 1000 },
  );

  lane.push(change(["a"]));
  await advance(t, 3000);
  await lane.idle();

  // At about 0, 0.25, 0.7 and 1.5 s.
  assert.deepEqual(kept, [true, true, true, false]);
});

test("a request for a target that came again meanwhile can be retried", async (t) => {
  const kept = [];
  const { lane } = setup(
    t,
    async (_batch, _number, { canRetry }) => {
      await wait(100);
      kept.push(canRetry());

      return DOWN;
    },
    { retries: 0, retryForMs: 0 },
  );

  lane.push(change(["a"]));
  lane.push(change(["a"]));
  await advance(t, 1000);
  await lane.idle();

  assert.deepEqual(kept, [true, false]);
  assert.equal(lane.givenUp, 1);
});

for (const retryForMs of [0, 100]) {
  test(`a target that comes while the web app is down has all its attempts, retryForMs ${retryForMs}`, async (t) => {
    const { lane, requests } = setup(t, () => DOWN, { retryForMs });

    lane.push(change(["early"]));
    await advance(t, 310);
    assert.equal(requests.length, 2);
    lane.push(change(["late"]));
    await advance(t, 5000);
    await lane.idle();

    const countOf = (tag) =>
      requests.filter(({ batch }) => batch.tags.includes(tag)).length;
    assert.deepEqual([countOf("early"), countOf("late")], [3, 3]);
  });
}

test("a short outage after 60 s loses nothing of a large change", async (t) => {
  // 200 requests of 500 ms, so most targets are older than 60 s before their first request.
  const isDown = () => Date.now() >= 62_000 && Date.now() < 65_000;
  const { entries, lane, requests } = setup(t, async () => {
    if (isDown()) {
      return DOWN;
    }
    await wait(500);

    return SENT;
  });

  lane.push(change(numbered(1, 10_000)));
  await advance(t, 115_000, 50);
  await lane.idle();

  assert.ok(requests.filter(({ context }) => context.attempt > 1).length >= 3);
  assert.equal(lane.givenUp, 0);
  assert.ok(entries.every(({ level }) => level !== "error"));
});

test("an answer ends the outage that counts against targets that were never sent", async (t) => {
  // Down for 40 s, back for 10 s, and down for 40 s again.
  const isUp = () =>
    (Date.now() >= 40_000 && Date.now() < 50_000) || Date.now() >= 90_000;
  const { lane } = setup(t, async () => {
    if (!isUp()) {
      return DOWN;
    }
    await wait(500);

    return SENT;
  });

  lane.push(change(numbered(1, 5000)));
  await advance(t, 150_000, 50);
  await lane.idle();

  assert.equal(lane.givenUp, 0);
});

test("retries: 0 gives up only the request that failed after 60 s", async (t) => {
  let failures = 0;
  const { lane, requests } = setup(
    t,
    async () => {
      if (Date.now() >= 61_000 && failures === 0) {
        failures += 1;

        return DOWN;
      }
      await wait(500);

      return SENT;
    },
    { retries: 0 },
  );

  lane.push(change(numbered(1, 10_000)));
  await advance(t, 110_000, 50);
  await lane.idle();

  assert.equal(requests.length, 200);
  assert.equal(lane.givenUp, 50);
});

test("retries: 0 and retryForMs: 0 send each target once", async (t) => {
  const { lane, sentTags } = setup(
    t,
    (_batch, number) => (number === 1 ? DOWN : SENT),
    { retries: 0, retryForMs: 0 },
  );

  lane.push(change(numbered(1, 120)));
  await advance(t, 1000);
  await lane.idle();

  assert.deepEqual(sentTags(), [
    numbered(1, 50),
    numbered(51, 100),
    numbered(101, 120),
  ]);
  assert.equal(lane.givenUp, 50);
});

test("retryForMs: 0 gives each target its attempts, and the pauses stay as short as in send()", async (t) => {
  const { lane, requests } = setup(t, () => DOWN, { retryForMs: 0 });

  lane.push(change(numbered(1, 1000)));
  // 20 requests with three attempts each: a pause of 300, 500 and 900 ms at most.
  await advance(t, 20 * 1700, 50);

  assert.equal(lane.isIdle, true);
  assert.equal(requests.length, 60);
  assert.equal(lane.givenUp, 1000);
});

test("a failed request of a very large change does not stop the lane", async (t) => {
  // More targets than a function call can have arguments.
  const { lane, requests } = setup(
    t,
    (_batch, number) => (number === 1 ? DOWN : SENT),
    { retries: 0, retryForMs: 0 },
  );

  lane.push(change(numbered(1, 130_000)));
  await advance(t, 500);
  await lane.idle();
  assert.equal(lane.isIdle, true);

  lane.push(change(["next"]));
  await lane.idle();
  assert.deepEqual(requests.at(-1).batch.tags, ["next"]);
});

test("an unexpected error in a round does not stop the lane for good", async (t) => {
  const { logger } = createTestLogger();
  let isBroken = true;
  const info = (...args) => {
    if (isBroken) {
      throw new Error("log broken");
    }
    logger.info(...args);
  };
  const { lane, requests } = setup(t, undefined, {
    logger: Object.assign(Object.create(logger), { info }),
  });

  lane.push(change(["a"]));
  await assert.rejects(lane.idle(), /log broken/);
  assert.equal(lane.isIdle, true);

  isBroken = false;
  lane.push(change(["b"]));
  await lane.idle();
  assert.deepEqual(requests.map(({ batch }) => batch.tags), [["a"], ["b"]]);
});

test("an unexpected error in a round is no unhandled rejection when nobody waits", async (t) => {
  const { logger } = createTestLogger();
  const unhandled = t.mock.fn();
  const info = () => {
    throw new Error("log broken");
  };
  const { lane } = setup(t, undefined, {
    logger: Object.assign(Object.create(logger), { info }),
  });

  process.on("unhandledRejection", unhandled);
  t.after(() => process.off("unhandledRejection", unhandled));
  lane.push(change(["a"]));
  await advance(t, 50);

  assert.equal(lane.isIdle, true);
  assert.equal(unhandled.mock.callCount(), 0);
});

test("an answer makes the next pause short again", async (t) => {
  const { lane, requests } = setup(t, (batch) =>
    batch.tags.includes("bad") ? DOWN : SENT,
  );

  lane.push(change(["bad", ...numbered(1, 49)]));
  await advance(t, 14_000);
  const before = requests.length;
  // Too many for the same request, so one of them is delivered.
  lane.push(change(numbered(101, 150)));
  await advance(t, 6000);

  const [delivered, failed, next] = requests.slice(before);
  assert.deepEqual(delivered.batch.tags, numbered(101, 150));
  assert.ok(failed.batch.tags.includes("bad"));
  assert.ok(next.at - failed.at <= 310, `${next.at - failed.at} ms`);

  await advance(t, 60_000, 50);
  await lane.idle();
});

test("a permanent error is not retried and the other chunks go on", async (t) => {
  const error = new Error("refused");
  const { entries, lane, sentTags } = setup(t, (_batch, number) =>
    number === 1 ? { status: "failed", error } : SENT,
  );

  lane.push(change(numbered(1, 120)));
  await lane.idle();

  assert.deepEqual(sentTags(), [
    numbered(1, 50),
    numbered(51, 100),
    numbered(101, 120),
  ]);
  assert.equal(lane.givenUp, 50);
  assert.deepEqual(
    eventsOf(entries, "revalidate.batch.flushed")
      .map((e) => [e.outcome, e.level, e.tagCount, e.err?.message])
      .toSorted(),
    [
      ["failed", "error", 50, "refused"],
      ["ok", "info", 70, undefined],
    ],
  );
});

test("the chunk that fails goes to the end", async (t) => {
  const { lane, sentTags } = setup(t, (_batch, number) =>
    number === 1 ? DOWN : SENT,
  );

  lane.push(change(numbered(1, 120)));
  await advance(t, 310);
  await lane.idle();

  assert.deepEqual(sentTags()[1], numbered(51, 100));
  assert.deepEqual(
    sentTags().slice(1).flat().toSorted(),
    numbered(1, 120).toSorted(),
  );
});

test("requests that always fail do not keep the paths behind them", async (t) => {
  // Tags come before paths in a batch, so without an order of its own the first request would always be the same one.
  const paths = Array.from({ length: 50 }, (_, i) => `/${i}`);
  const { lane, requests } = setup(t, (batch) =>
    batch.tags.length > 0 ? DOWN : SENT,
  );

  lane.push(change(numbered(1, 100), { paths }));
  await advance(t, 1500);

  const sent = requests.filter(({ batch }) => batch.paths.length > 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].batch.paths.length, 50);

  await advance(t, 65_000, 50);
  await lane.idle();
  assert.equal(lane.givenUp, 100);
});

const REFUSED = { status: "failed", error: new Error("refused") };

for (const { outcome, order } of [DOWN, REFUSED].flatMap((outcome) =>
  ["failed request expires", "waiting change expires"].map((order) => ({
    outcome,
    order,
  })),
)) {
  test(`expire survives a merge with a chunk that failed, ${outcome.status}, ${order}`, async (t) => {
    const { lane, requests } = setup(t, async (_batch, number) => {
      await wait(100);

      return number === 1 ? outcome : SENT;
    });
    const [first, second] =
      order === "failed request expires" ? [["a"], []] : [[], ["a"]];

    lane.push(change(["a"], { expire: first }));
    await advance(t, 50);
    lane.push(change(["a", "b"], { expire: second }));
    await advance(t, 1000);
    await lane.idle();

    assert.deepEqual(
      requests.slice(1).map(({ batch }) => batch),
      [{ tags: ["a", "b"], paths: [], expire: ["a"] }],
    );
    // The later request delivered it, so nothing is lost.
    assert.equal(lane.givenUp, 0);
  });
}

test("above the bound the oldest targets are dropped with a warning", async (t) => {
  const { entries, lane, sentTags } = setup(
    t,
    async () => {
      await wait(100);

      return SENT;
    },
    { maxWaiting: 10 },
  );

  lane.push(change(["first"]));
  lane.push(change(["t1", "t2", "t3"], { meta: { collection: "products" } }));
  // Asked for again, so it is not the oldest any more.
  lane.push(change(["t1"]));
  lane.push(change(numbered(4, 12)));
  await advance(t, 200);
  await lane.idle();

  assert.deepEqual(sentTags(), [["first"], ["t1", ...numbered(4, 12)]]);
  const dropped = eventsOf(entries, "revalidate.batch.dropped");
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].level, "warn");
  assert.equal(dropped[0].reason, "queue_full");
  assert.equal(dropped[0].tagCount, 2);
  assert.equal(dropped[0].collection, "products");
  assert.equal(lane.givenUp, 2);
});

test("5,000 documents of one transaction all arrive", async (t) => {
  const tags = [
    ...numbered(1, 5000),
    ...Array.from({ length: 5000 }, (_, i) => `id:${i}`),
    "catalog",
    "home",
  ];
  const { entries, lane, load, sentTags } = setup(t);

  lane.push(change(tags));
  await lane.idle();

  assert.equal(sentTags().length, 201);
  assert.equal(load.peak, 1);
  assert.deepEqual(sentTags().flat(), tags);
  assert.deepEqual(
    entries.map((e) => [e.event, e.tagCount]),
    [["revalidate.batch.flushed", 10_002]],
  );
});

test("one change above the bound is sent whole when nothing is under way", async (t) => {
  const { entries, lane, sentTags } = setup(t, undefined, { maxWaiting: 10 });

  lane.push(change(numbered(1, 12)));
  await lane.idle();

  assert.deepEqual(sentTags(), [numbered(1, 12)]);
  assert.deepEqual(eventsOf(entries, "revalidate.batch.dropped"), []);
});

test("the bound holds again when a large change comes back from a failed request", async (t) => {
  const { entries, lane } = setup(
    t,
    (_batch, number) => (number === 1 ? DOWN : SENT),
    { maxWaiting: 10 },
  );

  lane.push(change(numbered(1, 12)));
  await advance(t, 500);
  await lane.idle();

  assert.equal(lane.givenUp, 2);
  assert.deepEqual(
    entries.map(({ event, tagCount }) => [event, tagCount]),
    [
      ["revalidate.batch.dropped", 2],
      ["revalidate.batch.flushed", 10],
    ],
  );
});

test("a request carries the trace ID of its change, and a merged one lists all", async (t) => {
  const { entries, lane, requests } = setup(t, async () => {
    await wait(100);

    return SENT;
  });

  lane.push(change(["a"], { traceIds: ["trace-a"] }));
  lane.push(change(["b"], { traceIds: ["trace-b"] }));
  lane.push(change(["c"], { traceIds: ["trace-c"] }));
  await advance(t, 300);
  lane.push(change(["d"]));
  await advance(t, 100);
  await lane.idle();

  assert.deepEqual(
    requests.map(({ logContext }) => logContext),
    [{ traceId: "trace-a" }, { traceId: "trace-b" }, {}],
  );
  assert.deepEqual(
    eventsOf(entries, "revalidate.batch.flushed").map((e) => [
      e.traceId,
      e.traceIds,
    ]),
    [
      ["trace-a", undefined],
      ["trace-b", ["trace-b", "trace-c"]],
      [undefined, undefined],
    ],
  );
});

test("a target keeps at most ten trace IDs", async (t) => {
  const { entries, lane } = setup(t, async () => {
    await wait(100);

    return SENT;
  });

  lane.push(change(["first"]));
  for (let i = 0; i < 30; i += 1) {
    lane.push(change(["a"], { traceIds: [`trace-${i}`] }));
  }
  await advance(t, 200);
  await lane.idle();

  const [, merged] = eventsOf(entries, "revalidate.batch.flushed");
  assert.equal(merged.traceIds.length, 10);
});

test("the lane does not run in the context of the request that started it", async (t) => {
  const { entries, lane, requests } = setup(t, async () => {
    await wait(100);

    return SENT;
  });

  withLogContext({ userId: "u1", traceId: "trace-a" }, () => {
    lane.push(change(["a"], { traceIds: ["trace-a"] }));
  });
  withLogContext({ userId: "u2" }, () => lane.push(change(["b"])));
  await advance(t, 200);
  await lane.idle();

  assert.deepEqual(
    requests.map(({ logContext }) => logContext),
    [{ traceId: "trace-a" }, {}],
  );
  assert.ok(entries.length === 2 && entries.every((e) => !("userId" in e)));
});

test("a transport that throws counts as failed", async (t) => {
  const { entries, lane, requests } = setup(t, (_batch, number) => {
    if (number === 1) {
      throw new Error("broken");
    }

    return SENT;
  });

  lane.push(change(["a"]));
  await lane.idle();
  assert.equal(requests.length, 1);
  assert.equal(lane.givenUp, 1);
  assert.equal(
    eventsOf(entries, "revalidate.batch.flushed")[0].err.message,
    "broken",
  );

  lane.push(change(["b"]));
  await lane.idle();
  await setImmediate();
  assert.equal(requests.length, 2);
  assert.equal(lane.givenUp, 1);
});

/**
 * Runs `late-flush.mjs` for a web app that is down. `goUp()` lets the web app answer. `ended` resolves to
 * the exit code, the signal, and the time from the call of `flush()` that gave up, or from the start.
 */
async function startLateFlush(t, scenario) {
  const tags = [];
  let isUp = false;
  const server = createServer(async (request, response) => {
    let body = "";

    for await (const chunk of request) body += chunk;
    tags.push(...JSON.parse(body).tags);
    response.end();
  });

  // While it is down, it ends each connection without an answer. It keeps its port, because another server of this machine
  // can take a port that is free again, and would then answer.
  server.on("connection", (socket) => {
    if (!isUp) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const file = fileURLToPath(new URL("late-flush.mjs", import.meta.url));
  const child = spawn(
    process.execPath,
    [file, `http://127.0.0.1:${server.address().port}`, scenario],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  // Less than the 60 s of the retries, so a process that waits for them ends with a signal.
  const limit = setTimeout(() => child.kill("SIGKILL"), 10_000);
  let output = "";
  let flushedAt = performance.now();
  const flushed = new Promise((resolve) => {
    child.stdout.setEncoding("utf8").on("data", (text) => {
      output += text;
      if (text.includes("flushed")) {
        flushedAt = performance.now();
        resolve();
      }
    });
  });
  const ended = once(child, "close").then(([code, signal]) => {
    clearTimeout(limit);

    return { code, ms: performance.now() - flushedAt, output, signal };
  });

  t.after(async () => {
    child.kill("SIGKILL");
    await ended;
    server.close();
  });

  return {
    ended,
    flushed,
    goUp() {
      isUp = true;
    },
    tags,
  };
}

test("after a flush that reached its limit, a waiting retry does not keep the process alive", async (t) => {
  const { ended } = await startLateFlush(t, "flush");
  const { ms, ...result } = await ended;

  assert.deepEqual(result, { code: 0, output: "flushed: false\n", signal: null });
  assert.ok(ms < 3000, `${ms} ms`);
});

test("a change whose transaction ends after such a flush does not keep the process alive", async (t) => {
  const { ended } = await startLateFlush(t, "open-transaction");
  const { ms, ...result } = await ended;

  assert.deepEqual(result, { code: 0, output: "flushed: false\n", signal: null });
  assert.ok(ms < 3000, `${ms} ms`);
});

test("without a flush the process waits until the web app is back", async (t) => {
  const { ended, goUp, tags } = await startLateFlush(t, "no-flush");

  await wait(1000);
  goUp();

  const { code, output, signal } = await ended;

  assert.deepEqual({ code, output, signal }, { code: 0, output: "", signal: null });
  assert.deepEqual(tags, ["first"]);
});

test("a change after such a flush is delivered again", async (t) => {
  const { ended, flushed, goUp, tags } = await startLateFlush(t, "change-after-flush");

  await flushed;
  await wait(500);
  goUp();

  const { code, signal } = await ended;

  assert.deepEqual({ code, signal }, { code: 0, signal: null });
  assert.deepEqual(tags.toSorted(), ["first", "second"]);
});
