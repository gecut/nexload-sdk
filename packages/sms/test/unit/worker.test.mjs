import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";

import { defineSmsTemplates, mockSmsDescriptor, SmsError, smsContract } from "../../dist/index.js";
import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";
import { createFakeCms, privateKey } from "./fake-cms.mjs";

const templates = defineSmsTemplates([mockSmsDescriptor], { notice: { tokens: ["token"], providers: { mock: { template: "notice" } } } });

function serverWith(cms, options = {}) {
  const { entries, logger } = createTestLogger({ level: "debug" });
  const server = createSmsServer({ cms: { sms: cms.sms }, sealPrivateKeys: [privateKey], adapters: [mockSmsAdapter()], templates, logger, ...options });

  return { server, events: (name) => entries.filter((entry) => entry.event === name) };
}

/** `count` queued messages, each with its own receptor. */
const queue = (count) => Array.from({ length: count }, (_, index) => ({ receptor: `0912000${String(index).padStart(4, "0")}` }));
/** How often the provider got the message of each row. */
const sendsPerRow = (cms, outbox) => cms.rows.map((row) => outbox.filter((sent) => sent.receptor === row.receptor).length);
const statuses = (cms) => cms.rows.map((row) => row.status);
const refused = () => new Error("CMS is down");

/** One clock for CMS and the server. It moves only when a test moves it. */
function createClock(t) {
  let ms = 0;

  t.mock.method(performance, "now", () => ms);

  return { now: () => Date.parse("2026-01-01T00:00:00Z") + ms, advance: (by) => { ms += by; } };
}

/** Calls `before(input)` ahead of each report. It may throw, or make the report wait. */
function beforeReport(cms, before) {
  const report = cms.sms.reportMessage;

  cms.sms.reportMessage = async (input, options) => {
    await before(input);

    return report(input, options);
  };
}

async function until(condition) {
  while (!condition()) await sleep(2);
}

/**
 * An operations client whose requests a fake CMS answers. `onReport(input)` may answer a report first: with a `Response`, or by
 * throwing like `fetch`. It gets the signal as its second argument. `reports` holds the result of every report that was sent.
 */
function clientFor(cms, onReport, plugins = []) {
  const reports = [];
  const client = createOperationsClient({
    baseURL: "http://localhost:3000",
    operations: smsContract,
    plugins,
    fetch: async (url, init) => {
      const name = String(url).split("/").at(-1);
      const input = JSON.parse(init.body);

      if (name.startsWith("report")) {
        reports.push(input.result);

        const answer = await onReport(input, init.signal);

        if (answer) return answer;
      }

      const operation = Object.keys(cms.sms).find((key) => key.toLowerCase() === name.replaceAll("-", "").toLowerCase());

      return Response.json(await cms.sms[operation](input));
    },
  });

  return { client, reports };
}

/** The answer of CMS for an error that the contract does not define. */
const refusal = (status, code) => Response.json({ code, defined: false, message: code, status }, { status });

test("a claim that CMS never answers ends the pass", { timeout: 5_000 }, async () => {
  const cms = createFakeCms();
  let signal;

  cms.sms.claimMessages = (_input, options) => {
    signal = options.signal;

    return new Promise(() => {});
  };

  const { server, events } = serverWith(cms, { cmsTimeoutMs: 30 });

  await server.worker().tick();
  assert.equal(signal.aborted, true);
  assert.equal(events("sms.messages.failed").length, 1);
});

test("a report that CMS never answers ends at the deadline and is not repeated without the provider data", { timeout: 5_000 }, async () => {
  const cms = createFakeCms({ messages: [{}, {}] });
  const report = cms.sms.reportMessage;
  const reported = [];

  cms.sms.reportMessage = (input, options) => {
    reported.push(input.messageId);

    return input.messageId === "1" ? new Promise(() => {}) : report(input, options);
  };

  const { server, events } = serverWith(cms, { cmsTimeoutMs: 30 });

  await server.worker().tick();
  assert.deepEqual(reported, ["1", "2"]);
  assert.deepEqual(cms.rows.map((row) => row.status), ["claimed", "sent"]);
  assert.equal(events("sms.message.report_failed").length, 1);
  assert.equal(events("sms.message.report_retried").length, 0);
});

