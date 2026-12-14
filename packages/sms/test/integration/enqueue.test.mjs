import assert from "node:assert/strict";
import test from "node:test";

import { commitTransaction, initTransaction, killTransaction } from "payload";

import { enqueueSms } from "../../dist/payload/index.js";

import { setup, smsCode } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

test("enqueueSms inserts on the request's transaction", async () => {
  const req = await h.req();

  await initTransaction(req);

  const result = await enqueueSms(req, { template: "notice", to: "+989121234567", tokens: { token: "A" } });

  await commitTransaction(req);
  assert.equal(result.queued, true);

  const row = await h.message(result.id);

  assert.equal(row.receptor, "09121234567");
  assert.deepEqual(row.tokens, { token: "A", token10: "" });
  assert.equal(row.status, "queued");
  assert.equal(row.mode, "queued");
  assert.equal(row.tries, 0);
  assert.equal(row.sensitive, false);
  assert.ok(Date.parse(row.nextAttemptAt) <= Date.now());
});

test("a rolled-back write leaves no message", async () => {
  const req = await h.req();

  await initTransaction(req);

  const result = await enqueueSms(req, { template: "notice", to: "09121234567", tokens: { token: "B" } });

  await killTransaction(req);
  assert.equal((await h.find("sms-messages", { id: { equals: result.id } })).length, 0);
});

test("an invalid receptor is reported, not queued", async () => {
  const before = (await h.find("sms-messages")).length;

  assert.deepEqual(await h.enqueue({ template: "notice", to: "021-1234", tokens: { token: "A" } }), { queued: false, reason: "invalid-receptor" });
  assert.equal((await h.find("sms-messages")).length, before);
});

test("unknown template and bad tokens throw", async () => {
  await assert.rejects(h.enqueue({ template: "nope", to: "09121234567", tokens: {} }), smsCode("TEMPLATE_UNKNOWN"));
  await assert.rejects(h.enqueue({ template: "notice", to: "09121234567", tokens: {} }), smsCode("INVALID_TOKENS"));
});

test("tokens of a sensitive template are hidden from access-checked reads", async () => {
  const otp = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
  const notice = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });
  const asAdmin = (id) => h.payload.findByID({ collection: "sms-messages", id, depth: 0, overrideAccess: false, user: h.admin });

  assert.equal((await asAdmin(otp.id)).tokens, undefined);
  assert.equal((await asAdmin(otp.id)).sensitive, true);
  assert.deepEqual((await asAdmin(notice.id)).tokens, { token: "A", token10: "" });
  await assert.rejects(h.payload.findByID({ collection: "sms-messages", id: notice.id, overrideAccess: false, user: h.customer }));
});
