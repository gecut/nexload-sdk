import assert from "node:assert/strict";
import test from "node:test";

import { defineSmsTemplates, mockSmsDescriptor } from "../../dist/index.js";
import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

import { setup } from "./fixture.mjs";

const h = await setup();

test.before(() => h.provider());
test.after(() => h.destroy());

test("unknown template on the API holds the message", async () => {
  // API deployed with an older templates module: it has `otp` but not `notice`, which CMS accepted.
  const older = defineSmsTemplates([mockSmsDescriptor], { otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" } } } });
  const sms = createSmsServer({ cms: h.client, sealPrivateKeys: [h.keys.privateKey], adapters: [mockSmsAdapter()], templates: older, logger: h.logger });
  const { id } = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });

  await sms.worker().tick();

  const row = await h.message(id);

  assert.equal(row.status, "queued");
  assert.equal(row.tries, 0);
  assert.equal(row.heldTries, 1);
  assert.equal(row.lastError, "TEMPLATE_NOT_DEPLOYED");
});

test("where query on tokens is refused", async () => {
  await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });

  const query = (where) => h.payload.find({ collection: "sms-messages", where, user: h.admin, overrideAccess: false, depth: 0 }).catch((error) => error);
  const guess = await query({ "tokens.token": { equals: "4821" } });

  assert.ok(guess instanceof Error || guess.docs.length === 0, "an admin cannot probe OTP codes with a where query");
});

test("tokens stay readable for a non-sensitive message and hidden for a sensitive one", async () => {
  const notice = (await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "visible" } })).id;
  const otp = (await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "9999" } })).id;
  const read = (id) => h.payload.findByID({ collection: "sms-messages", id, user: h.admin, overrideAccess: false, depth: 0 });

  assert.equal((await read(notice)).tokens.token, "visible");
  assert.equal((await read(otp)).tokens, undefined);
});

test("admin retry of an immediate message is refused", async () => {
  const provider = await h.client.sms.getActiveProvider({});
  const { messageId } = await h.client.sms.recordImmediate({
    template: "notice",
    receptor: "09121234567",
    tokens: { token: "A", token10: "" },
    providerId: provider.providerId,
    providerType: provider.providerType,
    result: { outcome: "failed", code: "PROVIDER_ERROR" },
  });

  assert.deepEqual(await h.adminPost("sms-messages", "retry", messageId, h.admin), { status: 409, body: { code: "INVALID_TRANSITION" } });
  assert.equal((await h.message(messageId)).status, "failed");
});