test("a report that ends in the timeout of the operations client is not repeated", { timeout: 5_000 }, async () => {
  const cms = createFakeCms({ messages: [{}] });
  const hang = (_input, signal) => new Promise((_, reject) => { signal.addEventListener("abort", () => reject(signal.reason)); });
  const { client, reports } = clientFor(cms, hang, [timeoutPlugin({ timeout: 30 })]);
  const { server, events } = serverWith({ sms: client.sms }, { cmsTimeoutMs: 2_000 });

  await server.worker().tick();
  assert.equal(reports.length, 1);
  assert.equal(events("sms.message.report_retried").length, 0);
  assert.equal(events("sms.message.report_failed").length, 1);
});

test("a report is not repeated when its data is not the reason of the failure", async () => {
  const failures = {
    "no connection": () => { throw new TypeError("fetch failed"); },
    "no permission": () => refusal(401, "UNAUTHORIZED"),
    "CMS restarts": () => new Response("Bad Gateway", { status: 502 }),
    "too many calls": () => refusal(429, "TOO_MANY_REQUESTS"),
  };

  for (const [when, fail] of Object.entries(failures)) {
    const cms = createFakeCms({ messages: [{}] });
    const { client, reports } = clientFor(cms, fail);
    const { server, events } = serverWith({ sms: client.sms });

    await server.worker().tick();
    assert.equal(reports.length, 1, when);
    assert.equal(events("sms.message.report_retried").length, 0, when);
    assert.equal(events("sms.message.report_failed").length, 1, when);
  }
});

test("a report that CMS refuses is repeated once without the provider data", async () => {
  const refusals = {
    validation: () => refusal(422, "INPUT_VALIDATION_FAILED"),
    size: () => refusal(413, "PAYLOAD_TOO_LARGE"),
    "size, refused by a proxy": () => new Response("<html>", { status: 413 }),
    "not stored": () => refusal(500, "INTERNAL_SERVER_ERROR"),
  };

  for (const [when, refuse] of Object.entries(refusals)) {
    const cms = createFakeCms({ messages: [{}] });
    const { client, reports } = clientFor(cms, ({ result }) => (result.providerData === undefined ? undefined : refuse()));
    const { server, events } = serverWith({ sms: client.sms });

    await server.worker().tick();
    assert.deepEqual(reports.map((result) => "providerData" in result), [true, false], when);
    assert.deepEqual([cms.rows[0].status, cms.rows[0].providerMessageId], ["sent", "mock-1"], when);
    assert.equal(events("sms.message.report_retried").length, 1, when);
  }
});

test("a problem of the provider setup spends no try", async () => {
  let time = Date.parse("2026-01-01T00:00:00Z");
  const cms = createFakeCms({ messages: [{}], now: () => time });
  const send = async () => { throw new SmsError("PROVIDER_ACCOUNT"); };
  const { server } = serverWith(cms, { adapters: [{ ...mockSmsAdapter(), send }] });

  for (let pass = 1; pass <= 5; pass++) {
    await server.worker().tick();
    assert.deepEqual([cms.rows[0].status, cms.rows[0].tries, cms.rows[0].heldTries], ["queued", 0, pass]);
    time = cms.rows[0].nextAttemptAt;
  }
});

