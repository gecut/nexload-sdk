import assert from "node:assert/strict";
import test from "node:test";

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
