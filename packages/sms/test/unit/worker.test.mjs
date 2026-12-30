import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineSmsTemplates, mockSmsDescriptor } from "../../dist/index.js";
import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";
import { createFakeCms, privateKey } from "./fake-cms.mjs";

const templates = defineSmsTemplates([mockSmsDescriptor], { notice: { tokens: ["token"], providers: { mock: { template: "notice" } } } });

function serverWith(cms, options = {}) {
  const { entries, logger } = createTestLogger({ level: "debug" });
  const server = createSmsServer({ cms: { sms: cms.sms }, sealPrivateKeys: [privateKey], adapters: [mockSmsAdapter()], templates, logger, ...options });

  return { server, events: (name) => entries.filter((entry) => entry.event === name) };
}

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