test("a failed report is repeated before new work and nothing is sent twice", async () => {
  const cms = createFakeCms({ messages: queue(3) });
  const outbox = [];
  const order = [];
  let down = true;
  const claim = cms.sms.claimMessages;

  cms.sms.claimMessages = (input, options) => {
    order.push("claim");

    return claim(input, options);
  };
  beforeReport(cms, ({ messageId, claimedAt }) => {
    order.push(`${messageId} ${claimedAt}`);
    if (down) throw refused();
  });

  const { server, events } = serverWith(cms, { adapters: [mockSmsAdapter({ outbox })] });
  const worker = server.worker();

  await worker.tick();

  const claimedAt = cms.rows.map((row) => row.claimedAt);

  assert.deepEqual(statuses(cms), ["claimed", "claimed", "claimed"]);
  assert.equal(worker.status().lastPass.outcome, "failure");
  assert.equal(events("sms.message.report_failed").length, 3);
  down = false;
  order.length = 0;
  await worker.tick();
  assert.deepEqual(order, [`1 ${claimedAt[0]}`, `2 ${claimedAt[1]}`, `3 ${claimedAt[2]}`, "claim"]);
  assert.deepEqual(statuses(cms), ["sent", "sent", "sent"]);
  assert.deepEqual(cms.rows.map((row) => row.providerMessageId), ["mock-1", "mock-2", "mock-3"]);
  assert.deepEqual(sendsPerRow(cms, outbox), [1, 1, 1]);
  assert.equal(worker.status().lastPass.outcome, "success");
});

test("while CMS refuses reports, nothing new is claimed", async () => {
  const cms = createFakeCms({ messages: queue(1) });
  const { server, events } = serverWith(cms);
  const worker = server.worker();

  cms.fail("reportMessage", refused(), Infinity);

  for (let pass = 1; pass <= 3; pass++) {
    await worker.tick();
    assert.equal(cms.calls.claimMessages, 1);
    assert.equal(worker.status().lastPass.outcome, "failure");
  }

  assert.deepEqual(events("sms.report.repeat_failed").map(({ level, pending, messageIds }) => [level, pending, messageIds]), [["warn", 1, ["1"]], ["warn", 1, ["1"]]]);
});

test("one message that CMS always refuses does not stop the others", async () => {
  const cms = createFakeCms({ messages: queue(1) });
  const outbox = [];

  beforeReport(cms, ({ messageId }) => { if (messageId === "1") throw refused(); });

  const worker = serverWith(cms, { adapters: [mockSmsAdapter({ outbox })] }).server.worker();

  await worker.tick();
  cms.rows.push({ ...cms.rows[0], id: "2", receptor: "09121111111", status: "queued", claimedAt: null });

  for (let failures = 2; failures <= 4; failures++) {
    await worker.tick();
    assert.equal(cms.rows[1].status, "queued", `after ${failures} failures`);
  }

  await worker.tick();
  assert.deepEqual(statuses(cms), ["claimed", "sent"]);
  assert.deepEqual(sendsPerRow(cms, outbox), [1, 1]);
});

test("a message handed out again with a known result is reported, not sent", async (t) => {
  const clock = createClock(t);
  const cms = createFakeCms({ messages: queue(1), now: clock.now });
  const outbox = [];
  const reported = [];

  // CMS stores nothing for the first claim, whatever is reported.
  beforeReport(cms, ({ claimedAt, result }) => {
    reported.push([claimedAt, result.outcome]);
    if (claimedAt === "2026-01-01T00:00:00.000Z") throw refused();
  });

  const worker = serverWith(cms, { adapters: [mockSmsAdapter({ outbox })] }).server.worker();

  for (let pass = 1; pass <= 4; pass++) await worker.tick();
  clock.advance(60_001);
  await worker.tick();
  assert.deepEqual(reported.at(-1), ["2026-01-01T00:01:00.001Z", "sent"]);
  assert.deepEqual([cms.rows[0].status, cms.rows[0].providerMessageId], ["sent", "mock-1"]);
  assert.equal(outbox.length, 1);
});

test("a claim whose answer is lost does not send a known message again", async (t) => {
  const clock = createClock(t);
  const cms = createFakeCms({ messages: queue(5), now: clock.now });
  const outbox = [];
  const claim = cms.sms.claimMessages;
  let down = true;
  let losesAnswer = false;

  beforeReport(cms, () => { if (down) throw refused(); });
  cms.sms.claimMessages = async (input, options) => {
    const answer = await claim(input, options);

    if (losesAnswer) throw new DOMException("CMS did not answer.", "TimeoutError");

    return answer;
  };

  const worker = serverWith(cms, { adapters: [mockSmsAdapter({ outbox })] }).server.worker();

  // The outage lasts until no result holds up a new claim, and past the lease.
  for (let failures = 0; failures < 22; failures++) {
    clock.advance(2_000);
    losesAnswer = failures > 0;
    await worker.tick();
  }

  clock.advance(60_001);
  await worker.tick();
  assert.deepEqual(cms.rows.map((row) => row.claims > 1), Array(5).fill(true), "CMS renewed each claim");

  down = false;
  losesAnswer = false;
  await worker.tick();
  clock.advance(60_001);
  for (let pass = 1; pass <= 2; pass++) await worker.tick();
  assert.deepEqual(statuses(cms), Array(5).fill("sent"));
  assert.deepEqual(sendsPerRow(cms, outbox), Array(5).fill(1));
  assert.equal(worker.status().lastPass.outcome, "success");
});

