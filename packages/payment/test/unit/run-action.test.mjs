import assert from "node:assert/strict";
import test from "node:test";

import { adminErrorMessage } from "../../dist/payload/client/helpers.js";
import { runAdminAction } from "../../dist/payload/client/run-action.js";

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });

/** Runs an action and returns the calls it made, in order. */
async function run(send, succeed = () => undefined) {
  const calls = [];

  await runAdminAction({
    send: async () => {
      calls.push("send");

      return send();
    },
    setPending: (pending) => calls.push(`pending ${pending}`),
    succeed: () => {
      calls.push("succeed");
      succeed();
    },
    fail: (message) => calls.push(message),
  });

  return calls;
}

test("a success stays pending, because the page reloads", async () => {
  assert.deepEqual(await run(() => answer(200, {})), ["pending true", "send", "succeed"]);
});

test("a refusal shows its message, then the action is available again", async () => {
  assert.deepEqual(await run(() => answer(409, { code: "REFUND_EXCEEDS_PAID" })), [
    "pending true",
    "send",
    adminErrorMessage("REFUND_EXCEEDS_PAID"),
    "pending false",
  ]);
  assert.equal((await run(() => answer(401, {})))[2], adminErrorMessage("SESSION_EXPIRED"));
});

test("a provider refund after a manual one tells the admin why, not only that it is refused", async () => {
  const [, , shown] = await run(() => answer(400, { code: "REFUND_NOT_SUPPORTED", reason: "prior-manual-refund" }));

  assert.equal(shown, adminErrorMessage("REFUND_NOT_SUPPORTED", "prior-manual-refund"));
  assert.notEqual(shown, adminErrorMessage("REFUND_NOT_SUPPORTED"));
});

test("an error page without JSON is an unexpected failure", async () => {
  const page = { ok: false, status: 502, json: () => Promise.reject(new SyntaxError("not JSON")) };

  assert.deepEqual(await run(() => page), ["pending true", "send", adminErrorMessage(undefined), "pending false"]);
});

test("a request that did not complete shows the network message", async () => {
  const calls = await run(() => {
    throw new TypeError("Failed to fetch");
  });

  assert.deepEqual(calls, ["pending true", "send", adminErrorMessage("NETWORK_ERROR"), "pending false"]);
});

test("a page that cannot reload says so and does not call the action failed", async () => {
  const calls = await run(
    () => answer(200, {}),
    () => {
      throw new Error("no reload");
    },
  );

  assert.deepEqual(calls, ["pending true", "send", "succeed", adminErrorMessage("RELOAD_FAILED"), "pending false"]);
});
