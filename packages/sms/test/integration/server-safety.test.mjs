import assert from "node:assert/strict";
import test from "node:test";

import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

import { setup } from "./fixture.mjs";
import { templates } from "./templates.mjs";

const h = await setup();
const serverWith = (overrides = {}) =>
  createSmsServer({ cms: h.client, sealPrivateKeys: [h.keys.privateKey], adapters: [mockSmsAdapter()], templates, logger: h.logger, adapterTimeoutMs: 100, ...overrides });
const adapterWith = (send, redact) => {
  const mock = mockSmsAdapter();

  return { ...mock, ...(send ? { send } : {}), ...(redact ? { redact } : {}) };
};
const enqueue = (template, to, tokens) => h.enqueue({ template, to, tokens }).then((r) => r.id);

test.before(() => h.provider());
test.after(() => h.destroy());

test("a report that always fails ends as failed after the claim limit", async () => {
  let sends = 0;
  const adapter = adapterWith(async () => ({ status: "sent", messageId: `m-${++sends}` }));
  const cms = { sms: { ...h.client.sms, reportMessage: async () => { throw new Error("CMS down"); } } };
  const sms = serverWith({ cms, adapters: [adapter] });
  const id = await enqueue("notice", "09120000010", { token: "A" });
  const worker = sms.worker();

  // Four passes wait for the report. After that CMS hands the message out again each time, until the claim limit.
  for (let i = 0; i < 14; i++) {
    await worker.tick();
    await h.setColumns("sms-messages", id, { claimedAt: new Date(Date.now() - 120_000).toISOString() });
  }

  const row = await h.message(id);

  assert.equal(sends, 1, "the worker knows the result, so it only repeats the report");
  assert.deepEqual([row.status, row.lastError], ["failed", "CLAIM_LIMIT"]);
});

test("redact throwing after acceptance still reports sent with null providerData", async () => {
  const adapter = adapterWith(undefined, () => { throw new Error("redact bug"); });
  const id = await enqueue("notice", "09120000011", { token: "A" });

  h.logs.length = 0;
  await serverWith({ adapters: [adapter] }).worker().tick();

  const row = await h.message(id);

  assert.equal(row.status, "sent");
  assert.equal(row.tries, 1);
  assert.equal(row.providerData, null);
  assert.ok(h.logs.some((entry) => entry.event === "sms.provider.redact_failed"));
});

test("a provider code and id longer than the contract allows are clipped, not lost", async () => {
  const adapter = adapterWith(async (ctx) => (ctx.receptor === "09120000012" ? { status: "failed", failureCode: "X".repeat(150) } : { status: "sent", messageId: "m".repeat(300) }));
  const failed = await enqueue("notice", "09120000012", { token: "A" });
  const sent = await enqueue("notice", "09120000013", { token: "A" });

  await serverWith({ adapters: [adapter] }).worker().tick();
  assert.deepEqual([(await h.message(failed)).status, (await h.message(failed)).lastError.length], ["failed", 100]);
  assert.deepEqual([(await h.message(sent)).status, (await h.message(sent)).providerMessageId.length], ["sent", 200]);
});

test("a report that fails with its provider data is sent once more without it", async () => {
  const adapter = adapterWith(undefined, () => ({ big: 10n }));
  const id = await enqueue("notice", "09120000014", { token: "A" });

  h.logs.length = 0;
  await serverWith({ adapters: [adapter] }).worker().tick();

  const row = await h.message(id);

  assert.equal(row.status, "sent");
  assert.equal(row.providerData, null);
  assert.ok(h.logs.some((entry) => entry.event === "sms.message.report_retried"));
});

// Postgres cannot store a NUL character; SQLite can.
test("provider data that the database refuses does not lose the report", async () => {
  let sends = 0;
  const adapter = adapterWith(async () => ({ status: "sent", messageId: `m-${++sends}`, providerData: {} }), () => ({ statustext: "a\u0000b" }));
  const id = await enqueue("notice", "09120000015", { token: "A" });
  const worker = serverWith({ adapters: [adapter] }).worker();

  await worker.tick();
  await worker.tick();

  const row = await h.message(id);

  assert.deepEqual([row.status, row.providerMessageId, sends], ["sent", "m-1", 1]);
});

test("stop during a pass starts no new provider call", async () => {
  let release;
  let calls = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const adapter = adapterWith(async () => {
    calls += 1;
    await gate;

    return { status: "sent", messageId: "m" };
  });
  const sms = serverWith({ adapters: [adapter], adapterTimeoutMs: 5_000 });
  const ids = [await enqueue("notice", "09120000020", { token: "A" }), await enqueue("notice", "09120000021", { token: "A" }), await enqueue("notice", "09120000022", { token: "A" })];
  const worker = sms.worker();
  const pass = worker.tick();

  while (calls === 0) await new Promise((resolve) => setTimeout(resolve, 5));

  const stopping = worker.stop();

  release();
  await Promise.all([pass, stopping]);
  assert.equal(calls, 1);
  assert.equal((await h.message(ids[0])).status, "sent", "the send in flight is reported");

  for (const id of ids.slice(1)) {
    const row = await h.message(id);

    assert.deepEqual([row.status, row.claims, row.tries], ["queued", 0, 0], "an unsent message is due again at once");
  }
});