test("a known retry spends no second try without a provider call", async (t) => {
  const clock = createClock(t);
  const cms = createFakeCms({ messages: queue(1), now: clock.now });
  const report = cms.sms.reportMessage;
  const mock = mockSmsAdapter();
  let sends = 0;
  const send = async (ctx) => {
    sends += 1;
    if (sends === 1) throw new SmsError("PROVIDER_ERROR");

    return mock.send(ctx);
  };

  // CMS stores every report of the first claim, but its answers are lost.
  cms.sms.reportMessage = async (input, options) => {
    const answer = await report(input, options);

    if (input.claimedAt === "2026-01-01T00:00:00.000Z") throw refused();

    return answer;
  };

  const worker = serverWith(cms, { adapters: [{ ...mock, send }] }).server.worker();

  for (let pass = 1; pass <= 5; pass++) await worker.tick();
  assert.deepEqual([cms.rows[0].status, cms.rows[0].tries, sends], ["queued", 1, 1]);
  clock.advance(30_000);
  await worker.tick();
  assert.deepEqual([cms.rows[0].status, cms.rows[0].tries, sends], ["sent", 2, 2]);
  await worker.tick();
  assert.equal(worker.status().lastPass.outcome, "success");
});

test("a known result is reported also when the worker is stopping", async () => {
  const cms = createFakeCms({ messages: queue(2) });
  const outbox = [];
  const claim = cms.sms.claimMessages;
  let worker;

  beforeReport(cms, ({ messageId }) => { if (messageId === "1" && cms.rows[0].claims === 1) throw refused(); });
  worker = serverWith(cms, { adapters: [mockSmsAdapter({ outbox })] }).server.worker();
  for (let pass = 1; pass <= 4; pass++) await worker.tick();

  // Both messages are due again, and `stop()` comes while CMS answers the claim.
  for (const row of cms.rows) Object.assign(row, { status: "queued", claimedAt: null });
  cms.sms.claimMessages = async (input, options) => {
    const answer = await claim(input, options);

    void worker.stop();

    return answer;
  };
  await worker.tick();
  assert.deepEqual(statuses(cms), ["sent", "queued"]);
  assert.deepEqual(sendsPerRow(cms, outbox), [1, 1]);
});

test("no send without enough lease", async (t) => {
  const clock = createClock(t);
  const cms = createFakeCms({ messages: queue(9), now: clock.now });
  const sentAt = [];
  const mock = mockSmsAdapter();
  const send = (ctx) => {
    sentAt.push(performance.now());

    return mock.send(ctx);
  };

  // Each report takes ten times the time that the batch size allows for it.
  beforeReport(cms, ({ result }) => { if (result.outcome !== "released") clock.advance(10_000); });

  const { server, events } = serverWith(cms, { adapters: [{ ...mock, send }] });

  await server.worker().tick();
  // The send at 60 s would have no lease, and the one at 50 s ends at 55 s at the latest.
  assert.deepEqual(sentAt, [0, 10_000, 20_000, 30_000, 40_000, 50_000]);
  assert.deepEqual(statuses(cms), [...Array(6).fill("sent"), ...Array(3).fill("queued")]);

  const [summary] = events("sms.messages.completed");

  assert.deepEqual([summary.level, summary.claimed, summary.sent, summary.skipped], ["warn", 9, 6, 3]);
});

