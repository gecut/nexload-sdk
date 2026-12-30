import { getEventListeners } from "node:events";
import process from "node:process";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { getHeapCodeStatistics, queryObjects } from "node:v8";

import { httpCheck } from "@nexload-sdk/healthcheck";
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";
import { createTestLogger } from "@nexload-sdk/logger/testing";
import { flushAfterCommit } from "@nexload-sdk/payload-hooks";

import { startApi } from "./api.mjs";
import { endByItself, logged, orderInput, say } from "./child.mjs";
import { startCms } from "./cms.mjs";
import { LIMITS } from "./shared.mjs";
import { downWebUrl, startWeb } from "./web.mjs";

const { values: { directory, scenario } } = parseArgs({ options: { directory: { type: "string" }, scenario: { type: "string" } } });
const isOutage = scenario === "outage";
const never = () => new Promise(() => {});

const { logger, entries } = createTestLogger({ level: "warn" });
const web = isOutage ? undefined : await startWeb();
const webUrl = web?.url ?? await downWebUrl();
let isCallbackHung = false;
const cms = await startCms({
  directory, logger, webUrl,
  async callback() {
    if (isOutage && !isCallbackHung) {
      isCallbackHung = true;
      await never();
    }
  },
});

let providerCalls = 0;
let callsAfterSignal = 0;
let onSend = () => {};
let closing;
const { health, lifetime, orders, sms, worker } = startApi({
  cmsUrl: cms.url, privateKey: cms.privateKey, serviceToken: cms.serviceToken, logger,
  intervalMs: scenario === "growth" ? 60_000 : 50,
  checks: [payloadHealthCheck(cms.payload, { collection: "orders" }), httpCheck("web", webUrl)],
  async send() {
    providerCalls += 1;
    if (closing) callsAfterSignal += 1;
    await onSend();

    return { status: "sent", messageId: `mock-${providerCalls}` };
  },
});

endByItself(() => ({ callsAfterSignal, log: logged(entries), tags: web && [...web.tags] }));

const countOf = async (collection, where) => (await cms.payload.count({ collection, ...(where && { where }) })).totalDocs;

/** What the database holds at the end, read before it closes. */
async function sayStored() {
  const { docs } = await cms.payload.find({ collection: "orders", sort: "-id", limit: 1 });

  say("stored", {
    callbacks: cms.counts.callbacks,
    claimed: await countOf("sms-messages", { status: { equals: "claimed" } }),
    lastOrder: docs[0]?.code,
    orders: await countOf("orders"),
  });
}

const shutdown = () => (closing ??= (async () => {
  const from = performance.now();
  const step = async (name, run) => {
    const result = await run();

    say("step", { name, ms: Math.round(performance.now() - from), result });
  };

  say("signal", { isPassRunning: worker.status().runningSince !== null });
  await step("readiness", () => health.setShutdownState(true, "SIGTERM"));
  await step("workers", () => Promise.all([worker.stop({ timeoutMs: LIMITS.workers })])); // every worker of the process, at the same time
  await step("records", () => sms.flush());
  await step("server", () => cms.closeServer());
  await step("callbacks", () => flushAfterCommit(cms.payload, { timeoutMs: LIMITS.callbacks }));
  await step("revalidator", () => cms.revalidator.flush({ timeoutMs: LIMITS.revalidator }));
  await sayStored();
  await step("database", () => cms.payload.destroy());
  await step("health", () => health.dispose());
  await web?.close();
})());

// `on` and not `once`: without a listener the second signal would end the process at once.
process.on("SIGTERM", shutdown);

let placed = 0;

async function placeOrder() {
  placed += 1;

  return orders.place(orderInput(placed), { signal: lifetime.signal });
}

let lastReport;

async function runRound() {
  const { id } = await placeOrder();

  lastReport = await health.run("readiness", { signal: lifetime.signal });
  await worker.tick();
  await sms.sendNow({ template: "order-placed", to: orderInput(placed).phone, tokens: { token: "now" } });
  await cms.payload.delete({ collection: "orders", id });
}

/**
 * Counts the objects that are left after a collection, and the bytes of the heap without compiled code: V8 goes on to
 * optimise functions for hundreds of rounds, which adds about 1 MB and is no leak.
 */
async function readHeap() {
  for (let i = 0; i < 4; i += 1) {
    globalThis.gc();
    // What a FinalizationRegistry holds goes away in a later turn, for example the entries of `fetch`.
    await setImmediate();
  }

  // Collects once more, and more thoroughly than `gc()`, so it comes before the bytes.
  const objects = queryObjects(Object, { format: "count" });
  const { bytecode_and_metadata_size: bytecode, code_and_metadata_size: machineCode } = getHeapCodeStatistics();

  return { heapUsed: process.memoryUsage().heapUsed - bytecode - machineCode, objects };
}

/** Counts what the process holds while it rests. */
async function takeSample() {
  const end = performance.now() + 10_000;

  while (await countOf("sms-messages", { status: { not_equals: "sent" } }) > 0) {
    if (performance.now() > end) throw new Error("A message is still not sent after 10 s");
    await sleep(20);
    await worker.tick();
  }
  await sms.flush();
  await flushAfterCommit(cms.payload);
  await cms.revalidator.flush();
  await sleep(150);

  const heap = await readHeap();
  const resources = process.getActiveResourcesInfo();
  const countResources = (kind) => resources.filter((name) => name === kind).length;

  say("sample", {
    ...heap,
    abortListeners: getEventListeners(lifetime.signal, "abort").length,
    callbacks: cms.counts.callbacks,
    health: Object.fromEntries(lastReport.checks.map(({ name, status }) => [name, status])),
    problems: entries.length,
    sent: providerCalls,
    signalListeners: { SIGTERM: process.listenerCount("SIGTERM"), SIGINT: process.listenerCount("SIGINT") },
    sockets: countResources("TCPSocketWrap"),
    timers: countResources("Timeout"),
  });
}

const scenarios = {
  /** 40 rounds to warm up and then 5 times 40 more, with a sample after each 40. */
  async growth() {
    worker.start();
    for (let part = 0; part < 6; part += 1) {
      for (let round = 0; round < 40; round += 1) await runRound();
      await takeSample();
    }
    await shutdown();
  },
  /** Orders come one after the other while the worker sends. The line `ready` comes during a send. */
  async busy() {
    onSend = async () => {
      if (providerCalls === 5) say("ready");
      await sleep(50);
    };
    worker.start();
    while (!closing) await placeOrder();
  },
  /** The provider, the web app and one callback never answer. The line `ready` comes during a send. */
  async outage() {
    for (let i = 0; i < 3; i += 1) await placeOrder();
    onSend = () => {
      say("ready");

      return never();
    };
    worker.start();
  },
};

await scenarios[scenario]();
