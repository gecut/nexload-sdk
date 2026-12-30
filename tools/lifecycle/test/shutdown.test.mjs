import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { startCms } from "./fixture/cms.mjs";
import { startChild, temporaryDirectory } from "./fixture/run.mjs";
import { LIMITS } from "./fixture/shared.mjs";
import { startWeb } from "./fixture/web.mjs";

const STEPS = ["readiness", "workers", "records", "server", "callbacks", "revalidator", "database", "health"];

/** Runs `process.mjs` until its line `ready`, sends `SIGTERM` twice and waits for the end. */
async function stopProcess(t, scenario) {
  const child = startChild("process.mjs", { args: [`--scenario=${scenario}`, `--directory=${await temporaryDirectory(t)}`], limitMs: 30_000 });

  await child.waitFor("ready");
  child.signal("SIGTERM");
  await sleep(20);
  child.signal("SIGTERM");

  const { msAfterSignal, ...result } = await child.ended;
  const steps = child.linesOf("step");

  assert.deepEqual(result, { code: 0, signal: null }, child.output());
  assert.deepEqual(steps.map(({ name }) => name), STEPS);

  const [exit] = child.linesOf("exit");

  assert.equal(exit.exitCalls, 0);

  return {
    exit, msAfterSignal,
    lastStepMs: steps.at(-1).ms,
    results: Object.fromEntries(steps.map(({ name, result: value }) => [name, value])),
    signalled: child.linesOf("signal"),
    stored: child.linesOf("stored")[0],
  };
}

const countEvents = ({ log }, name) => log.filter(({ event }) => event === name).length;

test("a busy process stops in order and ends by itself", async (t) => {
  const { exit, lastStepMs, msAfterSignal, results, signalled, stored } = await stopProcess(t, "busy");

  t.diagnostic(`steps ${lastStepMs} ms, end after ${Math.round(msAfterSignal)} ms, ${stored.orders} orders`);
  assert.ok(msAfterSignal < 5_000, `${msAfterSignal} ms`);
  assert.deepEqual(signalled.map(({ isPassRunning }) => isPassRunning), [true]);
  assert.deepEqual([results.callbacks, results.revalidator], [true, true]);
  assert.ok(stored.orders >= 5);
  assert.equal(stored.callbacks, stored.orders);
  assert.ok(exit.tags.includes(`order:${stored.lastOrder}`), stored.lastOrder);
  assert.equal(stored.claimed, 0);
  assert.equal(exit.callsAfterSignal, 0);
  assert.deepEqual(exit.log, []);
});

test("an outage does not hold the process", async (t) => {
  const { exit, lastStepMs, msAfterSignal, results } = await stopProcess(t, "outage");

  t.diagnostic(`steps ${lastStepMs} ms, end after ${Math.round(msAfterSignal)} ms`);
  assert.ok(lastStepMs < 3_500, `${lastStepMs} ms`);
  assert.ok(msAfterSignal < 8_000, `${msAfterSignal} ms`);
  assert.equal(exit.callsAfterSignal, 0);
  assert.equal(countEvents(exit, "sms.worker.stop_timed_out"), 1);
  assert.equal(countEvents(exit, "revalidate.flush.timeout"), 1, JSON.stringify(exit.log));
  assert.deepEqual([results.callbacks, results.revalidator], [false, false]);
});

/** Runs the CMS half here and the API half as a process of its own, until the line `ready` of the API half. */
async function startBoth(t, command) {
  const web = await startWeb();
  let cms;

  // Before the CMS starts, so that a failed start leaves no server that would hold this process.
  t.after(async () => {
    await cms?.closeServer();
    await cms?.revalidator.flush();
    await cms?.payload.destroy();
    await web.close();
  });

  cms = await startCms({ directory: await temporaryDirectory(t), logger: createTestLogger({ level: "warn" }).logger, webUrl: web.url });

  const api = startChild("api-process.mjs", { command, env: { CMS_URL: cms.url, SEAL_PRIVATE_KEY: cms.privateKey, SMS_SERVICE_TOKEN: cms.serviceToken }, limitMs: 30_000 });

  await api.waitFor("ready");

  return { api, cms };
}

async function findMessages({ payload }) {
  const { docs } = await payload.find({ collection: "sms-messages", limit: 0, pagination: false });

  return docs;
}

/** Whether the command exists. */
async function hasBun() {
  try {
    return (await startChild("run.mjs", { command: "bun", limitMs: 10_000 }).ended).code === 0;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

test("the API half ends by itself on Node and on Bun", async (t) => {
  for (const command of [process.execPath, "bun"]) {
    await t.test(path.basename(command), async (st) => {
      if (command === "bun" && !(await hasBun())) return st.skip("bun is not installed");

      const { api, cms } = await startBoth(st, command);

      api.signal("SIGTERM");

      const { msAfterSignal, ...result } = await api.ended;
      const [exit] = api.linesOf("exit");
      const messages = await findMessages(cms);

      st.diagnostic(`end after ${Math.round(msAfterSignal)} ms`);
      assert.deepEqual(result, { code: 0, signal: null }, api.output());
      assert.ok(msAfterSignal < 5_000, `${msAfterSignal} ms`);
      assert.equal(exit.exitCalls, 0);
      assert.deepEqual(exit.log, []);
      assert.equal(messages.length, 10);
      // Each accepted message is stored as sent, and each other one is back in the queue.
      assert.deepEqual(messages.filter(({ status }) => status === "sent").map(({ receptor }) => receptor).toSorted(), exit.accepted.toSorted());
      assert.equal(messages.filter(({ status }) => status === "queued").length, 10 - exit.accepted.length);
    });
  }
});

test("the API half stops while the CMS is down", async (t) => {
  const { api, cms } = await startBoth(t, process.execPath);

  await cms.closeServer();
  api.signal("SIGTERM");

  const { msAfterSignal, ...result } = await api.ended;
  const [exit] = api.linesOf("exit");
  const lost = exit.log.filter(({ event }) => event === "sms.worker.reports_lost");
  const open = (await findMessages(cms)).filter(({ receptor, status }) => status !== "sent" && exit.accepted.includes(receptor));

  t.diagnostic(`end after ${Math.round(msAfterSignal)} ms`);
  assert.deepEqual(result, { code: 0, signal: null }, api.output());
  assert.ok(msAfterSignal < LIMITS.workers + 3_000, `${msAfterSignal} ms`);
  assert.equal(exit.exitCalls, 0);
  assert.equal(open.length, 1);
  assert.deepEqual(lost.map(({ messageIds }) => messageIds), [open.map(({ id }) => String(id))]);
});