test("two workers and a slow CMS: one provider call for each message", async (t) => {
  const clock = createClock(t);
  const cms = createFakeCms({ messages: queue(9), now: clock.now });
  const outbox = [];
  const adapters = [mockSmsAdapter({ outbox })];
  const second = serverWith(cms, { adapters }).server.worker();
  let first = true;

  beforeReport(cms, async () => {
    if (!first) return;

    // The sixth report reaches CMS as the lease ends. A seventh send would run without one.
    clock.advance(10_000);
    first = false;
    await second.tick();
    first = true;
  });
  await serverWith(cms, { adapters }).server.worker().tick();
  await second.tick();
  assert.deepEqual(sendsPerRow(cms, outbox), Array(9).fill(1));
  assert.deepEqual(statuses(cms), Array(9).fill("sent"));
});

test("a message that expired in the batch is not sent", async (t) => {
  for (const skewMs of [0, 600_000, -600_000]) {
    const clock = createClock(t);
    const now = () => clock.now() + skewMs;
    const [slow, timed] = queue(2);
    const cms = createFakeCms({ messages: [slow, { ...timed, expiresAt: now() + 50 }], now });
    const outbox = [];
    const mock = mockSmsAdapter({ outbox });
    const send = async (ctx) => {
      const result = await mock.send(ctx);

      clock.advance(80);

      return result;
    };
    const { server, events } = serverWith(cms, { adapters: [{ ...mock, send }] });

    await server.worker().tick();
    assert.deepEqual(cms.rows.map((row) => [row.status, row.lastError]), [["sent", null], ["failed", "EXPIRED"]], `skew ${skewMs}`);
    assert.deepEqual(sendsPerRow(cms, outbox), [1, 0]);
    assert.equal(events("sms.messages.completed")[0].failed, 1);
  }
});

test("stop gives unsent messages back", { timeout: 5_000 }, async () => {
  for (const refuses of [false, true]) {
    const cms = createFakeCms({ messages: queue(3) });
    const mock = mockSmsAdapter();
    let open;
    let sending;
    const gate = new Promise((resolve) => { open = resolve; });
    const started = new Promise((resolve) => { sending = resolve; });
    const send = async (ctx) => {
      sending();
      await gate;

      return mock.send(ctx);
    };

    // A CMS older than the outcome `released` refuses it.
    beforeReport(cms, ({ result }) => { if (refuses && result.outcome === "released") throw refused(); });

    const { server, events } = serverWith(cms, { adapters: [{ ...mock, send }] });
    const worker = server.worker();
    const pass = worker.tick();

    await started;

    const stopping = worker.stop();

    open();
    await Promise.all([pass, stopping]);
    assert.deepEqual(statuses(cms), refuses ? ["sent", "claimed", "claimed"] : ["sent", "queued", "queued"]);
    assert.deepEqual(events("sms.messages.release_failed").map(({ level, failed, messageIds }) => [level, failed, messageIds]), refuses ? [["warn", 2, ["2", "3"]]] : []);
    assert.equal(events("sms.worker.reports_lost").length, 0);
    assert.equal(worker.status().lastPass.outcome, "success");
  }
});

/** A pass over `count` messages that `stop()` meets in the first send. `onRelease(input)` runs ahead of each release. */
async function stopInFirstSend(cms, onRelease, options) {
  const mock = mockSmsAdapter();
  let worker;
  const send = async (ctx) => {
    void worker.stop();

    return mock.send(ctx);
  };

  beforeReport(cms, (input) => (input.result.outcome === "released" ? onRelease(input) : undefined));

  const { server, events } = serverWith(cms, { adapters: [{ ...mock, send }] });

  worker = server.worker(options);
  await worker.tick();

  return events("sms.messages.release_failed");
}

test("unsent messages are given back one after another", async () => {
  const cms = createFakeCms({ messages: queue(9) });
  let open = 0;
  let most = 0;

  const failures = await stopInFirstSend(cms, async () => {
    most = Math.max(most, ++open);
    await sleep(1);
    open -= 1;
  });

  assert.equal(most, 1);
  assert.deepEqual(statuses(cms), ["sent", ...Array(8).fill("queued")]);
  assert.deepEqual(failures, []);
});

