# Healthcheck suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Health probes that end on time, do not pile up, tell the truth about memory and status, and can be served by one `Request -> Response` factory on Next.js and Bun.

**Architecture:** The core manager runs every check and collector through an internal flight pool: one running call per definition, scope and profile, with owned timers and listeners. A new entry `@nexload-sdk/healthcheck/http` holds the route factories and the route protection; `healthcheck-next` and `healthcheck-bun` re-export them. Runtime facts (memory, signals) stay behind `RuntimeAdapter`.

**Tech Stack:** TypeScript 6, ESM, `node:test` on the built `dist`, Bun 1.4 for one test file.

**Spec:** `docs/superpowers/specs/2026-12-30-next-major-design.md` (sections 4, 5 "healthcheck", 6, 7, 8)

## Global Constraints

- Work only in `/home/user/wt/health` on `unit/health`. Never edit another worktree, the main checkout or the consumer repository.
- Change only `packages/healthcheck/**`, `skills/healthcheck/**`, the healthcheck guides and pages, and `.changeset/healthcheck-*.md`. Two small edits outside are planned and named: `scripts/tests/platform.test.mjs` (one path, Task 7) and `apps/docs/scripts/api-packages.mjs` (one entry, Task 7).
- Do not commit `apps/docs/src/generated` or `apps/docs/public`. Do not edit `pnpm-lock.yaml`, the catalog, `turbo.json` or a workflow. No new dependency.
- ESM only; relative imports in `src` carry `.js`; `engines.node` stays `>=22.12.0`, and `^22.23.5 || ^24.22.3 || >=26.13.1` for `healthcheck-payload`. No native `using`.
- The core stays free of `node:*`, Next.js, Bun, Payload, Prometheus and logger imports. `healthcheck-next` does not import `next`.
- R1: whatever starts a timer or listener ends it. No `AbortSignal.timeout`, no `AbortSignal.any`. R3: work that callers may request at the same time runs once and is shared. R4: a Next.js control-flow error passes through. R5: a partial or failed result is never reported as success.
- Load `/home/user/wt/health/skills/logger/SKILL.md` before a catch block. These packages have no logger: a caught error becomes a visible value in the report, never silence. No `console.*`.
- Tests import `dist`. Run them with `/tmp/claude-0/s/201295697200/scratchpad/bin/heavy pnpm exec turbo run test --filter=@nexload-sdk/<name> --concurrency=2`. Below, "run `<name>`" means this command. Lint is the same with `lint`. Never nest `heavy`.
- Never skip, weaken or delete a test to get green. Where the design changes a promise, the step names the old test and its new assertion.
- Stubbing `process.memoryUsage` and the like: assign on `process` and restore in `t.after`. Test files run in their own processes.
- Rerun a failed timing test alone before you judge it. Wait for conditions, not for fixed times. Stop only processes that you started. enola is not installed; skip its steps.
- Coverage: `node --enable-source-maps --test --experimental-test-coverage test/*.test.mjs` in the package folder, after a build. Import and type lines are listed as uncovered; do not count them.
- No push, no publish, no edit of a `version` or `CHANGELOG.md`. Conventional Commits with only the paths of the task. End each message with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`
- Public repository: comments, plans and messages state the behaviour, no names of real shops, people or hosts. Plain, short English.

## Review Focus

1. The app drains with `process.once("SIGTERM", …)`: the signal handler of the SDK must not end the process in the middle of the drain. (Task 4)
2. A connection string that `new URL` refuses, with several hosts or with `/` or `#` in the password, stands in `details`: the credentials must not appear. (Task 6)
3. Callers that give up early, with a short budget or an abort, share a check with patient callers: they must neither cancel it for the others nor start a new query each time. (Task 1)
4. Two managers register the same definition object: each has its own service and shutdown state, so they must not share a run. (Task 1)
5. A token from a secret file ends with a line break: an HTTP header never carries it, so the right token must still be accepted. (Task 7)

## Findings map

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| health-01 no memory limit | 3 | health-17 URL credentials | 6 |
| health-02 unhandled rejection | 1 | health-18 empty CIDR prefix | 7 |
| health-03, consumer-6 pile-up | 1 | health-19 Basic auth, `401`, scheme | 7 |
| health-04 hung collector | 1 | health-20, consumer-12 route factory, missing token | 7 |
| health-05, consumer-8 request time | 7 | health-21 DNS query after the timeout | 5 |
| health-06 segment config in guides | 9 | health-22 Prometheus series and families | 8 |
| health-07 default exit | 4 | health-23 OTel status attribute | 8 |
| health-08, consumer-7 signal listeners | 4 | health-24 `COUNT` per probe | 5 |
| health-09 abort listeners | 1 | health-25 names (2), `name` and `critical` options (5) | 2, 5 |
| health-10 aborted parent | 1 | health-26 concurrency | 2 |
| health-11 abort in a retry delay | 1 | health-27 serializer (6), header (7) | 6, 7 |
| health-12, consumer-16 response body | 5 | health-28 redirects, body validation | 5 |
| health-13 page cache | 3 | health-29 Bun memory | 3 |
| health-14 cgroup limits | 3 | health-30 event loop metrics | deferred; the claim goes in 9 |
| health-15 scope `all` | 2 | critic-nested-health-timeouts | 1, 7 (route), 9 (guide) |
| health-16 optional checks in readiness | 2, 7 | critic-shutdown-check-fails-liveness | 2 |

`correctedFix` wins over `fix` everywhere. Three places differ from it, with a reason:

- **health-07:** the design makes signal handling opt-in. A handler that only asks "am I the last listener?" ends an app that drains with `process.once`: Node.js removes that listener before the next one runs. Checked on Node.js 22.24 and Bun 1.4.5: after `process.on` the count was 1 and the process ended with code 143 in the middle of the drain; after `process.prependListener` the count was 2 and the drain finished. So the handler is prepended.
- **health-01 on Node.js:** the design says that no limit is healthy with a null ratio. The adapter keeps `os.totalmem()` as `totalBytes` for information and computes no ratio from it.
- **health-19:** the correction leaves the token without a scheme for the next major. This is that major.

Test gaps: every line of the `health`, `consumer` and `cross` lists that names this suite has a test in Tasks 1 to 8, with two limits. Next.js is not a dependency here, so the build under `cacheComponents` is a manual check (Task 7, Step 6) and later a route of the fixture app. A large body is cancelled, not read, so the test counts open connections and does not ask for reuse.

