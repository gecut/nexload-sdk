import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";

import { defineSmsTemplates, isSmsError, mockSmsDescriptor, smsContract } from "../../dist/index.js";
import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";
import { createFakeCms, privateKey } from "./fake-cms.mjs";

const templates = defineSmsTemplates([mockSmsDescriptor], {
  otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" } } },
  notice: { tokens: ["token"], providers: { mock: { template: "notice" } } },
});
const notice = { template: "notice", to: "09121234567", tokens: { token: "A" } };

function serverWith(cms, options = {}) {
  const { entries, logger } = createTestLogger({ level: "debug" });
  const server = createSmsServer({ cms: { sms: cms.sms }, sealPrivateKeys: [privateKey], adapters: [mockSmsAdapter()], templates, logger, ...options });

  return { server, events: (name) => entries.filter((entry) => entry.event === name) };
}

/** Makes `recordImmediate` of a fake CMS wait for `before` first. */
function delayRecord(cms, before) {
  const record = cms.sms.recordImmediate;

  cms.sms.recordImmediate = async (input, options) => {
    await before(options);

    return record(input, options);
  };
}

/** A promise that a test resolves by hand. */
function createGate() {
  let open;
  const opened = new Promise((resolve) => { open = resolve; });

  return { open, opened };
}

test("a CMS that never answers ends sendNow", { timeout: 5_000 }, async () => {
  const cms = createFakeCms();
  let signal;

  cms.sms.getActiveProvider = (_input, options) => {
    signal = options.signal;

    return new Promise(() => {});
  };

  const { server } = serverWith(cms, { cmsTimeoutMs: 30 });

  await assert.rejects(server.sendNow(notice), (error) => {
    assert.equal(error instanceof Error, true);
    assert.equal(error.name, "TimeoutError");
    assert.equal(error.message, "CMS did not answer within 30 ms.");
    assert.equal(isSmsError(error), false);

    return true;
  });
  assert.equal(signal.aborted, true);
});

test("the deadline ends the request of the operations client", { timeout: 5_000 }, async () => {
  let ended = false;
  const client = createOperationsClient({
    baseURL: "http://localhost:3000",
    operations: smsContract,
    fetch: (_url, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => {
          ended = true;
          reject(init.signal.reason);
        });
      }),
  });

  await assert.rejects(serverWith({ sms: client.sms }, { cmsTimeoutMs: 30 }).server.sendNow(notice), { name: "TimeoutError" });
  assert.equal(ended, true);
});

test("a slow log write does not hold the answer, and flush waits for it", { timeout: 5_000 }, async () => {
  const cms = createFakeCms();
  const gate = createGate();

  delayRecord(cms, () => gate.opened);

  const { server, events } = serverWith(cms, { recordWaitMs: 20 });

  // The write cannot end before the gate opens, so an answer here did not wait for it.
  assert.deepEqual(await server.sendNow(notice), { messageId: "mock-1" });
  assert.equal(cms.rows.length, 0);

  let flushed = false;
  const flush = server.flush().then(() => { flushed = true; });

  await sleep(20);
  assert.equal(flushed, false);
  gate.open();
  await flush;
  assert.equal(cms.rows[0].providerMessageId, "mock-1");
  assert.equal(events("sms.immediate.record_failed").length, 0);
});

test("a log write that ends in time is there when sendNow answers", async () => {
  const cms = createFakeCms();

  delayRecord(cms, () => sleep(20));
  // The default wait is one second.
  await serverWith(cms).server.sendNow(notice);
  assert.equal(cms.rows.length, 1);
});

test("recordWaitMs Infinity waits longer than the default", { timeout: 5_000 }, async () => {
  const cms = createFakeCms();
  const started = createGate();
  const gate = createGate();

  delayRecord(cms, () => (started.open(), gate.opened));

  let answered = false;
  const send = serverWith(cms, { recordWaitMs: Infinity }).server.sendNow(notice).then(() => { answered = true; });

  await started.opened;
  // The default wait is one second.
  await sleep(1_200);
  assert.equal(answered, false);
  gate.open();
  await send;
  assert.equal(cms.rows.length, 1);
});

