// Run by `worker-context.test.mjs` with Node and with Bun. Nothing here ends the process: it must exit by itself
// once the loop is stopped, although the last pass never settles.
import { AsyncLocalStorage } from "node:async_hooks";

import { getLogContext, withLogContext } from "@nexload-sdk/logger";

import { createWorkerLoop } from "../../dist/api/index.js";

const request = new AsyncLocalStorage();
const contexts = [];
const events = [];
const record = (fields) => events.push(fields.event);
let hung;
const lastPass = new Promise((resolve) => {
  hung = resolve;
});

const worker = createWorkerLoop({
  intervalMs: 5,
  slowAfterMs: 60_000,
  async pass() {
    contexts.push({ ...getLogContext(), request: request.getStore() ?? null });
    if (contexts.length < 3) return;

    hung();
    await new Promise(() => {});
  },
  log: { info: record, warn: record, error: record },
  events: { started: "started", stopped: "stopped", stopTimedOut: "stop_timed_out" },
  label: "Process worker",
});

request.run("first request", () => withLogContext({ traceId: "first-request", customerId: 42 }, () => worker.start()));
await lastPass;
await worker.stop({ timeoutMs: 100 });
process.stdout.write(JSON.stringify({ contexts, events }));