## Deferred

All are additive, not needed by the consumer, and no defect requires them (design section 6):

- **health-30:** event loop delay, utilisation and GC metrics. Nothing misbehaves. Task 9 removes the claims.
- **critic-nested-health-timeouts, second half:** a header with the remaining time of the caller. `budgetMs` gives the inner route its own limit; a header would let an anonymous caller choose it.
- **health-03 `cacheMs`, health-20 `redaction` route option, health-25 `retries` option, health-24 `select`:** the corrections leave them out. The defaults of the serializer are already the ones the consumer sets, and `afterRead` hooks may need every field.
- **health-14 walk through `/proc/self/cgroup`:** the correction leaves it out. `process.constrainedMemory()` already follows that path, and Task 3 uses it.

Not in this unit: the Next.js fixture app of design section 7. It must hold one route whose manager is a stub with a constant report, because the real manager reads the clock and would hide a missing opt-in.

## File Structure

| Path below `packages/healthcheck/` | Responsibility |
| --- | --- |
| `core/src/core/timeout.ts` | owned deadline and sleep (public) |
| `core/src/core/flight.ts` | flight pool, internal |
| `core/src/core/config.ts` | `invalidConfig` and value checks, internal |
| `core/src/core/manager.ts` | selection, retries, results; no timers of its own |
| `core/src/http.ts` | public entry `./http` |
| `core/src/route/protection.ts`, `core/src/route/route.ts` | credentials and addresses; handlers |
| `node/src/signals.ts` | one process-wide handler per signal |
| `node/src/network.ts` | `tcpCheck` and `dnsCheck`, moved out of `index.ts` |
| `*/test/*.test.mjs` | one file per topic; helpers in `test/support/` |

---

### Task 1: One bounded run per check

**Files:**
- Create: `core/src/core/flight.ts`, `core/src/core/config.ts`
- Modify: `core/src/core/timeout.ts`, `core/src/core/manager.ts`, `core/src/core/types.ts`
- Test: `core/test/flight.test.mjs`, `core/test/timeout.test.mjs`, `core/test/collectors.test.mjs`

**Interfaces:**
- Produces, public: `HealthRunOptions.budgetMs?: number` (the longest time the whole run may take). `createAbortSignal` and `sleep` keep their signatures.
- Produces, internal:

```ts
// config.ts
export const MAX_TIMER_MS = 2_147_483_647;
export function invalidConfig (message: string): Error; // error.name === "HEALTHCHECK_INVALID_CONFIG"
export function assertDuration (name: string, value: number | undefined): void; // undefined, or finite, > 0 and <= MAX_TIMER_MS
// flight.ts
export type FlightOutcome<T> = { kind: "value", value: T } | { kind: "error", error: unknown } | { kind: "timeout" } | { kind: "aborted", reason: unknown };
export interface FlightResult<T> { outcome: FlightOutcome<T>, observedAt: string, startedAt: number }
export interface FlightRequest<T> { owner: object, key: string, timeoutMs: number, waitMs?: number, signal?: AbortSignal, start: (signal: AbortSignal) => Promise<T> | T }
export function createFlightPool (now: () => number): { join<T> (request: FlightRequest<T>): Promise<FlightResult<T>> }; // never rejects
```

- [ ] **Step 1: Write the failing tests** (the first line of each says what it pins)

```js
// timeout.test.mjs. Count listeners with a signal whose add/removeEventListener are wrapped.
test("dispose removes the listener on the parent signal", …);   // 100 createAbortSignal(1000, parent) + dispose -> 0 left
test("sleep removes its listener when the time is over", …);    // 50 sleep(0, signal) -> 0 left
test("sleep rejects with the reason and clears its timer", …);  // abort -> rejects with signal.reason
// flight.test.mjs. `hang` never settles; the clock is the `now` of a fake runtime where age matters.
test("100 runs at the same time start a check once", …);             // calls === 1; 100 reports with the same value
test("runs after a timeout do not start the stuck check again", …);  // 20 runs, timeoutMs 20: calls === 1, each CHECK_TIMEOUT
test("a stuck check is started again after 30 seconds", …);          // now += 30_000 -> calls === 2, and the second call may answer ok
test("a run waits for a late check and then starts its own", …);     // first call settles during the second run -> calls === 2, status ok
test("a caller that aborts leaves the check running for the others", …); // A CHECK_ABORTED, B ok, ctx.signal not aborted
test("the signal of a check aborts when its last caller aborts", …); // ctx.signal.aborted === true
test("aborted runs of a stuck check do not pile up", …);             // 20 runs that abort after 1 ms: calls === 1
test("a short budget does not cancel a check for others", …);        // A budgetMs 10 -> CHECK_TIMEOUT, B -> ok, calls === 1
test("two managers with the same definition run it for themselves", …); // calls === 2, ctx.service.name is each manager's own
test("another scope or profile is another run", …);                  // calls === 2
test("a check that throws at once cannot end the process", …);
// child process: sync throw with retries { attempts: 1, delayMs: 60 } and timeoutMs 20, then a sync throw with a signal that aborts after the run; exit code 0
test("an aborted signal gives CHECK_ABORTED without starting the check", …); // calls === 0, run() settles
test("checks behind the concurrency limit end when the run aborts", …);      // concurrency 1, 3 stuck checks -> 3 CHECK_ABORTED
test("an abort in a retry delay gives a report", …); // status of the last attempt, error.code CHECK_ABORTED
test("retry delays grow as configured", …);          // fake sleep through mock.timers: linear 10,20,30; exponential 10,20,40; `attempt` === 4
test("retryOn names the statuses to retry", …);      // retryOn ["degraded"]: unhealthy is not retried
test("1000 runs leave no listener on the caller's signal", …); // 5 checks and 1 collector -> 0
test("a budget ends the run and names the pending checks", …); // budgetMs 40, timeoutMs 1000, one ok and one stuck: ok + CHECK_TIMEOUT, durationMs < 500
test("a wrong time is refused", …); // NaN, 0, -1, Infinity, 2 ** 31 for defaults, check, collector and run: name HEALTHCHECK_INVALID_CONFIG
test("a wrong retry policy is refused", …); // attempts NaN, -1, 1.5; delayMs NaN, -1
// collectors.test.mjs
test("a collector that hangs ends at its timeout", …); // metric collector.<name>.up === 0; also with run option timeoutMs
test("a collector that throws gives up 0 and the others still report", …);
test("collectors follow their scopes and merge their resources", …);
```