test("a failed log write is logged once and the send succeeds", async () => {
  for (const [when, delayMs, recordWaitMs] of [["before the wait ends", 0, 1_000], ["after it", 60, 10]]) {
    const cms = createFakeCms();

    cms.fail("recordImmediate", new Error("CMS down"));
    if (delayMs > 0) delayRecord(cms, () => sleep(delayMs));

    const { server, events } = serverWith(cms, { recordWaitMs });

    assert.deepEqual(await server.sendNow(notice), { messageId: "mock-1" }, when);
    await server.flush();
    assert.equal(events("sms.immediate.record_failed").length, 1, when);
    assert.equal(cms.rows.length, 0, when);
  }
});

test("a log write that CMS never answers ends at the deadline and is logged once", { timeout: 5_000 }, async () => {
  const cms = createFakeCms();

  delayRecord(cms, () => new Promise(() => {}));

  const { server, events } = serverWith(cms, { cmsTimeoutMs: 50, recordWaitMs: 0 });

  assert.deepEqual(await server.sendNow(notice), { messageId: "mock-1" });
  await server.flush();
  assert.equal(events("sms.immediate.record_failed").length, 1);
});

test("the log writes left behind have a bound", { timeout: 10_000 }, async () => {
  for (const recordWaitMs of [0, 20]) {
    const cms = createFakeCms();
    let gate = createGate();

    delayRecord(cms, () => gate.opened);

    const { server } = serverWith(cms, { recordWaitMs });

    await Promise.all(Array.from({ length: 100 }, () => server.sendNow(notice)));

    let answered = false;
    const last = server.sendNow(notice).then(() => { answered = true; });

    await sleep(100);
    assert.equal(answered, false, `recordWaitMs ${recordWaitMs}: call 101 waits for its own write`);
    gate.open();
    await last;
    await server.flush();
    assert.equal(cms.rows.length, 101);

    // The places are free again: this answer comes before its write can end.
    gate = createGate();
    await server.sendNow(notice);
    gate.open();
    await server.flush();
    assert.equal(cms.rows.length, 102);
  }
});

test("a sensitive template keeps no code in the record", async () => {
  const cms = createFakeCms();
  const inputs = [];
  const record = cms.sms.recordImmediate;

  cms.sms.recordImmediate = (input, options) => (inputs.push(input), record(input, options));

  await serverWith(cms).server.sendNow({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
  assert.deepEqual(inputs.map((input) => input.tokens), [{ token: "[redacted]" }]);
});

test("concurrent sends read the provider once, and it is read again after providerCacheMs", async (t) => {
  let now = 1_000;

  t.mock.method(performance, "now", () => now);

  const cms = createFakeCms();
  const { server } = serverWith(cms, { providerCacheMs: 300 });

  await Promise.all(Array.from({ length: 100 }, () => server.sendNow(notice)));
  assert.equal(cms.calls.getActiveProvider, 1);
  now += 299;
  await server.sendNow(notice);
  assert.equal(cms.calls.getActiveProvider, 1, "still cached");
  now += 1;
  await Promise.all([server.sendNow(notice), server.sendNow(notice)]);
  assert.equal(cms.calls.getActiveProvider, 2);
});

test("a failed read is not cached", async () => {
  const cms = createFakeCms();
  const { server } = serverWith(cms);

  cms.fail("getActiveProvider", new Error("CMS down"));

  const results = await Promise.allSettled([server.sendNow(notice), server.sendNow(notice), server.sendNow(notice)]);

  assert.deepEqual(results.map(({ reason }) => reason?.message), ["CMS down", "CMS down", "CMS down"]);
  assert.equal(cms.calls.getActiveProvider, 1);
  assert.deepEqual(await server.sendNow(notice), { messageId: "mock-1" });
  assert.equal(cms.calls.getActiveProvider, 2);
});

test("a provider's own failure code", async () => {
  const cms = createFakeCms();
  const adapter = { ...mockSmsAdapter(), send: async () => ({ status: "failed", failureCode: "x-17" }) };

  await assert.rejects(serverWith(cms, { adapters: [adapter] }).server.sendNow(notice), (error) => {
    assert.equal(isSmsError(error), true);
    assert.deepEqual([error.code, error.details], ["PROVIDER_ERROR", { template: "notice", providerCode: "x-17" }]);

    return true;
  });
  assert.deepEqual([cms.rows[0].status, cms.rows[0].lastError], ["failed", "x-17"]);
});