test("giving back ends after 3 failures and names every message that waits for its lease", async () => {
  const cms = createFakeCms({ messages: queue(9) });
  const tried = [];

  const failures = await stopInFirstSend(cms, ({ messageId }) => {
    tried.push(messageId);
    if (messageId !== "3") throw refused();
  });

  assert.deepEqual(tried, ["2", "3", "4", "5"]);
  assert.deepEqual(statuses(cms), ["sent", "claimed", "queued", ...Array(6).fill("claimed")]);
  assert.deepEqual(failures.map(({ level, failed, messageIds }) => [level, failed, messageIds]), [["warn", 7, ["2", "4", "5", "6", "7", "8", "9"]]]);
});

test("a slow CMS cannot make giving back last longer than one lease", async (t) => {
  const clock = createClock(t);
  const cms = createFakeCms({ messages: queue(9), now: clock.now });

  const failures = await stopInFirstSend(cms, () => { clock.advance(20_000); }, { leaseMs: 60_000 });

  assert.deepEqual(statuses(cms), ["sent", ...Array(3).fill("queued"), ...Array(5).fill("claimed")]);
  assert.deepEqual(failures.map(({ failed, messageIds }) => [failed, messageIds]), [[5, ["5", "6", "7", "8", "9"]]]);
});

test("start repeats passes, and a full batch is followed at once", { timeout: 5_000 }, async () => {
  const cms = createFakeCms({ messages: queue(20) });
  const { server } = serverWith(cms);
  const worker = server.worker({ intervalMs: 60_000 });

  worker.start();
  await worker.tick();
  assert.equal(worker.status().lastPass.more, true);
  await until(() => statuses(cms).every((status) => status === "sent"));
  await worker.stop();
  assert.equal(cms.calls.claimMessages, 3);
  assert.equal(worker.status().lastPass.more, false);

  const repeated = serverWith(createFakeCms()).server.worker({ intervalMs: 5 });

  repeated.start();
  await until(() => repeated.status().lastPass !== null);

  const { startedAt } = repeated.status().lastPass;

  await until(() => repeated.status().lastPass.startedAt !== startedAt);
  await repeated.stop();
});

test("a full batch without progress waits the interval", { timeout: 5_000 }, async () => {
  const cms = createFakeCms({ messages: queue(20) });
  const send = async () => { throw new SmsError("PROVIDER_ERROR"); };
  const worker = serverWith(cms, { adapters: [{ ...mockSmsAdapter(), send }] }).server.worker({ intervalMs: 60_000 });

  worker.start();
  await worker.tick();
  assert.equal(worker.status().lastPass.more, false);
  await sleep(30);
  await worker.stop();
  assert.equal(cms.calls.claimMessages, 1);
});

test("a full batch with a failed report has no more work to follow at once", async () => {
  const cms = createFakeCms({ messages: queue(20) });
  const worker = serverWith(cms).server.worker();

  cms.fail("reportMessage", refused());
  await worker.tick();
  assert.equal(statuses(cms).filter((status) => status === "sent").length, 8);

  const { outcome, more } = worker.status().lastPass;

  assert.deepEqual({ outcome, more }, { outcome: "failure", more: false });
});

test("a hung CMS holds neither the schedule nor stop", { timeout: 5_000 }, async () => {
  const cms = createFakeCms();
  let claims = 0;

  cms.sms.claimMessages = () => {
    claims += 1;

    return new Promise(() => {});
  };

  const worker = serverWith(cms, { cmsTimeoutMs: 30 }).server.worker({ intervalMs: 5 });

  worker.start();
  await until(() => claims === 2);
  await worker.stop();
  assert.equal(worker.status().state, "stopped");
  assert.equal(worker.status().lastPass.outcome, "failure");
});

test("stop tries once more to report", async () => {
  const cms = createFakeCms({ messages: queue(1) });
  const { server, events } = serverWith(cms);
  const worker = server.worker();

  cms.fail("reportMessage", refused());
  await worker.tick();
  assert.equal(cms.rows[0].status, "claimed");
  await Promise.all([worker.stop(), worker.stop({ timeoutMs: 1_000 })]);
  assert.equal(cms.rows[0].status, "sent");
  assert.equal(cms.calls.reportMessage, 2);
  assert.equal(events("sms.worker.reports_lost").length, 0);
});

