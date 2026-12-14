import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { melipayamakAdapter, mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { SmsError } from "../../dist/index.js";
import { createSmsServer } from "../../dist/server/index.js";

import { setup, smsCode } from "./fixture.mjs";
import { templates } from "./templates.mjs";

const h = await setup();
const outbox = [];
const scenarios = {};
const serverWith = (overrides = {}) =>
  createSmsServer({ cms: h.client, sealPrivateKeys: [h.keys.privateKey], adapters: [mockSmsAdapter({ outbox, scenarios })], templates, logger: h.logger, adapterTimeoutMs: 100, ...overrides });
const sms = serverWith();

test.after(() => h.destroy());

const enqueue = (template, to, tokens) => h.enqueue({ template, to, tokens }).then((r) => r.id);

test("sendNow without an active provider is NO_ACTIVE_PROVIDER", async () => {
  await assert.rejects(sms.sendNow({ template: "otp", to: "09121234567", tokens: { token: "1" } }), smsCode("NO_ACTIVE_PROVIDER"));
});

test("a tick with no active provider claims nothing", async () => {
  const id = await enqueue("notice", "09121234567", { token: "A" });

  await sms.worker().tick();
  assert.equal((await h.message(id)).status, "queued");
  await h.provider();
});

test("worker sends queued messages and clears sensitive tokens", async () => {
  const otp = await enqueue("otp", "09121234500", { token: "otp-secret-4821" });
  const worker = sms.worker();

  await worker.tick();

  const row = await h.message(otp);

  assert.equal(row.status, "sent");
  assert.match(row.providerMessageId, /^mock-\d+$/);
  assert.equal(row.tokens, null);
  assert.ok(outbox.some((sent) => sent.receptor === "09121234500" && sent.tokens.token === "otp-secret-4821"));
  assert.ok(h.logs.some((entry) => entry.event === "sms.messages.completed"));
});

test("permanent, transient and timeout outcomes", async () => {
  Object.assign(scenarios, { "09120000001": "failed", "09120000002": "throw", "09120000003": "timeout" });

  const failed = await enqueue("notice", "09120000001", { token: "A" });
  const thrown = await enqueue("notice", "09120000002", { token: "A" });
  const timedOut = await enqueue("notice", "09120000003", { token: "A" });

  await sms.worker().tick();
  assert.deepEqual([(await h.message(failed)).status, (await h.message(failed)).lastError], ["failed", "INVALID_RECEPTOR"]);
  assert.deepEqual([(await h.message(thrown)).status, (await h.message(thrown)).lastError, (await h.message(thrown)).tries], ["queued", "PROVIDER_ERROR", 1]);
  assert.deepEqual([(await h.message(timedOut)).status, (await h.message(timedOut)).lastError], ["queued", "PROVIDER_TIMEOUT"]);
});

test("an adapter that refuses the tokens with INVALID_TOKENS fails the message for good", async () => {
  const id = await enqueue("notice", "09121234577", { token: "A" });
  const refusing = serverWith({
    adapters: [
      {
        ...mockSmsAdapter({ outbox, scenarios }),
        async send() {
          throw new SmsError("INVALID_TOKENS", { provider: "mock" });
        },
      },
    ],
  });

  await refusing.worker().tick();

  const row = await h.message(id);

  assert.deepEqual([row.status, row.lastError], ["failed", "INVALID_TOKENS"]);
});

test("the pass summary counts what CMS stored: a last try that fails counts as failed", async () => {
  scenarios["09120000004"] = "throw";

  const last = await enqueue("notice", "09120000004", { token: "A" });

  await h.setColumns("sms-messages", last, { tries: 2 });
  h.logs.length = 0;
  await sms.worker().tick();
  assert.equal((await h.message(last)).status, "failed");

  const summary = h.logs.find((entry) => entry.event === "sms.messages.completed");

  assert.equal(summary.failed, 1);
  assert.equal(summary.retry, 0);
});

test("a message deleted while claimed is not a report failure", async () => {
  const id = await enqueue("notice", "09121234599", { token: "A" });
  const deleting = serverWith({
    adapters: [
      {
        ...mockSmsAdapter({ outbox, scenarios }),
        async send(ctx) {
          await h.payload.delete({ collection: "sms-messages", id, overrideAccess: true });

          return { status: "sent", messageId: "gone" };
        },
      },
    ],
  });

  h.logs.length = 0;
  await deleting.worker().tick();
  assert.equal(h.logs.some((entry) => entry.event === "sms.message.report_failed"), false);
  assert.ok(h.logs.some((entry) => entry.event === "sms.message.report_gone" && entry.level === "debug"));
});

test("no adapter for the active type and an unknown seal key are retried", async () => {
  const noAdapter = await enqueue("notice", "09121234501", { token: "A" });

  await serverWith({ adapters: [melipayamakAdapter] }).worker().tick();
  assert.deepEqual([(await h.message(noAdapter)).status, (await h.message(noAdapter)).lastError], ["queued", "PROVIDER_UNMAPPED"]);

  const wrongKey = await enqueue("notice", "09121234502", { token: "A" });
  const other = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });

  await serverWith({ sealPrivateKeys: [other.privateKey] }).worker().tick();
  assert.deepEqual([(await h.message(wrongKey)).status, (await h.message(wrongKey)).lastError, (await h.message(wrongKey)).tries], ["queued", "SEAL_KEY_UNKNOWN", 0]);
});

