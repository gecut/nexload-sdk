# @nexload-sdk/plugin-kit

**Internal and unpublished (`"private": true`).** Runtime pieces shared by `@nexload-sdk/payment` and `@nexload-sdk/sms`.

Both packages list this package under `devDependencies`. The repo bundler externalizes only `dependencies` and `peerDependencies`, so its code is bundled into each consumer's `dist`; consumers never install it. Rule for consumers: no public `.d.ts` or built `.js` may reference `@nexload-sdk/plugin-kit` (each consumer's `internal-deps` test checks it).

Package-specific errors are injected as factories, so `PaymentError` and `SmsError` stay each package's own. Event names are passed in by the caller, so log events keep their package prefix.

## `@nexload-sdk/plugin-kit/api`

Runs on the API server. Imports no `payload` (a test checks the built file).

| Export | What it does |
| --- | --- |
| `createWorkerLoop(options)` | Scheduler of a queue worker. See [Worker loop](#worker-loop). |
| `withDeadline(ms, run, onTimeout, { signal }?)` | Runs `run(signal)` and rejects with `onTimeout(ms)` at the deadline, even if `run` ignores the signal. Its timer keeps the process alive and is cleared when `run` settles. An `ms` that is not above 0 and at most 2147483647 (so also `NaN` and `Infinity`) rejects with a `RangeError`, and `run` is not called. When the given `signal` aborts first, it rejects with the reason of that signal and aborts the one of `run`; if that happened before its turn, `run` is not called. |
| `isAbortLike(error)` | `TimeoutError` or `AbortError` by name. |
| `adapterErrorFields(error)` | The only parts of an adapter error that may be logged: name and a short upper-case `code`. |
| `createCmsCaller(toError, { timeoutMs, onTimeout }?)` | Awaits CMS operations and translates their errors, with an optional deadline. See [CMS calls](#cms-calls). |
| `translateDefinedError(error, known, make, isOwn)` | Turns a defined CMS error with a known code into the package's own error. Every other error is returned unchanged. |
| `openCredentials({ opener, schema, sealed, fail })` | Opens and validates sealed credentials; seal and schema errors are dropped without a cause. `fail(code)` gets a `CredentialsFailure`. |

Types: `WorkerLoop`, `WorkerLoopOptions`, `WorkerPassResult`, `WorkerPassRecord`, `WorkerStatus`, `WorkerStopOptions`, `CredentialsFailure`.

### Worker loop

```ts
const worker = createWorkerLoop({
  label: "Demo worker",
  intervalMs: 10_000,
  slowAfterMs: leaseMs,
  log: logger.child({ module: "demo-worker" }),
  events: { started: "demo.worker.started", stopped: "demo.worker.stopped" },
  pass: async (shouldStop, signal) => {
    const claimed = await claimJobs({ limit: 50 });
    let finished = 0;

    for (const job of claimed) {
      if (shouldStop()) break;
      // Only a read-only call of `handle` may end with the signal.
      if (await handle(job, { signal })) finished += 1;
    }

    return { more: claimed.length === 50 && finished > 0 };
  },
});

worker.start();
```

| Option | Meaning |
| --- | --- |
| `intervalMs` | Time between the end of one pass and the start of the next scheduled one. |
| `pass(shouldStop, signal)` | One pass. `shouldStop()` is true once `stop()` was called: start no new call then. `signal` aborts only when a `stop()` gave up waiting; hand it to calls that are safe to cut off, such as reads. |
| `runPass?` | Wraps every pass. See [Log context of a pass](#log-context-of-a-pass). |
| `slowAfterMs?` | Logs one warning when a pass runs longer, for example than the lease of its rows. |
| `log`, `label` | The logger, and the subject of its messages: `Demo worker started`. |
| `events` | The event names, see below. |
| `startedFields?` | Extra fields of the `started` line. |

`intervalMs` and `slowAfterMs` must be above 0 and at most 2147483647, the longest time that a timer can hold. Another value throws a `RangeError` when the loop is created.

**`start()`** sets the first pass after `intervalMs`. For a pass at once, call `void worker.tick()` as well. A second `start()`, or one after `stop()`, does nothing.

**`tick()`** runs one pass now and resolves when it has ended. Passes never overlap. All `tick()` calls made during a pass share one following pass. It works without `start()`, never rejects because of a failed pass, and starts nothing after `stop()`. A pass must not await `tick()` of its own loop.

**What a pass returns** decides when the next one starts:

| Result | Next scheduled pass |
| --- | --- |
| nothing, `{}` or `{ more: false }` | after `intervalMs` |
| `{ more: true }` | at once |
| `{ outcome: "failure" }`, with or without `more`, or a throw | after `intervalMs` |

- Return `more: true` only when the batch was full **and** the pass made progress: at least one item reached a stored final result. Otherwise the loop runs the same rows again without a pause.
- Return `outcome: "failure"` when the pass caught and logged its own error. Otherwise `status()` calls it a success.

**`status()`** returns a copy of the state, for a health check. It holds no error text.

| Field | Value |
| --- | --- |
| `state` | `idle` until `start()`, then `started`. After `stop()`: `stopping` while a pass runs, else `stopped`. |
| `runningSince` | ISO start of the running pass, or `null`. An old one means that the pass hangs. |
| `lastPass` | `{ startedAt, durationMs, outcome, more }` of the last pass, or `null`. |

**`stop({ timeoutMs?, signal? })`** ends the schedule for good, at once, and drops a queued pass. Then it waits for the running pass.

- Without `timeoutMs` the wait has no limit; `0` does not wait. An abort of `signal` ends the wait too.
- At the limit it logs one warning, aborts the `signal` of the pass and resolves. The pass may still run: its rows come back after their lease.
- Each call has its own limit. A pass that awaits `stop()` of its own loop must give one.
- A `timeoutMs` that is `NaN` or negative rejects with a `RangeError`, after the schedule was stopped.

`stop()` tells every pass to end before its first await, so several workers share one grace time:

```ts
// The container is killed 30 s after SIGTERM, so every worker gets the same 20 s, at the same time.
await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 20_000 }), paymentWorker.stop({ timeoutMs: 20_000 })]);
```

Do not await them one after another: the waits add up. The whole order, with the wait for the load balancer, the limits and the CMS side, is in [Shutdown order](../../docs/architecture/SHUTDOWN.md).

### Log events

| `events` key | Default | Level | When | Fields |
| --- | --- | --- | --- | --- |
| `started` | none, required | `info` | `start()` | `startedFields` |
| `stopped` | none, required | `info` | `stop()`, no pass is running any more | |
| `failed` | `worker.pass_failed` | `error` | A pass or `runPass` threw. One line for each failed pass, and none for a pass that rejects with the reason of its own `signal`: `stopTimedOut` already told it. | `err`, `durationMs`, `outcome` |
| `slow` | `worker.pass_slow` | `warn` | A pass runs longer than `slowAfterMs`. | `limitMs`, `outcome` |
| `stopTimedOut` | `worker.stop_timed_out` | `warn` | `stop()` gave up waiting. | `waitedMs`, `outcome` |

A loop logs `stopped` or `stopTimedOut`, once, however often `stop()` is called. A logger that throws does not end the schedule and does not make `tick()` or `stop()` reject. A pass that returned `outcome: "failure"` gets no line from the loop.

### Log context of a pass

- A scheduled pass has a new `traceId` and nothing else in its log context. It does not see the context of the code that called `start()`.
- A pass from `tick()` runs in the context of its caller and keeps its `traceId`. It gets a new one when there is none. A shared pass uses the context of the first caller.
- `runPass(pass)` wraps every pass, for a host with a request context of its own. Await `pass()` once. The loop waits until both have ended. The pass counts as failed when the wrapper rejects, does not call `pass()` before it ends, or catches its error.
- The clean context is the one in which the module was loaded. Import it at startup, not first inside a request.

```ts
createWorkerLoop({
  // ...
  runPass: (pass) => requestContext.run({ traceId: getLogContext().traceId }, pass),
});
```

### CMS calls

```ts
const callCms = createCmsCaller(toDemoError, { timeoutMs: 15_000, onTimeout: (ms) => new DemoError("CMS_TIMEOUT", { ms }) });

const jobs = await callCms((signal) => cms.claimJobs({ limit: 50 }, { signal }));
```

- The operation is a function that gets a `signal`, or a started promise. An error of the operation is rethrown through `toError`.
- With the options, a call that has not settled after `timeoutMs` rejects with `onTimeout(timeoutMs)`, which does not go through `toError`. The `signal` aborts at that moment, so a function that passes it on ends the request. A started promise is only abandoned.
- A timeout does not say that nothing happened: the CMS may still have done the work.
- Without the options there is no deadline.
- A `timeoutMs` that is not above 0 and at most 2147483647 throws a `RangeError` when the caller is created.

## `@nexload-sdk/plugin-kit/cms`

Payload side. Needs `payload` (types only).

| Export | What it does |
| --- | --- |
| `constantTimeEqual(a, b)`, `hasServiceToken(req, token)` | Bearer service-token check in constant time. |
| `adminAction(scope, options, run)` | Admin-only `POST /:id/<action>` endpoint: 403 for others, the package's own error becomes a 4xx with its code. Logs `<scope.event>_forbidden` and `<scope.event>_refused` at `warn`. Any other error goes on to Payload. |
| `json(status, body)`, `refusalStatus(code, statuses)` | Response helper (`no-store`) and status lookup: the code's own entry in `statuses`, else 409. |
| `sameInstant(a, b)` | Two ISO strings name the same instant. |

Types: `ActionScope`, `AdminActionOptions`.

## Runtime constraints

`./api`: any server runtime. Without `node:async_hooks` a scheduled pass keeps the context of its caller. `./cms`: Payload server only.

## Tests

`pnpm exec turbo run test --filter=@nexload-sdk/plugin-kit`. One test starts and stops a loop in a process of its own, on Node and on Bun; the Bun one is skipped when `bun` is not installed.
