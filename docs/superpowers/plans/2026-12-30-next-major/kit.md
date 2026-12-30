# Kit (plugin-kit and payload-db) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give payment and sms one worker loop that drains a backlog, survives failures and stops inside a time limit, and database helpers that never report a hold, a claim or a commit that did not happen.

**Architecture:** The worker loop moves into its own file and becomes a small state machine: at most one active and one queued pass, one timer, one stop signal. `payload-db` keeps its signatures and moves its single-row writes to Payload's atomic `updateOne`; only the new batch claim still writes through Drizzle. A new integration suite runs `payload-db` against real SQLite and Postgres.

**Tech Stack:** TypeScript 6.0.3, Node 22.24 `node:test`, Payload 3.97.0 with `@payloadcms/db-sqlite` and `@payloadcms/db-postgres`, Bun 1.4 for one process test.

**Spec:** [`docs/superpowers/specs/2026-12-30-next-major-design.md`](../../specs/2026-12-30-next-major-design.md): sections 4, 5 "plugin-kit" and "payload-db", 6, 7 and 8.

**Inputs outside the repository:** findings and corrections `/tmp/claude-0/s/201295697200/scratchpad/find/kit.json`; gaps `testgaps.json` in the same folder; the probe behind the database facts below `/tmp/claude-0/s/201295697200/scratchpad/kitplan/probe.mjs` (`node probe.mjs sqlite` or `pg`).

## Global Constraints

- Work only in `/home/user/wt/kit` on `unit/kit`. Change only `packages/plugin-kit`, `packages/payload-db` and their docs. Allowed small edits elsewhere, each named in the report: the `packages/payload-db` importer in `pnpm-lock.yaml`, and one Postgres variable in `turbo.json`, `.github/workflows/test.yml` and `docs/workflows/BUILD-AND-RELEASE.md` (Task 5).
- Never commit `apps/docs/src/generated` or `apps/docs/public`. No push, no publish, no edit of a `version` or a `CHANGELOG.md`.
- ESM only; relative imports in `src` carry `.js`. Payload peer `>=3.95.0 <4.0.0`, Zod peer `>=4.6.0 <5.0.0`, `engines.node` `^22.23.5 || ^24.22.3 || >=26.13.1`. No new runtime dependency.
- R1: every timer and parent-signal listener is owned and removed when the work settles; no `AbortSignal.timeout`, no `AbortSignal.any`. R5: a partial or failed result is never reported as success, and a log call never breaks the loop. R6: status and logs hold no SQL parameters, credentials or provider data.
- `./api` must not import `payload` (`cms.test.mjs` checks the built file). No public `.d.ts` or built file of a consumer may name these two packages.
- Existing signatures stay valid: `payment` and `sms` must compile and pass unchanged.
- Never skip, weaken or delete a test. A fake may change its shape; each promise that a test pins today stays pinned.
- Load `/home/user/wt/kit/skills/logger/SKILL.md` before you touch a log call or a catch block.
- `HEAVY=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy` goes before every turbo, tsc, eslint and suite command, never nested. Turbo gets `--concurrency=2`. Postgres for every URL variable: `postgres://postgres@127.0.0.1:55432/nx_kit`. Rerun a failed timing test alone before you judge it. enola is not installed; skip its steps.
- Conventional Commits, only the paths of the task. End each message with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`
- Public repository: comments and messages state the behaviour. No names of real shops, people or hosts. Plain, short English.

## Review Focus

1. The provider or the CMS is down while the queue is full: the loop waits its interval and does not run the backlog through failing calls at full speed. (Task 1)
2. The system clock steps back during a pass: `durationMs` is never negative. (Task 1)
3. A pass calls `stop()` itself, or a second signal calls `stop()` with a shorter limit: neither hangs, and one line is logged. (Task 2)
4. A Payload call fails inside `withTransaction` and the caller catches the error: Payload has rolled the transaction back, so the result must be an error, not a success. (Task 6)
5. A batch claim gets no ids, one id twice, or string ids of numeric rows: no statement for the first, and one claim per row for the others. (Task 7)

## Findings map

| Finding | Task |
| --- | --- |
| core-05 loop dies when the failure log throws | 1 |
| core-07, sms-seal-2 full batch waits the interval | 1 |
| core-18, payment-api-17 `tick()` calls pile up | 1 |
| core-06, payment-api-16, sms-seal-9 pass or CMS call that never settles | 2 (stop, warning), 4 (CMS deadline) |
| critic-serial-shutdown-exceeds-grace | 2, example in 8 |
| core-19 no trace id per pass | 3 |
| critic-worker-inherits-log-context | 3 |
| core-08 `holdRow` without a transaction | 5 |
| consumer-15 `withTransaction` is private | 6 (correct and tested), export handed over below |
| core-11, sms-seal-11 one claim per row | 7 (the `sms` half is handed over below) |

Test gaps closed here: throwing `log.error`, many `tick()` calls (1); `stop()` during a hung pass, two `stop()` calls, one shutdown of several loops (2); start inside a log context, Node and Bun process exit (3); `refusalStatus` with an inherited key (4); `holdRow` with a promise of null and with an ended session, a pending `transactionID`, `claimUnset`, `endLease` success and wrong `claimedAt` (5); commit failure and parallel `withTransaction` (6); the queued and expired-lease condition on a real database (5, 7). The `withDeadline` gaps (timer cleanup, late rejection, synchronous throw) were closed by the foundation unit in `deadline.test.mjs`.

## Deferred

- **A helper that stops several workers.** Additive; the finding calls it optional. `Promise.all` over `stop({ timeoutMs })` gives the same result, because `stop()` signals before its first await. Task 2 tests that pattern.
- **A first pass at once on `start()`** (named in core-07). Additive; both verifiers say no option is needed, and a host can call `tick()`.

## Handed to other units

**payload-hooks** (consumer-15, design section 5): this unit may not change that package. Task 6 makes `withTransaction` safe to publish. The export needs `"@nexload-sdk/payload-db": "workspace:*"` under `devDependencies` of `payload-hooks` and its lockfile entry, and `src/with-transaction.ts`, exported from `src/index.ts`. It is a typed wrapper, because no public `.d.ts` may name the private package:

```ts
import type { PayloadRequest } from "payload";
import { withTransaction as run } from "@nexload-sdk/payload-db";