- [ ] **Step 2: Run `healthcheck`.** Expected: FAIL (listener counts, `calls`, runs that never settle; give each hanging case a `timeout` of 2000 ms).

- [ ] **Step 3: Implement the pool**

The pool holds `WeakMap<object, Map<string, Flight>>`, so an unregistered check needs no cleanup. `join` is this loop:

```text
until = now + min(timeoutMs, waitMs)
repeat
  signal aborted              -> aborted, nothing starts
  now >= until                -> timeout
  flight older than max(30_000, 10 * timeoutMs) -> forget it
  no flight                   -> start one: own AbortController, own timer of timeoutMs, removed from the map when it settles
  flight still on time        -> wait for its outcome, until, or signal; return what comes first
  flight past its deadline or aborted -> wait only until it settles, until, or signal; when it settles, repeat
```

At its deadline a flight gives `timeout` to all who wait and then aborts its signal with the `TimeoutError` of today. When the last waiter leaves through its own signal, the flight aborts with that reason and stays in the map. A waiter that leaves through `waitMs` never aborts it. The timer of a wait decides that it is over, not the clock, so a fake `now` works in tests. Timers and listeners of a waiter end in `finally`; the timer of a flight ends when it settles. Call `start` inside an async function, so a synchronous throw is an outcome. Export the two limits as constants and state them in a comment: at most one new start per check in that time while the old one is stuck.

- [ ] **Step 4: Use it in the manager**

`runCheck` and the collectors call `join` with owner = definition and key = `${scope}:${profile}`. Time limit: definition, then run option, then `defaults.timeoutMs`, then 1000, for both. `waitMs` is what is left of `budgetMs`. A result carries `observedAt` and `durationMs` of the flight it came from. The retry delay stands outside the error path: aborted gives the last result with `error.code = "CHECK_ABORTED"`; a budget that ends during the delay gives the last result as it is. Cap a delay at `MAX_TIMER_MS`. Check times and retry policies at creation, in `register` and `registerCollector`, and at the start of `run`.

- [ ] **Step 5: Run `healthcheck`, `healthcheck-payload`, lint.** Expected: PASS, the old tests unchanged.
- [ ] **Step 6: Commit** `fix(healthcheck): run each check once at a time and end it on time`

---

### Task 2: Names, criticality and the status of a report

**Files:**
- Modify: `core/src/core/manager.ts`, `core/src/core/http.ts`, `core/src/core/types.ts`, `core/src/checks.ts`
- Test: `core/test/config.test.mjs`, `core/test/status.test.mjs`, `core/test/checks.test.mjs`, `core/test/core.test.mjs`

**Interfaces:**
- Consumes: `invalidConfig` (Task 1).
- Produces: `HealthHttpStatusPolicy.nonCritical?: number` (status when only non-critical checks failed; default: `degraded`); `STRICT_READINESS_HTTP_STATUS_POLICY = { ok: 200, degraded: 503, unhealthy: 503, nonCritical: 200 }`; `reportToHttpStatus (report: Pick<HealthReport, "status" | "summary">, policy?: HealthHttpStatusPolicy): number`. `statusToHttpStatus` stays.

- [ ] **Step 1: Write the failing tests**

```js
// config.test.mjs: every refusal has name HEALTHCHECK_INVALID_CONFIG and the message holds the wrong name or value
test("two checks with one name are refused", …);      // in options.checks, and in register()
test("two collectors with one name are refused", …);  // in options.collectors, and in registerCollector()
test("a name is free again after unregister", …);     // register works; unregister removes a check and a collector of that name; false for an unknown name
test("a concurrency that starts nothing is refused", …); // 0, NaN, -1, 1.5
test("no more checks run at once than the limit", …); // 6 checks, concurrency 2 -> highest count 2
// status.test.mjs
test("scope all takes a check as critical when one of its scopes does", …);
// critical { readiness: true, diagnostics: false }, scopes both: "all" -> unhealthy; critical undefined with ["readiness"] -> unhealthy; with ["diagnostics"] -> degraded; critical false -> degraded
test("criticality per scope", …); // undefined: readiness and startup true, liveness and diagnostics false; an object without the scope falls back to that
test("the default policy", …);    // ok 200, degraded 200, unhealthy 503
test("a failed optional check keeps strict readiness at 200", …);
// strict: only a non-critical unhealthy -> 200; a critical degraded -> 503; both -> 503; unhealthy -> 503
test("a policy without nonCritical treats every degraded report alike", …); // { ok: 200, degraded: 429, unhealthy: 503 } -> 429
// checks.test.mjs
test("shutdownCheck fails readiness and leaves liveness alone", …); // after setShutdownState(true): readiness unhealthy, liveness ok with 0 checks; scopes ["liveness"] still possible
test("startupCheck", …);  // false -> unhealthy with started false; true -> ok; async; timeoutMs passes through
test("timerLagCheck thresholds", …); // fake now: lag 99 ok, 100 degraded, 500 unhealthy
test("runtimeInfoCheck and runtimeMetricsCollector", …); // uptime, runtime.info value 1 with labels
```

`core.test.mjs`, "shutdown state is reflected by shutdownCheck": run `readiness` instead of `liveness`. The design changes the default scope; the promise is otherwise the same.

- [ ] **Step 2: Run `healthcheck`.** Expected: FAIL.
- [ ] **Step 3: Implement.** For `all`, a check is critical when it is critical in any scope of its own list. `shutdownCheck` defaults to `["readiness"]`. `reportToHttpStatus` returns `policy.nonCritical ?? policy.degraded` when the status is `degraded` and `summary.criticalFailed === 0`.
- [ ] **Step 4: Run `healthcheck`, lint.** Expected: PASS.
- [ ] **Step 5: Commit** `fix(healthcheck)!: refuse duplicate names and keep optional checks out of readiness`

---

### Task 3: Memory that tells the truth

**Files:**
- Modify: `core/src/core/runtime.ts`, `core/src/checks.ts` (`memoryCheck`), `node/src/cgroup.ts`, `node/src/index.ts`, `bun/src/index.ts`, `bun/package.json`
- Delete: `core/scripts/print-memory-source.mjs` (imports a class that no longer exists)
- Test: `core/test/memory.test.mjs`, `node/test/cgroup.test.mjs`, `node/test/memory.test.mjs`, `bun/test/bun.test.mjs`, `bun/test/real-bun.test.mjs`

