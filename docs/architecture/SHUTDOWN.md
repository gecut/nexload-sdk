# Shutdown Order

How an API process and a CMS process end without losing work. The order is written here once, and the packages link to it. `tools/lifecycle` tests it with a provider, a web app and a CMS that do not answer. `apps/next-fixture` tests `next start`: the signal, the wait, the shared revalidator and the exit. It has no Payload, so no test runs the calls of `getPayload()` and `stopCms()` there. The `payment` worker is not in these tests; it uses the same loop as the `sms` worker.

## The order

| # | Process | Step | Why here |
| --- | --- | --- | --- |
| 1 | both | Set readiness to 503 and go on serving until the load balancer has seen it. | New requests still arrive until then. |
| 2 | API | Close the HTTP server and stop **all** workers at the same time, with one limit. | Nothing new starts. One after another, the waits add up. |
| 3 | API | `sms.flush()` | A request that was still open can have called `sendNow()`. |
| 4 | CMS | Close the HTTP server. | A request that is still open can commit, and only a commit starts its callbacks. |
| 5 | CMS | `flushAfterCommit(payload)` | A callback can add targets to the revalidator. |
| 6 | CMS | `revalidator.flush()` | It holds what the saves and the callbacks added. |
| 7 | CMS | `payload.destroy()` | A callback can use the database, so it closes after them. |
| 8 | both | `health.dispose()` | It only ends the tracking of signals. |

**Stop the API before the CMS** when both stop: the last reports of the workers need the CMS. When the CMS is gone, the worker logs the messages that the provider accepted as `sms.worker.reports_lost`. They can go out again.

## API process

The CMS client of `sms` has `timeoutPlugin({ timeout: 5_000 })`, as in [its setup](../../packages/sms/README.md#api-setup). The limits below count on it.

```ts
import { setTimeout as sleep } from "node:timers/promises";

const LIMIT_MS = 15_000;

/** For `Bun.serve`. With `node:http` it is `close()`, and `closeAllConnections()` at the limit. */
async function closeServer(): Promise<void> {
  const limit = setTimeout(() => void server.stop(true), LIMIT_MS);

  await server.stop(); // waits for the open requests
  clearTimeout(limit);
}
async function shutdown(): Promise<void> {
  health.setShutdownState(true, "SIGTERM");
  await sleep(5_000); // longer than the interval of the readiness probe times its failure threshold
  await Promise.all([closeServer(), smsWorker.stop({ timeoutMs: LIMIT_MS }), paymentWorker.stop({ timeoutMs: LIMIT_MS })]);
  await sms.flush();
  health.dispose();
}

let closing: Promise<void> | undefined;

// `on` and not `once`: without a listener a second signal ends the process at once.
process.on("SIGTERM", () => {
  closing ??= shutdown().catch((err: unknown) => {
    logger.error({ event: "api.shutdown.failed", err }, "Shutdown failed");
    process.exit(1);
  });
});
```

## CMS process

```ts
// lib/stop-cms.ts: steps 5 to 7
export async function stopCms(payload: Payload): Promise<void> {
  const isSettled = await flushAfterCommit(payload, { timeoutMs: 5_000 });
  if (!isSettled) logger.warn({ event: "cms.callbacks.abandoned" }, "Some after-commit callbacks still run");
  await revalidator.flush({ timeoutMs: 5_000 }); // logs `revalidate.flush.timeout` itself when it gives up
  await payload.destroy();
}
```

A CMS with its own HTTP server has the same listener as the API. Its `shutdown()` does step 1, closes the server and calls `stopCms(payload)`.

### In `next start`

Next.js listens to `SIGTERM` and `SIGINT` itself: it closes its server, ends the process with code 143 and waits for no `flush()`. Start the server with `NEXT_MANUAL_SIG_HANDLE=1` and listen yourself:

```ts
// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_MANUAL_SIG_HANDLE) {
    const { logger } = await import("@nexload-sdk/logger");
    let closing: Promise<void> | undefined;

    async function shutdown() {
      try {
        await new Promise((resolve) => { setTimeout(resolve, 5_000); }); // step 1
        const { getPayload } = await import("payload");
        const { default: config } = await import("@payload-config");
        const { stopCms } = await import("@/lib/stop-cms");
        await stopCms(await getPayload({ config }));
      } catch (err) {
        logger.error({ event: "cms.shutdown.failed", err }, "Shutdown failed");
        process.exitCode = 1;
      } finally {
        process.exit();
      }
    }
    process.on("SIGTERM", () => { closing ??= shutdown(); });
  }
}
```

- **This host calls `process.exit()` itself.** The server of Next.js holds the process, and the app cannot reach it to close it. So step 4 is missing: a save that is still open after the wait of step 1 can be cut off.
- **`instrumentation.ts` has copies of your files of its own.** `getPayload()` still gives the instance of the routes. Your revalidator is the same one only when the file keeps it on `globalThis`, as [the recipe](../../packages/payload-revalidate/README.md#sender-setup) does. With two copies `flush()` gives `true` at once, and the changes are lost.
- **A CMS that no request has used yet** starts Payload here, with its database connection and `onInit`, and this has no limit. The kill of the container ends it. Nothing is lost then.
- **Readiness** learns about the signal through `shutdownSignals: ["SIGTERM"]` of the manager. `setShutdownState()` called in `instrumentation.ts` reaches only its own copy.

## Limits for a grace time of 30 s

| Step | Limit | At the limit |
| --- | --- | --- |
| Wait for the load balancer | 5 s | It can still send requests to a process that no longer answers. |
| API: server and workers | 15 s | Open requests are cut off. `sms` logs `sms.worker.stop_timed_out`, and the message on its way goes out again after its lease. A sensitive one ends as `CLAIM_LIMIT`. `payment` cuts off its inquiries, a `verify` or a task goes on, and what did not start comes back after its lease. |
| API: `sms.flush()` | 5 s, from the `timeoutPlugin` above. Without it 10 s, the default of `cmsTimeoutMs` | The record of an SMS that was sent can be missing. |
| CMS: server | 5 s | Open requests are cut off. |
| CMS: `flushAfterCommit()` | 5 s | `false`: callbacks still run, and the database closes under them. |
| CMS: `revalidator.flush()` | 5 s | `false`: these pages keep their old content until their cache time ends. |

The API needs 25 s at most, and 30 s without that `timeoutPlugin`, which is the whole grace time. The CMS needs 20 s, and the rest is for `payload.destroy()`, which has no limit. Kubernetes gives 30 s by default and Docker 10 s: with less time, lower the limits so that their sum stays below it.

## The process ends by itself

After these steps a process with its own server needs no `process.exit()`, on Node.js and on Bun. When a limit was reached, some work can still hold it for a while:

- a provider call, for `adapterTimeoutMs`, or a call to the CMS, for `cmsTimeoutMs`
- an open revalidate request, for `timeoutMs` of the revalidator
- a callback or a request handler that keeps a timer or a connection open and does not end