/** Runs `work` on the request's transaction, opening and committing one when there is none. */
export function withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  return run(req, work);
}
```

**payment**
- `recordVerification` uses `holdRow` only to move `updatedAt` for a `retryable` result. It must use `touchRow`, or that call rejects on a database without transactions. No suite covers it: with a strict `holdRow` the four files that turn transactions off pass today.
- The payment README must say that refunds and card-to-card approval need adapter transactions: `transactionOptions: {}` on SQLite, and not `false` on Postgres (core-08).
- `defaultIntervalMs` takes the smallest `reconcileAfterMs` of the adapters, which `defineAdapterDescriptor` only checks to be above 0. A value above 2147483647 now makes `server.worker()` throw about an `intervalMs` that the host did not set. Cap the default or refuse the descriptor.
- The pass returns `{ more, outcome }`. `more` is true only when the task claim or the stuck list was full and at least one item reached a stored final result.
- Pass the second argument of `pass` to read-only inquiries only: `withDeadline(ms, run, onTimeout, { signal })`. A stopped call rejects with the signal's `AbortError`, which `isAbortLike` accepts, so tell it from a provider timeout by `signal.aborted`. When the pass rejects with that reason, the loop counts a failure and logs no error line; a job wrapper that catches it must not log it as an error either. Provider tasks and a `verify` without callback finish.

**sms**
- `claimMessages` calls `claimLeases(req, MESSAGES_SLUG, rows, now, leaseCutoff, { counter: "claims" })` once for the rows it will send and drops its `payload.update`. Expired and over-limit rows keep `claimLease` plus `endLease`.
- `lockDocuments: false` on `sms-messages` (sms-seal-11) belongs to that unit.
- Read the rows with the `claims` field, and pass their ids as Payload returned them.
- `more` is true only for a full batch with at least one message stored as `sent` or `failed`.

**Both**
- Extend the public worker types with `status()` and `stop(options?)`, the worker options with `runPass`, and pass `slowAfterMs: leaseMs`. Return `outcome: "failure"` from a pass whose error the job wrapper caught, or `status()` calls it a success.
- CMS calls: `callCms((signal) => cms.claimMessages(input, { signal }))` with `createCmsCaller(toError, { timeoutMs, onTimeout })` ends the request itself. READMEs show `timeoutPlugin` on the operations client in any case.
- Stopping several workers inside one grace time, to be shown in both READMEs:

```ts
// The container is killed 30 s after SIGTERM, so every worker gets the same 20 s, at the same time.
await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 20_000 }), paymentWorker.stop({ timeoutMs: 20_000 })]);
```

Text for the changesets of `payment` and `sms`, each written by its own unit once it ships the change:

| Change | Before | After |
| --- | --- | --- |
| Shutdown | `await a.stop(); await b.stop();`, which adds up the waits | the `Promise.all` above; at the limit the worker logs `<package>.worker.stop_timed_out`, and the rows come back after their lease |
| Backlog | a full batch waits `intervalMs` | the next pass follows at once while passes make progress |
| `tick()` | each call during a pass runs one more pass | all calls during a pass share one following pass |
| `intervalMs` | a value that a timer cannot hold became 1 ms | `RangeError` when the worker is created |
| Trace id | none, or that of the request that started the worker | each pass has its own; a `tick()` inside `withLogContext` keeps the caller's |
| Transactions (`payment`) | without adapter transactions, refunds and card-to-card approval ran unprotected | they reject with a `TypeError`; set `transactionOptions: {}` on SQLite and leave it on for Postgres |
| Failed step (`payment`, `sms`) | an error caught inside the transaction could look like success after a rollback | the operation rejects |

## File Structure

| Path | Responsibility |
| --- | --- |
| `packages/plugin-kit/src/api/worker-loop.ts` | new: `createWorkerLoop`, its types, the pass context |
| `packages/plugin-kit/src/api/deadline.ts` | new: `withDeadline`, `isAbortLike`, `assertTimerMs` (internal) |
| `packages/plugin-kit/src/api/index.ts` | re-exports; adapter, CMS and credential helpers |
| `packages/plugin-kit/test/unit/worker-stop.test.mjs`, `worker-context.test.mjs`, `cms-caller.test.mjs` | new unit tests, one topic each |
| `packages/plugin-kit/test/process/worker.mjs` | new: a process that starts and stops a loop |
| `packages/payload-db/src/index.ts` | row updates, leases, transitions |
| `packages/payload-db/src/transaction.ts` | new: `withTransaction`, `openSession` (internal) |
| `packages/payload-db/test/integration/fixture.mjs`, `rows.test.mjs`, `transaction.test.mjs`, `claim-leases.test.mjs` | new: one suite for both databases |

Task order: 1, 2, 3, 4 (plugin-kit), then 5, 6, 7 (payload-db), then 8.

---

### Task 1: A loop that survives, coalesces and drains

**Files:**
- Create: `packages/plugin-kit/src/api/worker-loop.ts`, `packages/plugin-kit/src/api/deadline.ts`
- Modify: `packages/plugin-kit/src/api/index.ts` (move the code, re-export every name it has today)
- Test: `packages/plugin-kit/test/unit/worker-loop.test.mjs`

**Interfaces:**
- Produces:

```ts
export type WorkerPassResult = {
  /** More work is waiting and this pass made progress: the next pass follows at once. */
  more?: boolean;
  /** `failure` when the pass handled its own error. Default `success`. */
  outcome?: "success" | "failure";
};
export type WorkerPassRecord = { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean };
export type WorkerStatus = {
  /** `idle` until `start()`, also for a host that only calls `tick()`. */
  state: "idle" | "started" | "stopping" | "stopped";
  /** ISO start of the running pass; an old one means the pass hangs. */
  runningSince: string | null;
  lastPass: WorkerPassRecord | null;
};
// WorkerLoopOptions.pass: (shouldStop: () => boolean) => Promise<WorkerPassResult | void>
// WorkerLoop gains: status(): WorkerStatus
// deadline.ts, internal: MAX_TIMER_MS = 2 ** 31 - 1; assertTimerMs(name: string, ms: number): void  → RangeError
```

- [ ] **Step 1: Write the failing tests**

```js
test("a throwing logger does not end the schedule, tick or stop", …);
// every log method throws, the pass throws, intervalMs 5: after 80 ms passes >= 5,
// tick() and stop() resolve, no unhandledRejection was seen
test("50 tick calls during one pass run one more pass", …);
// passes === 2, all 50 promises resolve after the second pass ended
test("a full pass is followed at once by the next", …);
// intervalMs 60_000, start() then tick(); pass returns { more: passes < 5 }: 5 passes within 500 ms, then none for 50 ms
test("a failed pass waits the interval whatever it says about more work", …);
// intervalMs 60_000; { more: true, outcome: "failure" }, and a pass that throws: 1 pass after 50 ms
test("tick without start runs one pass", …);           // { more: true }: passes === 1, status().lastPass.more === true
test("status tells the state, the running pass and the last result", …);
// before: { state: "idle", runningSince: null, lastPass: null }; during a pass runningSince is an ISO string;
// after a throw lastPass.outcome === "failure" and JSON.stringify(status()) does not contain the error message;
// after stop state === "stopped"; changing the returned object changes nothing in the loop
test("durationMs is not negative when the clock steps back", …);   // t.mock.method(Date, "now", …) returns less after the pass
test("an interval that a timer cannot hold is refused", …);
// NaN, 0, -1, Infinity, 2 ** 31: createWorkerLoop throws RangeError /intervalMs/
```

- [ ] **Step 2: Run them.** `$HEAVY pnpm exec turbo run test --filter=@nexload-sdk/plugin-kit --concurrency=2`. Expected: the new tests FAIL, the old ones pass.

- [ ] **Step 3: Implement**

State: `active` and `queued` pass promises, one `timer`, `lastPass`. `tick()` starts a pass when none is active, else returns the one queued pass. A queued pass checks `stopped` before it runs. After each pass of a started loop, clear the timer and set it to `0` when `more` is true and `outcome` is not `failure`, else to `intervalMs`; so a `tick()` restarts the interval. Measure durations with `performance.now()`. Each log call goes through one local guard that drops what the logger throws, with a comment that says why nothing is logged there. `status()` returns fresh objects. `withDeadline` uses `assertTimerMs`, with the same message as today.

- [ ] **Step 4: Run the tests again**, then `$HEAVY pnpm exec turbo run lint test --filter=@nexload-sdk/plugin-kit --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms --concurrency=2`. Expected: PASS.

- [ ] **Step 5: Commit**: `fix(plugin-kit): keep the worker loop alive, share queued ticks and drain a full queue`

### Task 2: Stop within a time limit

**Files:**
- Modify: `packages/plugin-kit/src/api/worker-loop.ts`, `packages/plugin-kit/src/api/deadline.ts`
- Test: create `packages/plugin-kit/test/unit/worker-stop.test.mjs`; extend `deadline.test.mjs`

**Interfaces:**
- Consumes: Task 1.
- Produces:

```ts
export type WorkerStopOptions = {
  /** Longest wait for the running pass. 0 does not wait. Without it, or with Infinity, the wait has no limit. */
  timeoutMs?: number;
  /** Ends the wait when it aborts. */
  signal?: AbortSignal;
};
// WorkerLoop.stop(options?: WorkerStopOptions): Promise<void>
// WorkerLoopOptions.pass: (shouldStop: () => boolean, signal: AbortSignal) => Promise<WorkerPassResult | void>
// WorkerLoopOptions.slowAfterMs?: number      one warning when a pass runs longer, for example the lease
// WorkerLoopOptions.events gains: slow?: string (default "worker.pass_slow"), stopTimedOut?: string (default "worker.stop_timed_out")
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, onTimeout: (ms: number) => Error, options?: { signal?: AbortSignal }): Promise<T>;
```

- [ ] **Step 1: Write the failing tests**

```js
test("stop resolves at its limit when the pass never settles", …);
// stop({ timeoutMs: 50 }) resolves in 40..500 ms; one warn "demo.worker.stop_timed_out" with waitedMs; no "stopped" line;
// the pass signal is aborted with reason.name "AbortError"; status().state === "stopping" and runningSince is set
test("the pass signal stays quiet while stop still waits", …);   // a pass of 30 ms, stop({ timeoutMs: 1_000 }): never aborted, "stopped" logged
test("a signal ends the wait", …);                               // aborted after 20 ms, and one already aborted
test("two stop calls at once both wait and log once", …);
test("a second stop with a shorter limit returns first", …);     // stop() pending, stop({ timeoutMs: 20 }) resolves
test("a pass that stops its own loop does not hang", …);         // await stop({ timeoutMs: 20 }) inside the pass
test("stop drops a queued pass", …);                             // tick() during a pass, then stop(): 1 pass
test("a wrong timeoutMs still stops the schedule", …);           // NaN and -1: RangeError, and no pass afterwards
test("two loops stopped together share one limit and start no new call", …);
// both passes hang; Promise.all of two stop({ timeoutMs: 100 }) takes under 180 ms; shouldStop() is true in both before the first await
test("a slow pass warns once", …);                               // slowAfterMs 20, pass 80 ms: one warn "demo.worker.pass_slow"
test("stop leaves no timer and no listener", …);
// process.getActiveResourcesInfo() Timeout count and getEventListeners(signal, "abort").length as before, after a drained and an abandoned stop
// deadline.test.mjs
test("withDeadline ends with the reason of the outer signal", …); // rejects with signal.reason, the inner signal is aborted
test("withDeadline does not call run when the outer signal is already aborted", …);
test("withDeadline leaves no listener on the outer signal", …);   // success, failure, timeout, abort: 0 listeners; 1_000 calls on one signal: 0
```

- [ ] **Step 2: Run them.** Command of Task 1, Step 2. Expected: FAIL.

- [ ] **Step 3: Implement**

`stop()` sets `stopped` and clears the schedule timer before its first await, then checks `timeoutMs`. Each call waits for the active pass or its own limit. The first limit that is reached aborts the loop's one `AbortController` and clears the slow-pass timer, so an abandoned pass keeps no timer of ours. Exactly one closing line per loop: `stopped` when the pass ended inside a wait, else the warning. A limit above `MAX_TIMER_MS` waits without a timer. Log fields: `{ event, waitedMs, outcome: "failure" }` with `<label> stopped waiting for its running pass`, and `{ event, limitMs, outcome: "failure" }` with `<label> pass is slow`.

- [ ] **Step 4: Run** the command of Task 1, Step 4. Expected: PASS.

- [ ] **Step 5: Commit**: `feat(plugin-kit): stop a worker within a time limit and signal its pass`

### Task 3: Each pass has its own log context

**Files:**
- Modify: `packages/plugin-kit/src/api/worker-loop.ts`
- Create: `packages/plugin-kit/test/unit/worker-context.test.mjs`, `packages/plugin-kit/test/process/worker.mjs`

**Interfaces:**
- Consumes: Tasks 1 and 2; `getLogContext`, `resolveTraceId` and `withLogContext` of `@nexload-sdk/logger` (already a dependency; external in every consumer).
- Produces: `WorkerLoopOptions.runPass?: (pass: () => Promise<void>) => Promise<void>`: wraps every pass, for a host with its own request context.

Behaviour: a scheduled pass runs outside the context of the code that called `start()`, with a new `traceId`. A pass from `tick()` runs in the caller's context, keeps its `traceId` and gets a new one when there is none. A shared `tick()` uses the context of the first caller.

- [ ] **Step 1: Write the failing tests**

```js
test("scheduled passes do not carry the bindings of the caller of start", …);
// start() inside withLogContext({ traceId: "first-request", customerId: 42 }) and inside a second AsyncLocalStorage:
// in 3 passes customerId is undefined, the other store is undefined, the 3 trace ids differ and none is "first-request"
test("lines and trace headers of one pass share its trace id", …);  // getLogContext() before and after an await; traceHeaders()
test("tick keeps the trace id of its caller", …);                   // "caller-trace"; without a context: a new valid id
test("runPass wraps scheduled passes and ticks", …);                // a host AsyncLocalStorage set in runPass is visible in the pass
test("a runPass that rejects early does not let passes overlap", …);
// runPass calls pass() without await and throws: peak of active passes is 1, one failure line, no unhandledRejection
test("a runPass that never runs the pass is a failure", …);         // lastPass.outcome "failure", /runPass/ in the logged error
test("a runPass that swallows the error still counts as a failure", …);
for (const runtime of ["node", "bun"]) test(`a stopped worker lets the ${runtime} process exit`, …);
// spawns test/process/worker.mjs: start, two passes, stop({ timeoutMs: 100 }) with a pass that never settles; exit code 0 within 5 s.
// bun: skipped with the reason "bun is not installed" when `bun --version` fails; node always runs
```

- [ ] **Step 2: Run them.** Expected: FAIL (the process test of Node may already pass).

- [ ] **Step 3: Implement**

Take one `AsyncLocalStorage.snapshot()` at module level and run each scheduled pass through it. Do not import `node:async_hooks`: `payment` and `sms` build with platform `neutral`, which cannot resolve it. Read it as `globalThis.process?.getBuiltinModule?.("node:async_hooks")` and fall back to a plain call; a probe gave a clean context this way on Node 22.24 and Bun 1.4. The comment states the limit: a module that is first loaded inside a request takes that request's context, so load it at startup. `resolveTraceId({})` gives a new id. The loop waits for the pass itself, not only for `runPass`, and calls the pass once even when `runPass` calls it twice.

- [ ] **Step 4: Run** the command of Task 1, Step 4. Expected: PASS, and both consumers build with their configuration unchanged.

- [ ] **Step 5: Commit**: `fix(plugin-kit): run each worker pass in a log context of its own`

### Task 4: A deadline for CMS calls

**Files:**
- Modify: `packages/plugin-kit/src/api/index.ts` (`createCmsCaller`), `packages/plugin-kit/src/cms/index.ts` (`refusalStatus`)
- Test: create `packages/plugin-kit/test/unit/cms-caller.test.mjs`; extend `cms.test.mjs`

**Interfaces:**
- Consumes: `withDeadline`, `assertTimerMs`.
- Produces:

```ts
/** A function gets a signal that aborts at the deadline, so it can end the request; a started promise is only abandoned. */
export function createCmsCaller(
  toError: (error: unknown) => unknown,
  options?: { timeoutMs: number; onTimeout: (ms: number) => Error },
): <T>(operation: Promise<T> | ((signal: AbortSignal) => Promise<T>)) => Promise<T>;
// The return type has no name: the .d.ts of a consumer would import it from the private package.
// Use ReturnType<typeof createCmsCaller>.
```

- [ ] **Step 1: Write the failing tests**

```js
test("a CMS call that never settles ends at the deadline", …);  // promise and function form: code "CMS_TIMEOUT" from onTimeout; the function's signal is aborted
test("without options a call has no deadline", …);              // both forms resolve; the function form gets a signal that is not aborted
test("the error of a call goes through toError in both forms", …); // also a function that throws synchronously
test("a late rejection after the deadline is handled", …);      // no unhandledRejection
test("a wrong timeoutMs fails when the caller is created", …);  // NaN, 0, 2 ** 31: RangeError /timeoutMs/
// cms.test.mjs
test("refusalStatus ignores inherited keys", …);                // "toString", "constructor", "__proto__" → 409
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `refusalStatus` uses `Object.hasOwn`, like `translateDefinedError`. The check of `timeoutMs` at creation matters: a started promise must never be left without a handler.
- [ ] **Step 4: Run** the command of Task 1, Step 4. Expected: PASS.
- [ ] **Step 5: Commit**: `feat(plugin-kit): give CMS calls an optional deadline`