**Interfaces:**
- Produces: `ContainerMemorySnapshot.workingSetBytes: number | null`; `ContainerResourceOptions.processLimit?: boolean` (take the limit of `process.constrainedMemory()` when the files give none; default: true only without `root`); `nodeRuntimeAdapter (options?: ContainerResourceOptions): RuntimeAdapter`; metrics `memoryWorkingSetBytes` and `container.memory.working_set_bytes`. In every adapter `constrainedBytes: null` means "no limit".

- [ ] **Step 1: Write the failing tests**

```js
// core memory.test.mjs: stub process.memoryUsage (rss 200 MiB), constrainedMemory, availableMemory; runtime "auto"
test("no limit is healthy with a null ratio", …); // constrainedMemory 18446744073709552000, 2 ** 60, 0, undefined: readiness ok, availableRatio null, constrainedBytes null
test("a limit is measured against the memory of the process", …);
// limit 1 GiB, availableMemory 10 MiB (cache filled the rest): ok, availableRatio 1 - 200/1024, usedRatio 200/1024
test("memoryCheck thresholds", …); // fake adapter: 0.16 ok, 0.15 degraded, 0.05 unhealthy; usedRatio option 0.9/0.95; a limit with a null ratio: degraded
test("without memory data the check is degraded", …); // no getMemory, and rssBytes null: METRIC_UNAVAILABLE
// node cgroup.test.mjs, fixture folders
test("v2 working set leaves out inactive_file", …); // current 500 MiB, max 512 MiB, memory.stat "anon 1\ninactive_file 398458880\n": workingSetBytes 125829120, usageRatio 0.234375, currentBytes unchanged
test("v1 working set leaves out total_inactive_file", …);
test("without memory.stat the working set is the usage", …); // and never below 0
test("a cpuset with every CPU is no limit", …); // cpusetCpus === hostCpuCount, no quota: cpu.isLimited false, confidence "medium", isContainerLikely null
test("a smaller cpuset or a quota is a limit", …); // isLimited true, "high", isContainerLikely true; v1 quota 50000/100000 -> 0.5
test("without a limit in the files the process gives it", …); // root fixture with memory.max "max", processLimit true, constrainedMemory 1 GiB: limitBytes 1 GiB, source "process", usageRatio rss / 1 GiB, confidence "medium"
test("a file without permission is a warning", …); // memory.max with mode 000 -> warnings ["permission-denied:<path>"]; t.skip("root reads every file") when process.getuid() === 0
test("parseCpuList refuses bad input", …); // "3-1", "a", "" -> null
// node memory.test.mjs
test("a cgroup full of page cache is healthy", …); // nodeRuntimeAdapter({ root }), the v2 fixture above: memoryCheck ok, availableRatio 0.765625
test("no limit on Node.js", …); // max "max", constrainedMemory 2 ** 64: ok, ratios null, totalBytes os.totalmem()
test("a limit above the memory of the host is no limit", …);
test("containerResourceCheck thresholds and low confidence", …); // 0.8/0.95 around the ratio; platform fallback "low" -> degraded
test("process and container collectors", …); // names, units, resources.container
test("getCpu, uptime and runtime info", …); // getCpu(previous) returns a delta
// bun.test.mjs: a fake globalThis.Bun { version: "1.4.5", revision: "abc" } on Node.js
test("the adapter reports Bun and its memory limit", …); // name "bun", version, revision; same getMemory result as genericRuntimeAdapter()
test("no limit on Bun is healthy", …);
test("bunRuntimeInfoCheck", …);    // ok with the adapter, degraded with a runtime named "node"
test("bunServerMetricsCheck", …);  // values of the server; null for missing fields; scopes option
// real-bun.test.mjs: run `bun test/support/real-bun.mjs`; t.skip("bun is not installed") only when `bun --version` gives ENOENT
test("the package works on Bun", …); // memoryCheck ok, info.name "bun", a Bun.serve server gives numbers, exit code 0
```

- [ ] **Step 2: Run `healthcheck`, `healthcheck-node`, `healthcheck-bun`.** Expected: FAIL. Add `"test": "node --test test/*.test.mjs"` to `bun/package.json` first.
- [ ] **Step 3: Core.** `constrainedMemory()` at or above `2 ** 60` is null. With a limit: `availableBytes = max(0, limit - rss)` and both ratios from it. Without one: `totalBytes` null, `availableBytes` from `process.availableMemory()`, ratios null. `memoryCheck`: a null ratio is `ok` when `constrainedBytes` is null, else `degraded`; no snapshot or `rssBytes` null is `degraded` with `METRIC_UNAVAILABLE`.
- [ ] **Step 4: Node.js.** Read `memory.stat` with the other files (v2 `inactive_file`, v1 `memory/memory.stat` `total_inactive_file`); `workingSetBytes = max(0, current - inactive)`; `usageRatio = workingSetBytes / limitBytes`. `cpu.isLimited = quotaCpus !== null || cpusetCpus < hostCpuCount`. `isContainerLikely` is true with a limit, else null. A limit from the process uses `rss` as its working set, because the files describe another group. `nodeMemory` uses the snapshot, takes a limit above `os.totalmem()` as none, and keeps `os.totalmem()` as `totalBytes` without a limit.
- [ ] **Step 5: Bun.** `getMemory` is the one of `genericRuntimeAdapter()`. No signal support is added.
- [ ] **Step 6: Run the three packages, lint.** Expected: PASS. On this machine `bun` 1.4.5 is installed, so the real test runs.
- [ ] **Step 7: Commit** `fix(healthcheck)!: treat no memory limit as healthy and leave page cache out`

---

### Task 4: Signals only when asked

**Files:**
- Create: `node/src/signals.ts`
- Modify: `core/src/core/types.ts`, `core/src/core/manager.ts`, `node/src/index.ts`
- Test: `core/test/shutdown.test.mjs`, `node/test/signals.test.mjs`, `node/test/support/signal-app.mjs`

**Interfaces:**
- Produces: `HealthManagerOptions.shutdownSignals?: readonly string[]` (default: none). `RuntimeAdapter.onShutdown` keeps its signature.
- Internal: `export function onSignals (signals: readonly string[], callback: (signal: string) => void): () => void`, registry at `globalThis[Symbol.for("@nexload-sdk/healthcheck-node/signals")]`.

- [ ] **Step 1: Write the failing tests**

