import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { adminErrorMessage } from "../../dist/payload/client/helpers.js";

import { mountRetryAction } from "./admin-harness.mjs";

const answer = (status, body) => () => Response.json(body, { status });

test("the button queues the message again and reloads the page", async (t) => {
  const { button, click, mount } = mountRetryAction(t, { fetch: answer(200, { status: "queued" }) });

  assert.equal(button().disabled, false);
  click();
  assert.equal(button().disabled, true, "a second click while the call runs does nothing");
  await setImmediate();

  assert.equal(mount.calls.length, 1);
  assert.equal(mount.calls[0].url, "/api/sms-messages/7/retry");
  assert.deepEqual([mount.calls[0].init.method, mount.calls[0].init.credentials], ["POST", "include"]);
  assert.deepEqual(mount.toasts, [["success", "SMS queued again."]]);
  assert.equal(mount.reloads, 1);
  assert.equal(button().disabled, false);
});

test("a refusal shows its reason", async (t) => {
  const { button, click, mount } = mountRetryAction(t, { fetch: answer(409, { code: "INVALID_TRANSITION" }) });

  click();
  await setImmediate();

  assert.deepEqual(mount.toasts, [["error", adminErrorMessage("INVALID_TRANSITION")]]);
  assert.equal(mount.reloads, 0);
  assert.equal(button().disabled, false);
});

test("an answer that is not JSON shows an unexpected failure", async (t) => {
  const { click, mount } = mountRetryAction(t, { fetch: () => new Response("<html>", { status: 502 }) });

  click();
  await setImmediate();

  assert.deepEqual(mount.toasts, [["error", adminErrorMessage(undefined)]]);
  assert.equal(mount.reloads, 0);
});

test("a server that cannot be reached shows its message", async (t) => {
  const { button, click, mount } = mountRetryAction(t, { fetch: () => Promise.reject(new TypeError("fetch failed")) });

  click();
  await setImmediate();

  assert.deepEqual(mount.toasts, [["error", adminErrorMessage("NETWORK_ERROR")]]);
  assert.equal(mount.reloads, 0);
  assert.equal(button().disabled, false);
});

test("nothing is sent without the confirmation", async (t) => {
  const { click, mount } = mountRetryAction(t, { confirm: false, fetch: answer(200, {}) });

  click();
  await setImmediate();

  assert.deepEqual([mount.calls, mount.toasts, mount.reloads], [[], [], 0]);
});
