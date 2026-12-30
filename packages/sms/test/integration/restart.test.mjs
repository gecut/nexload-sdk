import assert from "node:assert/strict";
import test from "node:test";

import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

import { setup } from "./fixture.mjs";
import { templates } from "./templates.mjs";

const h = await setup();

test.before(() => h.provider());
test.after(() => h.destroy());

/** An API process. While `state.down` is true, CMS gets no report from it. */
function api(state, outbox) {
  const reportMessage = (...args) => (state.down ? Promise.reject(new Error("CMS is down")) : h.client.sms.reportMessage(...args));

  return createSmsServer({ cms: { sms: { ...h.client.sms, reportMessage } }, sealPrivateKeys: [h.keys.privateKey], adapters: [mockSmsAdapter({ outbox })], templates, logger: h.logger });
}

const enqueue = async (template, to) => (await h.enqueue({ template, to, tokens: { token: "4821" } })).id;
const sendsTo = (outbox, receptor) => outbox.filter((sent) => sent.receptor === receptor).length;

/** Moves the clock of the process past the lease of what is claimed now. */
function afterTheLease(t) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  t.mock.timers.tick(120_000);
}

test("CMS restarts between claim and report", async (t) => {
  const state = { down: true };
  const outbox = [];
  const worker = api(state, outbox).worker();
  const ids = [await enqueue("notice", "09120000001"), await enqueue("otp", "09120000002")];

  await worker.tick();
  for (const id of ids) assert.equal((await h.message(id)).status, "claimed");

  state.down = false;
  afterTheLease(t);
  await worker.tick();

  for (const id of ids) assert.equal((await h.message(id)).status, "sent");
  assert.equal((await h.message(ids[1])).tokens, null);
  assert.deepEqual([sendsTo(outbox, "09120000001"), sendsTo(outbox, "09120000002")], [1, 1]);
});

test("API restarts with a lost report", async (t) => {
  const outbox = [];
  const notice = await enqueue("notice", "09120000003");
  const otp = await enqueue("otp", "09120000004");

  await api({ down: true }, outbox).worker().tick();
  afterTheLease(t);
  await api({ down: false }, outbox).worker().tick();

  const row = await h.message(otp);

  // Nobody knows whether the sensitive message went out, so it does not go out again.
  assert.equal(sendsTo(outbox, "09120000004"), 1);
  assert.deepEqual([row.status, row.lastError, row.tokens], ["failed", "CLAIM_LIMIT", null]);
  // Another message goes out again: delivery is at least once.
  assert.equal(sendsTo(outbox, "09120000003"), 2);
  assert.equal((await h.message(notice)).status, "sent");
});