### Task 5: Row updates on Payload's atomic update, and a hold that is real

**Files:**
- Modify: `packages/payload-db/src/index.ts`, `packages/payload-db/package.json`, `pnpm-lock.yaml`, `turbo.json`, `.github/workflows/test.yml`, `docs/workflows/BUILD-AND-RELEASE.md`
- Create: `packages/payload-db/test/integration/fixture.mjs`, `packages/payload-db/test/integration/rows.test.mjs`
- Test: also `packages/payload-db/test/unit/transitions.test.mjs`

**Interfaces:**
- Produces: `claimField`, `touchRow`, `holdRow`, `claimUnset`, `endLease` and `transition` with today's signatures and return values. `field` stays the column key, so `delivery_status` still names `status` in the group `delivery`. Fixture: `setup({ transactions = true } = {})` → `{ payload, req(), create(data), read(id), destroy() }`, `usesTransactions(payload)` and `onPostgres()`.

Facts from the probe, on both databases: `payload.db.updateOne({ collection, where, data, req, options: { atomic: true } })` runs one conditional `UPDATE`, joins the request's transaction and returns `null` when no row matched. The id belongs in `where`: as `id` it skips the condition. `updatedAt: null` leaves `updatedAt` alone. A group needs nested data and a dotted path. `{ exists: false }` is `IS NULL`, so an empty string counts as set, as today.