test("sendNow sends, records the result and redacts sensitive tokens", async () => {
  const result = await sms.sendNow({ template: "otp", to: "+98 912 123 4567", tokens: { token: "otp-secret-7391" } });
  const [row] = await h.find("sms-messages", { and: [{ mode: { equals: "immediate" } }, { providerMessageId: { equals: result.messageId } }] });

  assert.match(result.messageId, /^mock-\d+$/);
  assert.equal(row.status, "sent");
  assert.equal(row.receptor, "09121234567");
  assert.deepEqual(row.tokens, { token: "[redacted]" });
});

test("sendNow failures throw SmsError and are recorded", async () => {
  await assert.rejects(sms.sendNow({ template: "otp", to: "09120000001", tokens: { token: "1" } }), smsCode("INVALID_RECEPTOR"));
  await assert.rejects(sms.sendNow({ template: "otp", to: "09120000002", tokens: { token: "1" } }), smsCode("PROVIDER_ERROR"));
  await assert.rejects(sms.sendNow({ template: "otp", to: "123", tokens: { token: "1" } }), smsCode("INVALID_RECEPTOR"));
  await assert.rejects(sms.sendNow({ template: "nope", to: "09121234567", tokens: {} }), smsCode("TEMPLATE_UNKNOWN"));
  await assert.rejects(sms.sendNow({ template: "otp", to: "09121234567", tokens: {} }), smsCode("INVALID_TOKENS"));

  const failed = await h.find("sms-messages", { and: [{ mode: { equals: "immediate" } }, { status: { equals: "failed" } }] });

  assert.deepEqual(failed.map((row) => row.lastError).sort(), ["INVALID_RECEPTOR", "PROVIDER_ERROR"]);
});

test("start and stop log; logs never hold an OTP or a full receptor", async () => {
  const worker = sms.worker({ intervalMs: 60_000 });

  worker.start();
  await worker.stop();
  assert.ok(h.logs.some((entry) => entry.event === "sms.worker.started"));
  assert.ok(h.logs.some((entry) => entry.event === "sms.worker.stopped"));

  const text = JSON.stringify(h.logs);

  for (const secret of ["otp-secret-4821", "otp-secret-7391", "09121234567", "09121234500", "mock-secret-key"]) assert.doesNotMatch(text, new RegExp(secret));
});
