import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createHealthManager } from "@nexload-sdk/healthcheck";

import { nodeRuntimeAdapter } from "../dist/index.js";
import { stub } from "./support/helpers.mjs";

const app = fileURLToPath(new URL("./support/signal-app.mjs", import.meta.url));
const LIMIT_MS = 5_000;

/** Starts the app, sends the signal when it is ready, and gives the way it ended. A child past the limit ends with SIGKILL. */
function endOf(scenario, sent = "SIGTERM") {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--expose-gc", app, scenario], { stdio: ["ignore", "pipe", "inherit"] });
    const timer = setTimeout(() => child.kill("SIGKILL"), LIMIT_MS);
    let output = "";
    let signalled = false;

    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      output += chunk;

      if (!signalled && /^ready$/m.test(output)) {
        signalled = true;
        child.kill(sent);
      }
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, lines: output.trim().split("\n") });
    });
  });
}

const manager = (shutdownSignals = ["SIGTERM"], adapter = nodeRuntimeAdapter()) => createHealthManager({
  service: { name: "test" },
  runtime: adapter,
  shutdownSignals,
});

const listeners = () => process.listenerCount("SIGTERM");

/** An app with its own handler: the package leaves the process alone. */
function appHandler(t) {
  const handler = t.mock.fn();
  process.on("SIGTERM", handler);
  t.after(() => process.off("SIGTERM", handler));

  return handler;
}

test("a process without its own handler still ends", async () => {
  const ended = { code: null, signal: "SIGTERM", lines: ["ready"] };

  assert.deepEqual(await endOf("tracked"), ended);
  assert.deepEqual(await endOf("three-managers"), ended);
  assert.deepEqual(await endOf("three-managers", "SIGINT"), { ...ended, signal: "SIGINT" });
});

test("a process with nodeRuntimeAdapter and no option ends", async () => {
  assert.deepEqual(await endOf("no-option"), { code: null, signal: "SIGTERM", lines: ["ready"] });
});

test("an app that drains with once is not interrupted", async () => {
  const drained = { code: 0, signal: null, lines: ["ready", "drained"] };

  assert.deepEqual(await endOf("drain-before"), drained);
  assert.deepEqual(await endOf("drain-after"), drained);
});

test("a dropped manager can be collected", async () => {
  assert.deepEqual(await endOf("dropped-managers"), { code: null, signal: "SIGTERM", lines: ["collected", "ready"] });
});

test("a living manager keeps its tracking after gc", async () => {
  assert.deepEqual(await endOf("gc-with-living-manager"), {
    code: 0,
    signal: null,
    lines: ["collected", "ready", "shuttingDown true"],
  });
});

test("50 managers use one listener", () => {
  const managers = Array.from({ length: 50 }, () => manager());

  assert.equal(listeners(), 1);
  for (const health of managers) health.dispose();
  assert.equal(listeners(), 0);
});

test("two copies of the package share the listener", async (t) => {
  const copy = await import("../dist/index.js?copy=2");
  assert.notEqual(copy.nodeRuntimeAdapter, nodeRuntimeAdapter);

  const first = manager();
  const second = manager(["SIGTERM"], copy.nodeRuntimeAdapter());
  t.after(() => { first.dispose(); second.dispose(); });
  appHandler(t);

  assert.equal(listeners(), 2);
  process.emit("SIGTERM", "SIGTERM", 15);
  assert.deepEqual([first.isShuttingDown(), second.isShuttingDown()], [true, true]);

  first.dispose();
  assert.equal(listeners(), 2);
  second.dispose();
  assert.equal(listeners(), 1);
});

test("a disposed manager no longer follows the signal, the others do", (t) => {
  const handler = appHandler(t);
  const [disposed, living] = [manager(), manager()];
  t.after(() => living.dispose());

  disposed.dispose();
  process.emit("SIGTERM", "SIGTERM", 15);

  assert.equal(disposed.isShuttingDown(), false);
  assert.equal(living.isShuttingDown(), true);
  assert.equal(handler.mock.callCount(), 1);
});

test("a callback that throws or disposes does not keep the process alive", (t) => {
  const kill = t.mock.fn();
  stub(t, process, { kill });
  const { onShutdown } = nodeRuntimeAdapter();

  const failing = onShutdown(["SIGTERM"], () => { throw new Error("callback failed"); });
  assert.throws(() => process.emit("SIGTERM", "SIGTERM", 15), /callback failed/);
  assert.equal(listeners(), 0);
  failing();

  const disposing = onShutdown(["SIGTERM"], () => disposing());
  process.emit("SIGTERM", "SIGTERM", 15);
  assert.equal(listeners(), 0);

  assert.deepEqual(kill.mock.calls.map((call) => call.arguments), [
    [process.pid, "SIGTERM"],
    [process.pid, "SIGTERM"],
  ]);
});

test("a name that is not a signal is refused", () => {
  assert.throws(() => manager(["SIGTERM", "SIGTREM"]), { name: "HEALTHCHECK_INVALID_CONFIG", message: /"SIGTREM"/ });
  assert.equal(listeners(), 0);
});