- [ ] **Step 1: The suite and its wiring**

`package.json`: `"test:integration": "node --test --test-force-exit test/integration/*.test.mjs"`, `"test:postgres": "NEXLOAD_TEST_DB=postgres node --test --test-force-exit --test-concurrency=2 test/integration/*.test.mjs"`, and `@payloadcms/db-postgres` and `@payloadcms/db-sqlite` as `catalog:` dev dependencies. Run `pnpm install --offline`; `git diff pnpm-lock.yaml` may show only the importer `packages/payload-db`. Add `PAYLOAD_DB_POSTGRES_URL` to both `env` lists of `turbo.json`, to the integration job of `test.yml` (and `payload-db` to its comment on full suites), and to `BUILD-AND-RELEASE.md` ("eight variables").
The fixture follows `packages/sms/test/integration/fixture.mjs`: no fallback without a URL, one schema per boot that is dropped at the end, `typescript: { autoGenerate: false }`, the `setImmediate` and plain line before `getPayload`, and `transactionOptions: {}` only for SQLite with transactions. Collection `kit-jobs`: `status` select (`queued`, `claimed`, `sent`, `failed`), `claimedAt` date, `claims` number with default 0, `note` text, `owner` relationship, group `delivery` with select `status` (`pending`, `queued`, `delivered`), array `items`, `total` number.