```js
// core shutdown.test.mjs with a fake adapter that records onShutdown
test("a manager listens to no signal by default", …);     // onShutdown not called
test("shutdownSignals marks the manager as shutting down", …); // called with ["SIGTERM"]; callback -> isShuttingDown(), readiness unhealthy with details.reason "SIGTERM"
test("dispose ends the tracking", …);                     // disposer called once, also after two dispose()
test("signals without an adapter that knows them are refused", …); // runtime "auto": HEALTHCHECK_INVALID_CONFIG
// node signals.test.mjs: child processes; wait for a "ready" line, then send SIGTERM; each child has a 5 s limit
test("a process without its own handler still ends", …);  // shutdownSignals ["SIGTERM"]: signal === "SIGTERM"; the same with 3 managers
test("a process with nodeRuntimeAdapter and no option ends", …);
test("an app that drains with once is not interrupted", …); // process.once before, and in another child after, the manager: "drained", exit code 0
test("50 managers use one listener", …);                  // listenerCount("SIGTERM") === 1; after dispose() of all: 0
test("a dropped manager can be collected", …);            // --expose-gc: 50 managers dropped, a WeakRef to the first is empty after gc
test("a living manager keeps its tracking after gc", …);  // --expose-gc: gc, SIGTERM with an app handler -> isShuttingDown() true
test("two copies of the package share the listener", …);  // import dist twice with ?copy=2 -> listenerCount 1
```

- [ ] **Step 2: Run `healthcheck`, `healthcheck-node`.** Expected: FAIL.
- [ ] **Step 3: Implement.** One handler per signal, added with `process.prependListener`, so it runs while the `once` listeners of the app are still counted. It calls the living callbacks, then, when `process.listenerCount(signal) === 1`, removes itself and calls `process.kill(process.pid, signal)`; put this in `finally`, so a throwing callback cannot keep the process alive. The registry holds `Set<WeakRef<callback>>`; the returned function holds the callback strongly, and the manager holds that function in `disposers`. Prune empty references at each registration; remove the handler with the last callback. Comment why `prependListener` and why the reference is weak.
- [ ] **Step 4: Run both, lint.** Expected: PASS.
- [ ] **Step 5: Commit** `fix(healthcheck)!: track shutdown signals only on request`

---

### Task 5: Dependency checks that clean up

**Files:**
- Create: `node/src/network.ts`
- Modify: `core/src/http-check.ts`, `node/src/index.ts` (re-export), `payload/src/index.ts`
- Test: `core/test/http-check.test.mjs`, `node/test/network.test.mjs`, `node/test/support/dns-server.mjs`, `payload/test/payload.test.mjs`

**Interfaces:**
- Produces: `critical?: boolean | Partial<Record<HealthScope, boolean>>` on the options of `httpCheck`, `tcpCheck`, `dnsCheck` and `payloadHealthCheck` (default `{ readiness: true, diagnostics: false }`); `HttpCheckOptions.redirect?: RequestRedirect`; `PayloadHealthCheckOptions.name?: string` (default `"payload"`; the return type becomes `HealthCheckDefinition<string>`).
- Test helper: `startDnsServer ({ reply: "silent" | "nxdomain" | "a" }): Promise<{ address: string, queries: () => number, close: () => Promise<void> }>` on `127.0.0.1`.

- [ ] **Step 1: Write the failing tests**

```js
// http-check.test.mjs against node:http servers on 127.0.0.1
test("an unread body does not keep its connection", …); // 200 KB body, 20 runs, status 200 and status 503: open connections reach 0 or 1 within 2 s (today about 20)
test("status forms", …);          // default 200-399, number, list, { min, max }; a mismatch: HTTP_STATUS_MISMATCH with statusCode
test("an expected redirect is not followed", …); // expectedStatus 302 -> ok 302; default follows -> 200; redirect "manual" with the default -> ok 302; redirect "error" -> HEALTHCHECK_DEPENDENCY_UNAVAILABLE
test("validateBody", …);          // true ok; false and a throw: HTTP_BODY_MISMATCH, the throw with causeName and causeMessage
test("responseBytes counts bytes", …); // "سلام login" -> 14
test("a closed port and a slow server", …); // HEALTHCHECK_DEPENDENCY_UNAVAILABLE; CHECK_TIMEOUT with timedOut true
test("method, headers and body are sent; HEAD works", …);
test("critical false makes a dependency optional", …); // readiness degraded
// network.test.mjs
test("tcpCheck", …); // open port ok; closed port TCP_CONNECT_FAILED; the socket is destroyed in both (server sees 0 connections)
test("tcpCheck opens no socket for an aborted signal", …); // direct run() with an aborted signal: unhealthy, 0 connections
test("tcpCheck leaves no listener on its signal", …);
test("dnsCheck", …); // "a" -> ok, records 1; "nxdomain" -> DNS_RESOLVE_FAILED, causeName "Error"
test("a silent DNS server does not hold the process", …);
// child: dns.setServers([address]), 10 runs with timeoutMs 100: every CHECK_TIMEOUT, exit within 5 s of the start (today about 29 s), queries() === 10
// payload.test.mjs
test("without a minimum no count is made", …); // received has pagination false; metrics.totalDocs === null
test("with a minimum the count is read", …);   // no pagination key; totalDocs 3; equal, above and below the minimum; totalDocs missing -> unhealthy
test("options reach the query", …);            // limit, depth, where, scopes
test("two collections in one manager", …);     // name "payload.users" and "payload.pages": 2 results
test("critical option and diagnostics", …);    // diagnostics failure -> degraded; critical false in readiness -> degraded
test("20 probes of a stuck database run one query", …); // timeoutMs 20 -> find called once
```

The old payload test "runs a small deterministic readiness query" now expects `{ collection: "users", limit: 1, depth: 0, where: undefined, pagination: false }`: the call has one more argument.

- [ ] **Step 2: Run `healthcheck`, `healthcheck-node`, `healthcheck-payload`.** Expected: FAIL.
- [ ] **Step 3: `httpCheck`.** `await response.body?.cancel()` with its error ignored on both returns that do not read the body. `redirect` defaults to `"manual"` when a given `expectedStatus` accepts a status from 300 to 399, else to `"follow"`. Count bytes with `TextEncoder`.
- [ ] **Step 4: `tcpCheck`, `dnsCheck`.** TCP: look at `ctx.signal.aborted` before connecting, and remove the abort listener when the check ends. DNS: per run `new Resolver({ tries: 1 })` from `node:dns/promises` with `setServers(dns.getServers())`, and `resolver.cancel()` on abort with a listener that is removed in `finally`; time comes from `ctx.now()`.
- [ ] **Step 5: `payloadHealthCheck`.** Pass `pagination: false` only without `expectedMinDocuments`, and report `totalDocs: null` then: Payload would return the length of the page.
- [ ] **Step 6: Run the three, lint.** Expected: PASS.
- [ ] **Step 7: Commit** `fix(healthcheck): release sockets, DNS queries and counts of dependency checks`

