import assert from "node:assert/strict";
import test from "node:test";
import { createAbortSignal, sleep } from "../dist/index.js";
import { countedController } from "./support/helpers.mjs";

const timers = () => process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;

test("dispose removes the listener on the parent signal", () => {
  const parent = countedController();

  for (let index = 0; index < 100; index += 1) {
    createAbortSignal(1_000, parent.signal).dispose();
  }

  assert.equal(parent.added(), 100);
  assert.equal(parent.left(), 0);
});

test("the timeout removes the listener on the parent signal", { timeout: 2_000 }, async () => {
  const parent = countedController();
  const { signal } = createAbortSignal(5, parent.signal);
  await new Promise((resolve) => { signal.addEventListener("abort", resolve); });

  assert.equal(signal.reason.name, "TimeoutError");
  assert.equal(parent.left(), 0);
});

test("a parent abort passes its reason and clears the timer", () => {
  const before = timers();
  const parent = new AbortController();
  const { signal } = createAbortSignal(1_000, parent.signal);
  const reason = new Error("stop");
  parent.abort(reason);

  assert.equal(signal.reason, reason);
  assert.equal(timers(), before);
  assert.equal(createAbortSignal(1_000, parent.signal).signal.reason, reason);
  assert.equal(timers(), before);
});

test("sleep removes its listener when the time is over", async () => {
  const parent = countedController();

  for (let index = 0; index < 50; index += 1) {
    await sleep(0, parent.signal);
  }

  assert.equal(parent.added(), 50);
  assert.equal(parent.left(), 0);
});

test("sleep rejects with the reason and clears its timer", async () => {
  const before = timers();
  const controller = new AbortController();
  const reason = new Error("stop");
  const sleeping = sleep(1_000, controller.signal);
  controller.abort(reason);

  await assert.rejects(sleeping, (error) => error === reason);
  assert.equal(timers(), before);
  await assert.rejects(sleep(1_000, controller.signal), (error) => error === reason);
  assert.equal(timers(), before);
});