- [ ] **Step 2: Write the failing tests**

```js
// rows.test.mjs, on both databases
test("holdRow refuses without a real transaction", …);
// SQLite with transactions: false, inside withTransaction: TypeError /needs an open transaction/ and updatedAt is unchanged
test("holdRow refuses when the named session has ended", …);       // after rollbackTransaction with the id still on req: same TypeError
test("holdRow waits for a transactionID that is still a promise", …);
test("two transactions that hold one row add up", …);
// each: holdRow, read total, write total + 1. Final total === number of fulfilled calls; on Postgres both are fulfilled
test("claimField changes a group column once", …);                 // "delivery_status": [true, false] for two calls at once; stored value is new
test("claimField leaves updatedAt and every other field alone", …);// deepEqual of the whole document except the field, with items and owner set
test("claimUnset: won, lost, wrong status, empty string", …);      // text, date and relationship fields; two at once: one true
test("endLease ends only the lease that the caller holds", …);
// right claimedAt: the updated document; other claimedAt, or status "sent": null and nothing written
test("claimLease takes queued and expired rows only", …);          // queued; claimed before, at and after the cutoff; sent
test("a rolled-back request undoes the update", …);                // claimField, touchRow, claimUnset
// transitions.test.mjs
test("a field that is not one column of the collection is a TypeError", …);
// "missing", "items", "delivery", "delivery_missing": /no column "…" on "kit-jobs"/, and updateOne was not called
test("holdRow with a promise of null is a TypeError", …);
```