---

### Task 6: A serializer that hides credentials and never throws

**Files:**
- Modify: `core/src/core/serializers.ts`
- Test: `core/test/serializers.test.mjs`

**Interfaces:** Produces no new name. `toHealthJson` returns details and resources that `JSON.stringify` accepts, with `redact: false` too.

- [ ] **Step 1: Write the failing tests** (`includeDetails: true` in each)

```js
test("credentials in a URL are removed", …);
// query mode: "postgres://user:pass@db:5432/x?sslmode=1" under "target" -> "postgres://db:5432/x"; "redis://:pass@cache:6379/0" -> "redis://cache:6379/0"
test("credentials are removed when the URL does not parse", …);
// "postgres://user:pass@a:5432,b:5432/x", "postgres://user:pa/ss@db/x", "postgres://user:pa#ss@db/x", "cannot reach postgres://user:pass@db/x": no output holds the user or a part of the password, in query, origin and full mode; the same for "error: postgres://user:pass@db/x", which parses as a URL without a host
test("origin and full", …); // origin: "https://h.test/a?b" -> "https://h.test"; "redis://:p@cache:6379/0" -> "redis://cache:6379"; full -> "[redacted-url]"; none keeps the text
test("text that is no URL stays", …); // "note: is it up?" is unchanged in query mode
test("secret names", …);    // token, dsn, databaseUrl, database_url, connectionString, connection-string, apiKey -> "[redacted]"; connections: 5 and stringLength: 3 stay
test("ordinary values survive", …); // Date -> ISO string, invalid Date -> null, URL -> redacted URL text, 10n -> "10", Error -> its name, Map -> object, Set -> list, class with toJSON -> its result
test("cycles and throwing getters give a report", …); // "[circular]", "[unserializable]"; the same object twice, not nested, is written twice
test("redact false changes no text and still never throws", …); // URL text stays; BigInt, cycle and Date as above
test("allowedDetailKeys and nested lists", …);
test("errors, stacks and resources", …); // includeStack; resources are redacted; metrics with a BigInt do not throw in stringifyHealthJson
```

- [ ] **Step 2: Run `healthcheck`.** Expected: FAIL.
- [ ] **Step 3: Implement.** One recursive function with an optional policy: without a policy it only makes values serializable. Track the current path, not every seen object. A `toJSON` method is called and its result is cleaned. Name pattern: `/token|secret|password|authorization|cookie|api[_-]?key|connection[_-]?string|dsn|database[_-]?ur[il]/i`. Only text with `://` counts as a URL. Text that `new URL` refuses, or that has no host: in query mode replace `/:\/\/[^\s@]*@/g` with `://`, and in origin and full mode give `"[redacted-url]"` when that pattern matches. In query mode clear `username`, `password`, `search` and `hash`; origin is `protocol//host` when `url.origin` is `"null"`.
- [ ] **Step 4: Run `healthcheck`, lint.** Expected: PASS.
- [ ] **Step 5: Commit** `fix(healthcheck): remove URL credentials and serialize every value`

---

### Task 7: One route factory for every framework

**Files:**
- Create: `core/src/http.ts`, `core/src/route/protection.ts`, `core/src/route/route.ts`
- Modify: `core/package.json` (exports `./http`, `./package.json`), `core/esbuild.config.mjs` (entry `src/http.ts`), `core/src/core/errors.ts`, `next/src/index.ts`, `bun/src/index.ts`, `scripts/tests/platform.test.mjs`, `apps/docs/scripts/api-packages.mjs`
- Test: `core/test/route.test.mjs`, `core/test/protection.test.mjs`, `next/test/route.test.mjs`, `bun/test/route.test.mjs`

**Interfaces:**
- Consumes: `reportToHttpStatus` (Task 2), `HealthRunOptions.budgetMs` and `invalidConfig` (Task 1).
- Produces, from `@nexload-sdk/healthcheck/http`:

```ts
export interface HealthRoute { GET: (request: Request) => Promise<Response>, HEAD: (request: Request) => Promise<Response> }
export type HealthRouteManager = Pick<HealthManager, "run">;
export interface HealthRouteProtection { /* the fields of today */ onMissingToken?: "throw" | "unavailable" }
export interface HealthRouteOptions { /* the fields of today */ budgetMs?: number }
export interface MetricsRouteOptions { contentType: string, serialize: (report: HealthReport) => string, scope?: HealthRunScope, protect?: HealthRouteProtection, budgetMs?: number }
export function createHealthRoute (manager: HealthRouteManager, options: HealthRouteOptions): HealthRoute;
export function createMetricsRoute (manager: HealthRouteManager, options: MetricsRouteOptions): HealthRoute;
```

- `healthcheck-next`: `createNextHealthRoute` is `createHealthRoute`; `createNextMetricsRoute` calls `createMetricsRoute` with the exporter and now also returns `HEAD`; `NextHealthRouteOptions` and `NextHealthRouteProtection` are type aliases; `NextMetricsRouteOptions` gets `budgetMs`. `healthcheck-bun` re-exports both factories and their types. `HEALTH_ERROR_CODES.HEALTHCHECK_TOKEN_MISSING`.

- [ ] **Step 1: Write the failing tests**