test("stop reports the other results when one fails", async () => {
  const cms = createFakeCms({ messages: queue(3) });
  const { server, events } = serverWith(cms);
  const worker = server.worker();
  let down = true;

  beforeReport(cms, ({ messageId }) => { if (down || messageId === "1") throw refused(); });
  await worker.tick();
  assert.deepEqual(statuses(cms), ["claimed", "claimed", "claimed"]);
  down = false;
  await worker.stop();
  assert.deepEqual(statuses(cms), ["claimed", "sent", "sent"]);
  assert.deepEqual(events("sms.worker.reports_lost").map(({ pending, messageIds }) => [pending, messageIds]), [[1, ["1"]]]);
});

test("stop with kept results and a CMS that never answers ends in time", { timeout: 5_000 }, async () => {
  const waits = {
    limit: () => [{ timeoutMs: 50 }],
    signal: () => [{ signal: AbortSignal.timeout(50) }],
    "no time": () => [{ timeoutMs: 0 }],
    "called twice": () => [{ timeoutMs: 50 }, { timeoutMs: 20 }],
  };

  for (const [when, options] of Object.entries(waits)) {
    const cms = createFakeCms({ messages: queue(2) });
    const { server, events } = serverWith(cms, { cmsTimeoutMs: 1_000 });
    const worker = server.worker();

    cms.fail("reportMessage", refused(), 2);
    await worker.tick();
    cms.sms.reportMessage = () => new Promise(() => {});

    const from = performance.now();

    await Promise.all(options().map((option) => worker.stop(option)));
    assert.ok(performance.now() - from < 500, when);

    const lost = events("sms.worker.reports_lost");

    assert.deepEqual(lost.map(({ level, pending, messageIds }) => [level, pending, messageIds]), [["error", 2, ["1", "2"]]], when);
  }
});

test("status, runPass and wrong times", async () => {
  const cms = createFakeCms({ messages: queue(1) });
  let passes = 0;
  const { server } = serverWith(cms);
  const runPass = async (pass) => {
    passes += 1;
    await pass();
  };
  const worker = server.worker({ intervalMs: 5, runPass });

  assert.deepEqual(worker.status(), { state: "idle", runningSince: null, lastPass: null });
  await worker.tick();
  assert.equal(passes, 1);
  assert.equal(cms.rows[0].status, "sent");
  worker.start();
  assert.equal(worker.status().state, "started");
  await until(() => passes === 2);
  await worker.stop();
  assert.equal(worker.status().state, "stopped");
  assert.deepEqual(Object.keys(worker.status().lastPass).sort(), ["durationMs", "more", "outcome", "startedAt"]);

  for (const name of ["intervalMs", "leaseMs"]) assert.throws(() => server.worker({ [name]: 2 ** 31 }), (error) => error instanceof RangeError && error.message.includes(name));
  for (const value of [0, -1, 1.5, Number.NaN]) assert.throws(() => server.worker({ intervalMs: value }), TypeError);
  assert.throws(() => server.worker({ leaseMs: 5_000 }), /leaseMs must be greater than the adapter timeout/);
  await assert.rejects(server.worker().stop({ timeoutMs: Number.NaN }), RangeError);
});

test("templates that throw cost a try, and the pass goes on", async () => {
  const cms = createFakeCms({ messages: queue(2) });
  let calls = 0;
  const broken = {
    ...templates,
    get(name) {
      calls += 1;
      if (calls === 1) throw new Error("broken");

      return templates.get(name);
    },
  };
  const { server, events } = serverWith(cms, { templates: broken });

  await server.worker().tick();

  assert.deepEqual(cms.rows.map(({ status, tries, lastError }) => [status, tries, lastError]), [["queued", 1, "PROVIDER_ERROR"], ["sent", 1, null]]);
  assert.equal(events("sms.delivery.crashed").length, 1);
});