- [ ] **Step 3: Run them.** `PAYLOAD_DB_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_kit $HEAVY pnpm exec turbo run test test:integration test:postgres --filter=@nexload-sdk/payload-db --concurrency=1`. Expected: the `holdRow` and column tests FAIL; the others pin today's behaviour.

- [ ] **Step 4: Implement**

One private `updateWhere(req, collection, where, data): Promise<boolean>` calls `updateOne`; all six functions use it. Keep the guard for an adapter that is not SQL, because others ignore `atomic`. A private `fieldPath(req, collection, key): string[]` walks `flattenedFields` of the collection, through named groups and tabs, and throws today's `TypeError` for anything that is not one column (unknown, localized, `hasMany`, `array`, `blocks`, several `relationTo`). It must throw before the write: Payload ignores an unknown key and still returns the row. In a `where`, put `or` inside `and`: Payload before 3.97.0 applies only one of two siblings. `holdRow` awaits `req.transactionID` and requires `sessions[id].db`. `claimLease` keeps its Drizzle update until Task 7.
The unit fakes get `collections` and a recording `updateOne`. "Runs on the request session" checks that the request is passed on; the rollback test proves the rest on a real database.

- [ ] **Step 5: Run** Step 3 again, then with `PAYMENT_POSTGRES_URL` and `SMS_POSTGRES_URL` set to the same database `$HEAVY pnpm exec turbo run test:integration test:postgres --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms --concurrency=1`, and `$HEAVY pnpm exec turbo run build --filter='!docs' --concurrency=2` followed by `$HEAVY pnpm test:repo`, which reads the `dist` of every package. Expected: PASS.