```js
// route.test.mjs
test("a prerender stops before a check runs", …);
// a Request in a Proxy whose `headers` throws `bailout`, as Next.js does in a prerender; for the health and metrics route, GET and HEAD, with a stub manager, with and without protect, and with a missing token:
// rejects with that same `bailout` object, and manager.run was not called
test("formats", …);            // json without details, summary with exactly status, scope, observedAt, durationMs, summary
test("includeDetails and headers can be functions", …); // each gets the request or the report
test("cache-control cannot be replaced", …);  // headers { "cache-control": "public" } -> "no-store, max-age=0"; another header passes
test("a service name in another script", …);  // name "فروشگاه", instanceId "ü1": status 200, header is encodeURIComponent of the name
test("optional checks and the strict policy", …); // non-critical unhealthy -> 200; critical degraded -> 503
test("budgetMs reaches the run", …);          // run called with ("readiness", { budgetMs: 800 }); without it with ("readiness") only
test("a nested probe with a budget answers in time", …); // inner route: budgetMs 100, one stuck optional check with timeoutMs 1000; outer check of 1000 ms on it: ok
test("a failed HEAD has no body", …);         // 401 and 503: text ""
test("createMetricsRoute", …);                // content type, text, scope default "all", profile "monitoring", status 200 for an unhealthy report, x-health-status
// protection.test.mjs
test("bearer token", …);   // right 200, wrong 401, "bearer x" 200, without the scheme 401; configured "abc\n" accepts "Bearer abc"
test("missing token", …);  // undefined, "", "  ": throws by default; "unavailable": GET 503 { code: "HEALTHCHECK_TOKEN_MISSING", message: "Healthcheck token is not configured." }, HEAD 503 without body, no-store, run not called
test("onMissingToken alone is no protection", …); // { onMissingToken: "unavailable" } throws
test("basic auth", …);     // right, wrong, broken base64, no colon, "رمز" in UTF-8 200, a password with ":" 200
test("a refusal names its scheme", …); // www-authenticate: 'Bearer realm="health"'; 'Basic realm="health", charset="UTF-8"'; none for addresses only
test("addresses", …);      // allowIps match and miss; /32, /0, /24; both lists must match
test("a malformed address or range is refused", …); // "10.0.0.0/", "10.0.0.0", "10.0.0.0/33", "10.0.0.0/8/9", "10..0.1/8", "0x0a.0.0.0/8", "010.0.0.0/8", "10.0.0.0/8 " -> HEALTHCHECK_INVALID_CONFIG
// next/test/route.test.mjs keeps its tests, and adds
test("metrics formats", …); // content types of prometheus, openmetrics and json; prefix, defaultLabels; HEAD without body
// bun/test/route.test.mjs
test("the Bun package serves the same routes", …); // same function as the core; { GET, HEAD } in a real Bun.serve through test/support/real-bun.mjs
```

`next/test/route.test.mjs`, "strict readiness maps degraded reports to 503": the check becomes critical and returns `degraded`. The old case, an optional check that fails, is now the 200 case above (design section 5: "A non-critical check does not fail readiness").

- [ ] **Step 2: Run `healthcheck`, `healthcheck-next`, `healthcheck-bun`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Move the handler as it is, then change it. The first statement of every handler is `const { headers } = request;`, before the token, the protection and the run, and the protection works on `headers`. Comment it: in a prerender Next.js stops the handler at this read, so no check runs at build time and the answer is never stored; do not catch around it. Set `cache-control` last, from one object literal `{ "cache-control": "no-store, max-age=0" }`: the repository test reads it from the source. Trim the configured token. Octets match `/^(?:0|[1-9]\d{0,2})$/` up to 255, the prefix `/^\d{1,2}$/` up to 32, and a range has exactly one `/`. Decode Basic credentials with `TextDecoder("utf-8", { fatal: true })`; the scheme is case-insensitive. Header values outside printable ASCII go through `encodeURIComponent`.
- [ ] **Step 4: The two edits outside.** `platform.test.mjs` reads the cache header from `packages/healthcheck/core/src/route/route.ts`. `api-packages.mjs` gives `healthcheck` the `entries` form with `@nexload-sdk/healthcheck` and `@nexload-sdk/healthcheck/http`.
- [ ] **Step 5: Run the three packages, `healthcheck-prometheus`, lint, and `heavy node --test scripts/tests/platform.test.mjs scripts/tests/packages.test.mjs`.** Expected: PASS.
- [ ] **Step 6: Check on Next.js 16.5.3.** The scratch app `/tmp/claude-0/s/201295697200/scratchpad/health/napp` links this worktree and has `cacheComponents: true`. Run `NEXT_TELEMETRY_DISABLED=1 heavy node node_modules/next/dist/bin/next build --webpack` there. Before this task `/cached`, a stub manager with a constant report, was `○ (Static)` and the build printed `RUN` four times. Expected now: `/cached` and `/live` are `ƒ (Dynamic)`, no `RUN` line. Put the route table in the task report.
- [ ] **Step 7: Commit** `feat(healthcheck): serve health routes from the core on any framework`

---

### Task 8: Exporters with one series per value

**Files:**
- Modify: `prometheus/src/index.ts`, `otel/src/index.ts`, `next/src/index.ts` (pass the options)
- Test: `prometheus/test/prometheus.test.mjs`, `prometheus/test/families.test.mjs`, `otel/test/otel.test.mjs`, `next/test/route.test.mjs`

**Interfaces:**
- Produces: `PrometheusExportOptions.allowedLabels?: readonly string[]` (added to the built-in list); `NextMetricsRouteOptions` gets `allowedLabels` and `includeDescriptions`; `OtelMetricRecord.value: number`.

- [ ] **Step 1: Write the failing tests**

```js
// families.test.mjs, exact text for one fixed report with two checks
test("each family is one group with its type", …);
// "# TYPE nexload_health_status gauge" then its samples; every name appears in one run of lines; HELP stands before TYPE and only with includeDescriptions
test("samples that become equal are written once and counted", …);
// queue.depth {queue:"a"} 3 and {queue:"b"} 99: one line with 3, and nexload_health_export_dropped_samples 1; with allowedLabels ["queue"]: two lines and no such metric
test("a prefix is a valid name", …); // "my-app" -> my_app_health_status; "9x" -> _9x_health_status; "" -> health_status
test("values and labels", …); // null, NaN, Infinity left out; true 1; text 1; labels escape \, " and line break; empty and unknown labels dropped; an allowed label "queue-name" is written queue_name
test("prometheus types", …); // counter, gauge; info -> gauge; histogram and none -> untyped
test("openmetrics", …);
// counter process.cpu.user_seconds_total -> "# TYPE nexload_process_cpu_user_seconds counter" with sample …_total; a counter without _total -> unknown;
// info runtime.info -> "# TYPE nexload_runtime info" with sample nexload_runtime_info; histogram and none -> unknown; ends with exactly one "# EOF\n"
// otel.test.mjs
test("the status is only in the value", …);  // no `status` attribute on health.status and health.check.status
test("records hold numbers", …);             // true 1, false 0; null, text and NaN are left out; observedAt falls back to the report
test("resource attributes fall back to unknown", …);
// next: allowedLabels and includeDescriptions reach the text
```