- [ ] **Step 6: Commit**: `test(payload-db): run on SQLite and Postgres`, then `fix(payload-db): refuse a hold without a transaction and write through Payload's atomic update`

### Task 6: A transaction that tells the truth

**Files:**
- Create: `packages/payload-db/src/transaction.ts`, `packages/payload-db/test/integration/transaction.test.mjs`
- Modify: `packages/payload-db/src/index.ts` (re-export `withTransaction`), `packages/payload-db/test/unit/transitions.test.mjs`

**Interfaces:**
- Consumes: the fixture of Task 5.
- Produces: `withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T>`, unchanged in type.

Facts from the probe: a Payload call that fails inside the transaction rolls it back and deletes `req.transactionID`. When `work` catches that error, later writes commit one by one, and today `withTransaction` resolves. On Postgres a failed statement aborts the transaction, and its `COMMIT` resolves although nothing is stored; `session.db.execute("select 1")` rejects in that state. With both checks patched into the built files, the payment suite on SQLite (187 tests) and the sms suite on Postgres (62 tests) passed.

- [ ] **Step 1: Write the failing tests** (both databases)

```js
test("a commit that fails rejects and stores nothing", …);
// a deferred foreign key (SQLite: PRAGMA defer_foreign_keys; Postgres: DEFERRABLE INITIALLY DEFERRED); req.transactionID is undefined after it
test("a caught failure of a Payload call inside work rejects", …);
// create a row, update an id that does not exist and catch it, resolve: rejects /rolled back/, the first row is not stored
test("a caught failed statement rejects on Postgres", …);
// Postgres: rejects /rolled back/ with a cause, 0 rows. SQLite: resolves and the row is stored, because its transaction goes on
test("parallel calls on one request share one transaction to the end", …);
// A resolves at once, B writes after 30 ms: one begin, one commit, both rows stored
test("a failing owner waits for joined work before it rolls back", …);   // A rejects at once, B writes after 30 ms: no row stored
test("a joined call neither commits nor rolls back", …);
test("without adapter transactions work runs and its result is returned", …);   // SQLite, transactions: false
```

- [ ] **Step 2: Run them** with the command of Task 5, Step 3. Expected: the caught-failure and parallel tests FAIL.

- [ ] **Step 3: Implement**

The owner remembers the id that it opened. After `work`: wait until all joined calls of this request have settled; if `req.transactionID` is no longer that id, or its session is gone, throw `new Error("The transaction was rolled back before its commit, because an operation inside it failed.")`; where `session.db.execute` exists, run `select 1` and throw the same error with its `cause`; then commit. A rollback waits for joined calls too. Joined calls register in a module-level `WeakMap<PayloadRequest, Set<Promise<unknown>>>` before their first await, or an owner that ends in the same tick misses them. The JSDoc states the limits: a request whose transaction Payload itself opened has no such wait, and an error of a database call must leave `work`.

- [ ] **Step 4: Run** the command of Task 5, Step 3, and the `payment` and `sms` suites of Task 5, Step 5. Expected: PASS.

- [ ] **Step 5: Commit**: `fix(payload-db): reject when a transaction ended before its commit`

### Task 7: Claim a batch in one statement

**Files:**
- Modify: `packages/payload-db/src/index.ts`
- Create: `packages/payload-db/test/integration/claim-leases.test.mjs`

**Interfaces:**
- Consumes: the fixture of Task 5.
- Produces:

```ts
/** Claims every row that is `queued`, or `claimed` before `leaseCutoff`. Returns the ids this caller won, in the order of `rows`. */
export async function claimLeases(
  req: PayloadRequest,
  collection: string,
  rows: readonly ({ id: string | number } & Record<string, unknown>)[],
  now: Date,
  leaseCutoff: Date,
  options?: { counter?: string }, // a top-level number field that each claim raises by one
): Promise<(string | number)[]>;
// claimLease keeps its signature and calls claimLeases with one row
```

- [ ] **Step 1: Write the failing tests** (both databases; SQLite with `transactions: false` for the races)

```js
test("three workers that claim the same rows win each row once", …);
// 40 rows, one list reversed, 10 rounds: won ids are unique, together all 40, no call rejects (no deadlock)
test("a claim changes status, claimedAt and the counter in one statement", …);
// 9 rows, counter "claims": 1 UPDATE counted at drizzle.update; claims 1, updatedAt unchanged
test("rows with different counters take one statement per value", …);   // claims 0, 0, 3 and null → 1, 1, 4, 1; 3 statements
test("a row whose counter moved since it was read is not claimed", …);
test("only queued and expired rows are claimed", …);                    // the cases of claimLease in one call
test("no rows run no statement, and one id twice is claimed once", …);
test("string ids of numeric rows are found and returned as given", …);
test("Postgres: a row that another transaction holds is skipped at once", …);   // one held, one free: only the free one, under 1 s
test("a claim rolls back with its transaction", …);
```

- [ ] **Step 2: Run them.** Expected: FAIL, `claimLeases` is not exported.

- [ ] **Step 3: Implement**

Group the rows by their counter value (`null` and missing count as 0 and match `IS NULL`). Per group one Drizzle `update … returning id` with the lease condition and `counter = value read`; the guard replaces an SQL expression, which the adapters do not expose. On Postgres the condition goes into `id IN (SELECT id … FOR UPDATE SKIP LOCKED)`, so two workers never wait for or deadlock each other; `adapter.name === "postgres"` decides, and without it the plain condition is used. SQLite writes one statement at a time. Set `adapter.lastWriteTimestamp = Date.now()` after a win, as Payload's own writes do, so the next read does not go to a replica. `claimLease` now returns `false` at once for a locked row, which the next pass finds again; say so in its JSDoc. Remove what is left of the old Drizzle types.

- [ ] **Step 4: Run** the command of Task 5, Step 3, and the `payment` and `sms` suites of Task 5, Step 5. Expected: PASS.

- [ ] **Step 5: Commit**: `feat(payload-db): claim a batch of leases in one statement`

### Task 8: Docs, changeset and proof

**Files:**
- Modify: `packages/plugin-kit/README.md`, `packages/payload-db/README.md`, `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` (the two rows of these packages)
- Create: `.changeset/kit-worker-loop-and-leases.md`

Both packages are private: they have no guide in `docs/packages`, no page in `apps/docs` and no skill. The pages of `payment` and `sms` change with their own units.

- [ ] **Step 1: READMEs.** Every export of `src` with its options, the log events and their defaults, the rules of `more` and `outcome`, the context rules of Task 3, and the shutdown example of "Handed to other units". `payload-db`: which functions need a transaction, the limits of `withTransaction`, `claimLeases` with an example, and how to run the suites on both databases.

- [ ] **Step 2: Changeset**, `minor` for `@nexload-sdk/plugin-kit` and `@nexload-sdk/payload-db`, no other package, with before and after:

| Break | Before | After |
| --- | --- | --- |
| `createWorkerLoop` `intervalMs` | any number | above 0 and at most 2147483647, else `RangeError` |
| `tick()` during a pass | one pass per call | one shared pass |
| `holdRow` without a transaction | `true`, nothing held | `TypeError`; use `touchRow` to move `updatedAt` only |
| `withTransaction` after a caught failure | resolved | rejects; let the error leave `work`, or do the risky call outside |
| `claimLease` on a locked Postgres row | waits | `false` at once |

- [ ] **Step 3: Verify the unit**

With `PAYLOAD_DB_`, `PAYLOAD_HOOKS_`, `PAYMENT_`, `SEO_` and `SMS_POSTGRES_URL` set: `$HEAVY pnpm exec turbo run build lint test test:types test:integration test:postgres --filter=@nexload-sdk/plugin-kit --filter=@nexload-sdk/payload-db --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms --filter=@nexload-sdk/seo --filter=@nexload-sdk/payload-hooks --concurrency=1`, then `$HEAVY pnpm exec turbo run build --filter='!docs' --concurrency=2`, `$HEAVY pnpm test:repo`, `pnpm skills:check` and `pnpm exec changeset status --since=<the commit before this plan>` (this checkout has no `main` branch, so the command fails without a base).
Coverage of each package's own source, from its folder: `node --test --experimental-test-coverage --enable-source-maps` over its unit files, and for `payload-db` also its integration files. At least 90 % of lines, or name the lines that a test cannot reach.
Expected: all green, a clean tree after the commit. Report the suite counts, whether Bun ran, and each file changed outside the two packages.

- [ ] **Step 4: Commit**: `docs: describe the worker loop and the lease helpers`, `chore(changeset): describe the kit changes`