- [ ] **Step 2: Run `healthcheck-prometheus`, `healthcheck-otel`, `healthcheck-next`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Collect a `Map` from family name to `{ help, type, samples }`, then print it in insertion order, built-in families first. Within a family the key of a sample is its name and its final label text; the first one stays, each later one adds to the dropped count. The type of a family is the type of its first metric. In OpenMetrics, a counter or info metric whose stripped name is already a family is printed as `unknown` under its full name. HELP escapes `\` and, in OpenMetrics, `"`.
- [ ] **Step 4: Run the three, lint.** Expected: PASS.
- [ ] **Step 5: Commit** `fix(healthcheck)!: export one group per metric and one series per value`

---

### Task 9: Guides, skills and changesets

**Files:**
- Modify: `packages/healthcheck/*/README.md`, `docs/packages/HEALTHCHECK-SUITE.md`, `docs/architecture/SERVICE-BOUNDARIES.md` (line on the Bun event loop), `docs/skills/DOMAIN-SKILLS.md`, `apps/docs/src/content/docs/packages/healthcheck/**`, `skills/healthcheck/**` with their evals
- Create: `.changeset/healthcheck-{manager,memory,signals,checks,routes,exporters}.md`
- Test: `skills:check`, `test:repo`, the docs build

- [ ] **Step 1: Next.js examples (health-06).** The first example of every page is the plain route without any segment export. Next.js 16.5.3 refuses `dynamic`, `revalidate`, `fetchCache`, `runtime` and `dynamicParams` with `cacheComponents` ("Route segment config "dynamic" is not compatible with `nextConfig.cacheComponents`. Please remove it."). State that the factory reads the request first, so the route is request-time in both modes. Keep `runtime = "nodejs"` only in a note for apps without `cacheComponents`. After this step `grep -rn "force-dynamic\|fetchCache" packages/healthcheck skills/healthcheck apps/docs/src/content/docs/packages/healthcheck docs/packages/HEALTHCHECK-SUITE.md` finds only that note and the evals that name the mistake. The seo guides belong to another unit.
- [ ] **Step 2: Behaviour to describe**, in the README, the guide, the docs page and the skill reference that hold the topic today:
  - Manager: one run per check, scope and profile; the 30 s or 10 × timeout rule; `budgetMs`; unique names; when `run()` refuses a value. A shared run does not cancel a query: set `statement_timeout` and `connectionTimeoutMillis` on the pool of the app.
  - Chained probes: the time limit of the outer check must be longer than the budget of the inner route, for example 1000 ms and `budgetMs: 800`. For a large answer use `method: "HEAD"` or a small endpoint.
  - Status: strict readiness and optional checks; `reportToHttpStatus`; scope `all`; `shutdownCheck` in readiness only.
  - Memory: "no limit" against "no data"; working set; `nodeRuntimeAdapter` in containers, because `"auto"` sees only its own process; the Bun adapter now reads the limit.
  - Signals: `shutdownSignals`, what happens without another handler, and that an app or library with its own handler owns the exit. Keep the function that `onShutdown` returns. On Bun call `setShutdownState(true)` before `server.stop()`.
  - Routes: `@nexload-sdk/healthcheck/http`, a `Bun.serve({ routes })` example, `onMissingToken`, the `Bearer` scheme, `WWW-Authenticate`, fixed `cache-control`. Exclude health routes from the matcher of `proxy.ts`.
  - Exporters: `TYPE` lines, families, `allowedLabels`, the dropped count, numeric OTel records without `status`.
  - Remove wrong claims: event loop delay and active handles in `node/index.mdx`, `data` as a result field in `core/guides.mdx`, "Bun event loop" in `SERVICE-BOUNDARIES.md`, "no tests yet" and "ships no route handler" in the Bun skill, the cooperative collector timeout in `custom-checks` and its evals, `x-health-schema` in `route-matrix.md`, the caveats on a raw token and on replaced cache headers.
- [ ] **Step 3: Changesets.** Each names only the packages it changes, as `major`, and shows every break as before and after:

| File | Packages | Breaks |
| --- | --- | --- |
| `manager` | core | duplicate names throw, also in `register()` (call `unregister(name)` first); concurrency, times and retries are checked; concurrent runs share a check; collectors end at their timeout and follow the run option; scope `all` can be `unhealthy`; `STRICT_READINESS_HTTP_STATUS_POLICY` through a route or `reportToHttpStatus` gives 200 for optional checks, while `statusToHttpStatus(report.status, …)` still gives 503; `shutdownCheck()` runs in readiness only, `shutdownCheck({ scopes: ["liveness", "readiness"] })` for the old way; the serializer's name pattern and values |
| `memory` | core, node, bun | no limit: `ok` and null ratios; `usageRatio` from the working set; `cpu.isLimited`, `isContainerLikely`, `confidence`; Bun reports ratios |
| `signals` | core, node | before: `createHealthManager({ runtime: nodeRuntimeAdapter() })` listened; after: add `shutdownSignals: ["SIGTERM", "SIGINT"]`, otherwise readiness stays `ok` during a shutdown unless the app calls `setShutdownState` |
| `checks` | core, node, payload | `totalDocs` is null without a minimum; an expected 3xx is not followed; `HTTP_BODY_MISMATCH` for a throwing `validateBody`; `responseBytes` in bytes; new options |
| `routes` | core, next, bun | a token needs `Bearer`; a malformed CIDR throws; `cache-control` is fixed; new entry, `onMissingToken`, `budgetMs`, `HEAD` for metrics; remove segment config with `cacheComponents` |
| `exporters` | prometheus, otel, next | `TYPE` lines, order and prefix; merged samples; OpenMetrics names; no `status` attribute; `value: number` |

- [ ] **Step 4: Verify the whole unit.** With `heavy`: `pnpm exec turbo run build lint test --filter='@nexload-sdk/healthcheck*' --concurrency=2`; `pnpm skills:check`; `node scripts/audit-reasoning-skills.mjs`; `pnpm test:repo`; `pnpm exec changeset status`; `pnpm exec turbo run build --filter=docs --concurrency=2`. Then restore the generated files: `git checkout -- apps/docs/src/generated apps/docs/public`, after `git diff --stat` shows that nothing else changed there. Measure the coverage of the seven packages; each at least 90 % of lines, or name the lines that a unit test cannot reach. Report the counts, and that the Bun test needs `bun`, which CI does not install.
- [ ] **Step 5: Commit** `docs(healthcheck): describe the next major`, `chore(changeset): describe the healthcheck breaks`
