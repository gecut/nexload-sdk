# Logger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A log call of `@nexload-sdk/logger` never throws, never aborts a prerender, never writes SQL parameters, and costs a fraction of today, on Node, Bun and in the browser.

**Architecture:** The SDK does the default redaction itself in pino's `formatters`, and gives pino only the caller's own paths. The protections live in the pino options, not only in the SDK proxy, because Payload builds its own pino from `getPayloadLoggerConfig()`. Clock and random reads run in an async context that was captured outside any render.

**Tech Stack:** pino 10.4.0 (Payload brings its own pino 9.14.0), Node 22.24, Bun 1.4, esbuild through `@nexload-sdk/bundler`, `node:test`, Next 16.5.3 for the prerender test.

**Spec:** [`docs/superpowers/specs/2026-12-30-next-major-design.md`](../../specs/2026-12-30-next-major-design.md): section 5 "logger", rules R1, R4, R5, R6 and R7, sections 6 to 8.

**Inputs outside the repository:** findings `/tmp/claude-0/s/201295697200/scratchpad/find/logger.json` (`correctedFix` wins over `fix`). Probe scripts of the planner, which all ran: `/tmp/claude-0/s/201295697200/scratchpad/logger-plan/` (`today.mjs` prints today's redaction results, `proto.mjs` is a working sketch of the redactor on both pino versions, `prer.cjs` runs the logger in Next's prerender store, `next/` is a small Next app).

## Global Constraints

- Work only in `/home/user/wt/logger` on `unit/logger`. Change only `packages/logger`, `docs/packages/CORE-PRIMITIVES.md`, `apps/docs/src/content/docs/packages/logger`, `apps/docs/examples/logger.ts`, `skills/logger` and own files in `.changeset`. Do not commit `apps/docs/src/generated` or `apps/docs/public`. Do not edit `pnpm-lock.yaml`, the catalog, `turbo.json`, workflows or `scripts/tests`.
- ESM only. Relative imports in `src` carry `.js`. No new dependency. No native `using` in published code. `engines.node` stays `>=22.12.0`.
- Never lose redaction coverage that exists today. Never skip, weaken or delete a test to get green.
- Keep `globalThis[Symbol.for("@nexload-sdk/logger/state")]` readable by an installed 5.1.0 copy: the outer keys stay `configured` and `fallbackLogger`, and `configured.config.options.redact.paths` stays an array.
- Load `/home/user/wt/logger/skills/logger/SKILL.md` before you touch a log call or a catch block. No `console.*` in `src`.
- Tests read `dist`. Build with `/tmp/claude-0/s/201295697200/scratchpad/bin/heavy pnpm -C packages/logger build`, then run one file with `node --test packages/logger/test/<file>`. The whole suite: `/tmp/claude-0/s/201295697200/scratchpad/bin/heavy pnpm exec turbo run test lint --filter=@nexload-sdk/logger --concurrency=2`. Allow a timeout of 10 minutes; never nest `heavy`.
- A test that needs another configuration state uses `importCopy()` from `test/copies.mjs` or a child process.
- Commits: Conventional Commits, only the paths of the task. End each message with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`
- Public repository: comments and messages state the behaviour, no names of real shops, people or hosts. Plain, short English. No push, no publish, no version or `CHANGELOG.md` edit. Stop only processes that you started.

## Review Focus

1. A static page logs during `next build`. Next 16.5.0 does not run `instrumentation.ts` there (checked with a real build), so nothing has called `configureLogger`. The page must still build. (Task 4)
2. A Payload plugin calls `payload.logger.child({ user: { phone } })`. pino applies no `formatters` to child bindings, so the SDK-side redaction would miss them. (Task 2)
3. A field has a `toJSON` that reveals a sensitive key, for example `Headers` on Bun. Today the line holds a placeholder; it must not become the clear value. (Task 2)
4. An `Error` sits under another key than `err`, for example `{ error }`. Today its own fields are written, and a database error carries its parameters there. (Task 2)
5. The browser logger receives a frozen object, or an object that the caller uses again afterwards. Today the call throws, or replaces the caller's `err`. (Task 5)

## Findings map

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| core-01, consumer-3 SQL parameters in `msg` and `err` | 1 | core-12 active service | 7; repeated keys deferred |
| core-02 cost of the default redaction | 2 | core-13, consumer-11 child built for a disabled level | 3 |
| core-03 URL, Buffer and class instances | 2 | core-14 PostgreSQL codes | 1 |
| core-04 a log call throws | 1 (serializer), 3 (net) | core-15 pretty stream | 6 |
| core-09, consumer-1, seo-2 clock in a prerender | 4 | core-16 plain objects, `AggregateError` | 1 |
| core-10, tooling-01 browser build and `NODE_ENV` | 5 | core-20 capture the shared logger | 7 |
| critic-trace-id-aborts-prerender | 4 | | |

Test gaps closed here: derived `msg` through the proxy and through Payload's pino (1); native values, child, context and base redaction (2); disabled levels, `fatal` before `process.exit` (3); prerender scope (4); browser defaults, `newTraceId`, coverage (5); cause, code, multi-line and colour output (6).

## Deferred

- **core-12, first half: keys written twice.** Kind `api-gap`. The verifier rejected the proposed fix: a comparison on every line costs every caller, and pino writes `base` as a text prefix. Parsers keep the last value. Task 7 adds `getLoggerService()`, which removes the consumer's reason to bind `service` twice.
- **A service-bound logger (`createServiceLogger`) and a public `serializeError` option**, both from alternative fixes. Additive, no defect needs them, and the verifiers call them separate requests.
- **core-14, second place:** the same pattern in `packages/plugin-kit/src/api/index.ts` (`adapterErrorFields`) belongs to the unit `kit`. The new pattern is `/^(?:[A-Z][A-Z0-9_]{1,99}|[0-9A-Z]{5})$/`.
- **A fixture app in the repository with a real `next build`:** design section 7 has one app for four packages, written after their units. Task 4 tests with Next's own prerender store and runs one real build by hand.

- **Limits that stay, all documented in the README or the migration guide where a consumer can meet them:** pino can write into the caller's object if an exact and a wildcard path of the caller meet in one value; the first child of a raw Payload logger is censored from its text only; an error below the top level of the fields keeps its own properties; a custom path through a getter of an instance costs a few microseconds more than in 5.1.0.
- **Browser differences that were there before and stay:** format arguments are not censored (the types do not allow them); `logger.error(err)` without a message has no `msg`; an explicit `err: undefined` in the fields hides the `err` of a child; `resolveTraceId` needs `crypto.randomUUID`, which a page without HTTPS does not have.

## File Structure

| Path | Responsibility |
| --- | --- |
| `src/serialize-error.ts` | `serializeError`: total, bounded, without SQL parameters |
| `src/log-method.ts` (new) | the pino `hooks.logMethod`: derived message, format arguments, the net under a failed line |
| `src/redact.ts` | `DEFAULT_REDACT_PATHS` and `createRedactor` |
| `src/environment.ts` (new) | `isProduction()`, the only read of `NODE_ENV` |
| `src/context.node.ts`, `src/context.browser.ts` | async context and `captureOutside()` |
| `src/config.ts`, `src/proxy.ts`, `src/trace.ts`, `src/pretty.ts`, `src/testing.ts` | as today |
| `bench/log-line.mjs` (new) | benchmark by hand, not part of the tests |
| `test/siblings.mjs` (new) | `payloadPino()` and `nextRequire()`: load the pino of Payload and Next from the packages of this workspace that install them |

---

### Task 1: Errors are serialized safely, whatever they are

Findings core-01, consumer-3, core-04 (serializer), core-14, core-16.

**Files:**
- Modify: `packages/logger/src/serialize-error.ts`, `packages/logger/src/config.ts` (`buildPinoOptions`)
- Create: `packages/logger/src/log-method.ts`, `packages/logger/test/siblings.mjs`, `packages/logger/test/errors.test.mjs`

**Interfaces:**
- Produces: `serializeError(error: unknown, depth?: number): Record<string, unknown>` (same signature, never throws); `createLogMethod(): NonNullable<NonNullable<pino.LoggerOptions["hooks"]>["logMethod"]>` in `log-method.ts`, set as `hooks: { logMethod }` in `buildPinoOptions`; `payloadPino(): typeof import("pino")` in `test/siblings.mjs`, resolved with `createRequire` from `packages/payload-preset/package.json`, then from its `payload`.
- `getPayloadLoggerConfig()` returns `hooks` as a copy, like `serializers`.

- [ ] **Step 1: Write the failing tests** in `errors.test.mjs`. `queryError` is an `Error` with the message `'Failed query: select "id" from "customers" where "phone" = $1\nparams: 09120000000,name'`, own `query` and `params`, and a cause with code `"57014"`.

```js
for (const [name, log] of [["SDK logger", sdkLogger], ["Payload's pino", payloadLogger]]) {
  test(`${name}: SQL parameters never reach a line`, () => {
    for (const call of [
      () => log.error({ err: queryError }), () => log.error(queryError), () => log.error({ err: queryError }, "m"),
      () => log.error({ err: new Error("outer", { cause: queryError }) }),
    ]) assert.doesNotMatch(lineOf(call), /09120000000/);            // NODE_ENV unset: the stack is there too
  });
  test(`${name}: a derived message has the cap of the error`, () => {
    assert.equal(entryOf(() => log.error({ err: new Error("x".repeat(5000)) })).msg, "x".repeat(500));
    assert.equal(entryOf(() => log.error({ err: new Error("a") }, "explicit")).msg, "explicit");
    assert.equal(entryOf(() => log.error({ err: new Error("a"), msg: "own" })).msg, "own");
    assert.ok(lineOf(() => log.error({ err: new Error("x".repeat(5000)) })).length < 4000);   // the stack repeats the message
  });
}
```
  And, through `createTestLogger`:
  - codes `"23505"`, `"40P01"`, `"ECONNREFUSED"` are kept, on the error and on its cause; `"lower case!"`, `"1234"` and `23505` (a number) are not
  - `{ code: "X1", message: "real reason", name: "RemoteError", phone: "0912" }` as `err` gives exactly `{ type: "RemoteError", message: "real reason", code: "X1" }`; without `name` the type is `"object"`
  - `new AggregateError([4 errors])` gives `err.errors.length === 3`, each with `type`, `message` and its code
  - none of these throws, and each still writes one line with its `event`: `message` set to an object, to `undefined`, to a throwing getter; `Object.create(null)` as `err`; a cause that is the error itself; an object whose `code` getter throws keeps its `message`
  - a parameter that holds `"\n    at "` does not reach the stack
  - existing tests in `safety.test.mjs` stay as they are

- [ ] **Step 2: Build, run `node --test packages/logger/test/errors.test.mjs`.** Expected: FAIL (phone found, `code` undefined, `error.message.slice is not a function`).

- [ ] **Step 3: Implement `serializeError`.** Read each field with a guarded getter, so that one bad field does not hide the others; a last `try/catch` returns `{ type: "Error", message: "[unserializable error]" }`. Rules:
  - An `Error`, or any object with a string `message`, gives `type` (a string `name`, at most 100 characters, else `"Error"` or `"object"`), `message`, `code`, `cause` and, for `AggregateError`, at most three `errors`. Causes and `errors` go down to `depth` 2, as today. Never copy another property. Only an `Error` gives a `stack`, and only outside production.
  - Message: a string as it is, `null` or `undefined` as `""`, anything else through a guarded `String()`. Then cut, then cap at 500.
  - Cut: if `"Failed query:"` occurs and `"\nparams:"` follows it, drop everything from `"\nparams:"`. Use `indexOf`, no pattern.
  - Stack: replace the first occurrence of the raw message with the cut and capped one (replacer function, because `$` is special in a string). Then, while a `"Failed query:"` with `"\nparams:"` is left, drop from `"\nparams:"` to the next `"\n    at "`.
  - Other values stay `{ type: typeof value, message }`, with the same cut and cap.

- [ ] **Step 4: Implement `createLogMethod`.** pino sets `msg` from the raw error when no message is given. The hook does it first: only if `args[1] === undefined`, and `args[0]` is an `Error`, or an object with an object under `err` and `msg === undefined`, set `args[1]` to `serializeError(error).message`. Explicit messages stay untouched. Do not add a copy to `proxy.ts`.

- [ ] **Step 5: Build, run `errors.test.mjs` and `safety.test.mjs`.** Expected: PASS. Then run `/tmp/claude-0/s/201295697200/scratchpad/bin/heavy pnpm exec turbo run build --filter=@nexload-sdk/payload-preset`: the config must still fit Payload's `logger` type.

- [ ] **Step 6: Commit**: `fix(logger): keep SQL parameters and malformed errors out of log lines`

---

### Task 2: The SDK redacts, pino gets only custom paths

Findings core-02, core-03; Review Focus 2, 3 and 4.

**Files:**
- Modify: `packages/logger/src/redact.ts`, `packages/logger/src/config.ts`, `packages/logger/src/log-method.ts`
- Create: `packages/logger/bench/log-line.mjs`, `packages/logger/test/redaction.test.mjs`, `packages/logger/test/fixtures/native-values.mjs`

**Interfaces:**
- Consumes: `serializeError`, `createLogMethod`, `payloadPino()` from Task 1.
- Produces: `createRedactor(options: { censor: string; defaults: boolean }): Redactor` with
  `type Redactor = { fields(record: Record<string, unknown>): Record<string, unknown>; argument(value: unknown): unknown; onChild(child: object): void }`. `createLogMethod(redactor: Redactor)`.
- `buildPinoOptions` sets `formatters.log` and `formatters.bindings` to `redactor.fields`, `onChild` to `redactor.onChild`, and `redact` to `{ paths, censor }`, where `paths` holds the caller's paths without those in `DEFAULT_REDACT_PATHS`. `defaults` is `!replaceDefaults`; with `replaceDefaults: true` every caller path goes to pino. `DEFAULT_REDACT_PATHS` keeps its value and export.

- [ ] **Step 1: Add the benchmark.** Copy `/tmp/claude-0/s/201295697200/scratchpad/logger-plan/bench.mjs` to `bench/log-line.mjs`, import `../dist/index.js`, keep the run below ten seconds. Before this unit, best of three, in ns:

| Case | Node 22.24 | Bun 1.4.5 |
| --- | --- | --- |
| message only | 1572 | 2538 |
| 9 flat fields | 9978 | 12294 |
| 9 flat fields in a context | 12749 | 22408 |
| `err` with a cause | 4976 | 6032 |
| disabled trace, long-lived child | 15 | 12 |
| new child, then a disabled trace | 1593 | 2917 |
| new child, then `info` | 13204 | 24354 |

- [ ] **Step 2: Write the failing tests.** `redaction.test.mjs` runs one table against the SDK logger (`configureLogger` in a copy), `createTestLogger` and Payload's pino built from `getPayloadLoggerConfig()`:
  - for each of the ten keys: censored at the top level and one level below; two levels below stays (documented limit)
  - `body`, `req.body`, `req.headers.authorization`, `req.headers.cookie`, `headers.authorization`, `headers.cookie`, `req.token` censored; `req.headers.token` and `order.body` stay
  - the same keys in child bindings, in bindings of a child of a child, in `child.setBindings()` of a raw pino child, in `withLogContext` bindings and in `base`
  - format arguments: `log.info({ a: 1 }, "x %j", { password: "p", user: { token: "t" } })` and `log.info("x %o", { password: "p" })` hold neither value (raw pino loggers only)
  - class instance with an own `phone`; frozen record and frozen nested object; `null` under a sensitive key is censored, `undefined` is not written
  - custom paths: `["nationalCode"]`, `["customer.address.zip"]`, `["*.iban"]` work next to the defaults and in child bindings; `replaceDefaults: true` leaves `password`; a custom `censor` applies to defaults and custom paths; `[...DEFAULT_REDACT_PATHS, "a.b"]` with and without `replaceDefaults` censors all of them
  - the caller's object is not changed: `structuredClone` before equals the object after
  - `getPayloadLoggerConfig().options.redact.paths` is `[]` by default and exactly the caller's paths otherwise
  - state written in the shape of 5.1.0 (options without `hooks`, `onChild` and `formatters.log`) still logs through the new proxy, and `getPayloadLoggerConfig()` returns its options without throwing

  `fixtures/native-values.mjs` asserts by itself, and one test runs it as a child process, so that Bun can run the same file. It logs each value as a top-level field:

```js
assert.equal(field(new URL("http://a.example/x")), "http://a.example/x");
assert.deepEqual(field(Buffer.from("ab")), { type: "Buffer", data: [97, 98] });
assert.equal(field(new Date(0)), "1970-01-01T00:00:00.000Z");
assert.deepEqual(field(shadowsGetter), { id: 5 });               // own data property over a prototype getter
assert.deepEqual(field(ownPhoneWithToJSON), { contact: "[REDACTED]" }); // toJSON() { return { contact: this.phone } }
assert.deepEqual(field(privatePhoneWithToJSON), { phone: "[REDACTED]" }); // toJSON() { return { phone: this.#phone } }
assert.equal(field(throwingToJSON), "[unable to serialize]");
assert.doesNotMatch(line({ headers: new Headers({ authorization: "s3cret" }), req: { headers: new Headers({ cookie: "s3cret" }) } }), /s3cret/);
assert.deepEqual(field(Object.assign(new Error("m"), { params: ["09120000000"] })).message, "m"); // under any key
assert.doesNotMatch(line({ error: Object.assign(new Error("m"), { params: ["09120000000"] }) }), /09120000000/);
```

- [ ] **Step 3: Build, run both.** Expected: FAIL. The coverage cases already pass today and must pass after Step 4 as well; URL, Buffer, `privatePhoneWithToJSON`, `error` and `redact.paths` fail.

- [ ] **Step 4: Implement `createRedactor`.**
  - `fields` walks the own keys once and returns the same object when nothing changes, else one shallow copy. A primitive under a key that is not sensitive costs one `Set` lookup. Sensitive keys at the top level: the ten keys and `body`. The value under `err` is left to the serializer.
  - An object value: an `Error` becomes `serializeError(value)`; an array stays. If it has `toJSON`, take the result of `toJSON()` first and go on with that; if it also has an own sensitive key, call `toJSON` on a copy with the same prototype and those keys censored. A throwing `toJSON` gives `"[unable to serialize]"`. Then, only if an own sensitive key is there, replace the value with a plain shallow copy with these keys censored; otherwise leave it untouched. Under `req` also `body` and `headers.authorization`, `headers.cookie`, with the same `toJSON` rule for `headers`.
  - The `Error` and `toJSON` rules hold with `defaults: false` too, so a custom `*.key` path does not break on a `URL`.
  - `argument` applies the same rules to a format argument itself, then `fields`. `createLogMethod` maps every object in `args` after the first through it.
  - `onChild`: pino resets `formatters.bindings` for a child. Find the own symbol with the description `"pino.chindings"` (the two pino copies have different symbols). If its text matches `"(?:key|…|body)":`, parse it as an object, apply `fields`, and write it back in pino's form (`,"a":1,"b":2`). If it does not parse, write `,"bindings":"[unable to serialize]"`. No symbol: do nothing. Also give the child a `setBindings` that applies `fields` first, once per chain. Comment why the public API is not enough.
  - Browser branch of `createPinoLogger`: `formatters.log` is `(record) => redactor.fields({ ...base, ...record })`; pass `redact` only with custom paths and do not pass `onChild`. The existing browser test must stay green.

- [ ] **Step 5: Build, run the whole suite, then `bun packages/logger/test/fixtures/native-values.mjs`.** Expected: PASS, and Bun exits 0.

- [ ] **Step 6: Run the benchmark on Node and Bun.** Expected: "9 flat fields" at most half of the table (the sketch measured 2171 ns on Node and 2213 ns on Bun), no other case slower. Put both tables in the task report.

- [ ] **Step 7: Commit**: `perf(logger): redact default keys in the SDK and log native values`

---

### Task 3: A log call never throws, and a disabled level costs nothing

Findings core-04 (net), core-13, consumer-11.

**Files:**
- Modify: `packages/logger/src/proxy.ts`, `packages/logger/src/log-method.ts`
- Create: `packages/logger/test/never-throws.test.mjs`

**Interfaces:**
- Produces: `writeFailure(write: (fields: object, msg: string) => void, error: unknown, msg: unknown): void` in `log-method.ts`. It writes `{ event: "logger.write.failed", err: error }` with `msg` if that is a string, else `"Log record could not be written"`, and swallows a second failure.

- [ ] **Step 1: Write the failing tests**
  - `a throwing getter in the fields still leaves a line`: through the SDK logger, `createTestLogger` and Payload's pino, `log.error({ event: "a.b.c", get bad() { throw new Error("getter"); } }, "original")` does not throw and writes one line with `level: "error"`, `event: "logger.write.failed"`, `msg: "original"`, `err.message: "getter"`
  - `child bindings that throw`: `logger.child({ module: "m", get bad() { throw new Error("getter"); } })` does not throw (today `child()` itself throws, because it copies the bindings); its `warn("x")` writes `module: "m"` and `bad: "[unable to serialize]"`
  - `a destination that throws`: `write() { throw new Error("EPIPE"); }` lets no call throw, at any level
  - `a custom wildcard path and a class that shadows a getter`: does not throw, one line
  - `a disabled level creates no pino child`: count serializations with `logger.child({ ctx: { toJSON() { count++; return 1; } } })`. `.trace({}, "m")` and `.isLevelEnabled("trace")` at level `info` leave `count` at 0; `.info("m")` raises it. A getter does not work here, because `createProxy` copies the bindings.
  - `children follow a forced change of the level`, as in the existing test, also after a disabled call
  - `fatal is written before process.exit`: a child process with `NODE_ENV=production` and no destination runs `configureLogger({ service: "s" }).fatal({ event: "app.lifecycle.stopped" }, "bye"); process.exit(1)`; stdout holds the whole JSON line

- [ ] **Step 2: Build, run `never-throws.test.mjs`.** Expected: FAIL, except for the `fatal` test, which pins what works today.

- [ ] **Step 3: Implement.** In `createLogMethod` wrap `method.apply(this, args)`; on a throw call `writeFailure` with the same `method`. This covers Payload's logger. In `forward`: get the active logger, return if `!active.isLevelEnabled(level)`, and only then resolve the child, inside a `try` whose `catch` uses `writeFailure` on the active root (child creation, and the browser, which has no hooks). `child` copies the bindings in a guard: if the copy throws, copy key by key and write `"[unable to serialize]"` for a key that cannot be read. `isLevelEnabled` asks the active root and does not resolve the child: a child of this API never has its own level.

- [ ] **Step 4: Build, run the suite and the benchmark.** Expected: PASS; "new child, then a disabled trace" below 300 ns on Node, "disabled trace, long-lived child" not slower than the table.

- [ ] **Step 5: Commit**: `fix(logger): never throw from a log call and skip work for disabled levels`

---

### Task 4: Logging and trace ids are safe in a prerender

Findings core-09, consumer-1, seo-2, critic-trace-id-aborts-prerender; Review Focus 1.

**Files:**
- Modify: `packages/logger/src/context.node.ts`, `src/context.browser.ts`, `src/config.ts`, `src/trace.ts`, `test/siblings.mjs`
- Create: `packages/logger/test/prerender.test.mjs`, `packages/logger/test/fixtures/prerender.cjs`

**Interfaces:**
- Produces: `type Outside = <T>(read: () => T) => T` and `captureOutside(): Outside` in both context files (Node: `AsyncLocalStorage.snapshot()`; browser: calls `read`), `moduleOutside: Outside` captured when the module loads, and `outside<T>(read: () => T): T` in `config.ts`, which uses `getState().configured?.outside ?? moduleOutside`. `configureLogger` stores a fresh `outside` inside `configured`.
- `nextRequire(): NodeJS.Require` in `test/siblings.mjs`, from `packages/seo/package.json`.

**Decision:** the finding asks for a snapshot in `configureLogger` only. That does not cover `next build`: Next 16.5.0 does not call `register()` there. The module-level snapshot covers it, because page modules load before the render. It is taken once per module copy, never inside a log call. The configured snapshot wins, so a copy that loads late, inside a render, is safe as well.

- [ ] **Step 1: Write the failing test.** `fixtures/prerender.cjs` runs in a child process with `NODE_ENV=production`, `NEXT_RUNTIME=nodejs` and `__NEXT_CACHE_COMPONENTS=true`. It sets `globalThis.AsyncLocalStorage`, loads Next's `date`, `random`, `web-crypto` and `node-crypto` extensions before `dist`, runs each case in a `prerender` work unit store and prints `{ [name]: aborted }` as JSON. Start from `/tmp/claude-0/s/201295697200/scratchpad/logger-plan/prer.cjs`. The test asserts:

```js
assert.equal(result["control: Date.now()"], true);
assert.equal(result["control: randomUUID()"], true);
for (const name of ["warn, not configured", "warn, configured", "error with a cause, configured", "child line with a context",
  "a line of Payload's pino", "a failed line", "resolveTraceId without a header", "resolveTraceId with a bad header",
  "resolveTraceId of a copy that loaded inside the render"]) assert.equal(result[name], false, name);
```
  Further assertions on the captured lines: `time` is an ISO time within a minute of now, and a line inside `withLogContext({ traceId: "trace-1234" }, …)` in the render still has that `traceId`. "Not configured" must run first, in a process of its own state.

- [ ] **Step 2: Build, run `prerender.test.mjs`.** Expected: FAIL; the controls and all named cases print `true`.

- [ ] **Step 3: Implement.** `timestamp: () => outside(pino.stdTimeFunctions.isoTime)` in `buildPinoOptions`; Payload gets it through the options. `resolveTraceId` returns `outside(newTraceId)` for a missing or invalid id. Wrap only these reads, not the write, so that the mixin still sees the caller's context.

- [ ] **Step 4: Build, run the suite.** Expected: PASS, `shared-state.test.mjs` included.

- [ ] **Step 5: One real build, by hand.** Copy the app `/tmp/claude-0/s/201295697200/scratchpad/logger-plan/next` to a new folder next to it. Replace its pages with one static page that calls `logger.warn({ event: "web.page.degraded" }, "x")` and `resolveTraceId({})` from a copy of the built `dist` inside the app folder (Turbopack does not read files outside its root; `pino` is in the linked `node_modules`). Run `next build` with `heavy` and `NEXT_TELEMETRY_DISABLED=1`. Expected: exit 0 and the page is static. The same page with a copy of the `dist` of `/home/user/nexload-sdk/packages/logger`, if that is still the old build, fails. Report both results; commit nothing of it.

- [ ] **Step 6: Commit**: `fix(logger): read clock and random ids outside a prerender`

---

### Task 5: The browser build knows production, and is covered

Findings core-10, tooling-01; Review Focus 5.

**Files:**
- Create: `packages/logger/src/environment.ts`, `packages/logger/test/browser-build.test.mjs`
- Modify: `packages/logger/esbuild.config.mjs`, `src/config.ts`, `src/serialize-error.ts`

**Interfaces:**
- Produces: `isProduction(): boolean`: `try { return process.env.NODE_ENV === "production"; } catch { return false; }`. It is the only read of `NODE_ENV` in `src`. Browser `define` gets `"process.env.NODE_ENV": "process.env.NODE_ENV"` next to `process: "browserProcess"`. A `typeof process` guard does not work, because the define rewrites it.

- [ ] **Step 1: Write the failing tests** in `browser-build.test.mjs`. Bundle `dist/index.browser.js` with `esbuild` (resolve it with `createRequire` from `tools/bundler/package.json`), with and without `define: { "process.env.NODE_ENV": '"production"' }`, and run it in `node:vm` with a recording `console` and `crypto`, without `process`.
  - production: `logger.debug("x")` prints nothing, `logger.info("x")` prints, `err.stack` is undefined, also in the cause
  - without a define: `debug` prints and `err.stack` is a string; no `ReferenceError`
  - with a `process.env.LOG_LEVEL` of `"error"` on the global: `warn` prints nothing

  And with `dist/index.browser.js` imported directly and `console` mocked:
  - `logger.error(Object.freeze({ err: new Error("x") }), "m")` does not throw; after `const fields = { err }`, `logger.error(fields)`, `fields.err === err`; the same for child bindings
  - the redaction cases top level, one below, `req.headers.authorization`, child bindings, `base`, `URL`, class instance with an own `phone`, `replaceDefaults`, custom `censor` and a custom path, compared by value
  - a record has no key `restore` when no custom path is set
  - every level reaches the right console method: `trace`, `debug`, `info`, `success` (console `log`), `warn`, `error`, `fatal` (console `error`)
  - a throwing getter writes `logger.write.failed`; SQL parameters are not in `err`
  - `resolveTraceId({})` is a UUID, a valid header is reused
  - `configureLogger` twice, and with `force`; `getPayloadLoggerConfig().options.base.service`

- [ ] **Step 2: Build, run.** Expected: FAIL on production level and stack, the frozen object, the replaced `err`, and `restore` if Task 2 left it.

- [ ] **Step 3: Implement.** Use `isProduction()` in `resolveLevel`, in the default of `pretty` and in `serializeError`. In the browser branch drop pino's `serialize` option, which writes into the caller's object, and replace `err` with `serializeError(err)` in the merged record inside `formatters.log`. If a failure line needs the caller's method, check that `pino/browser.js` has no `hooks`: the net there is `forward` of Task 3.

- [ ] **Step 4: Build, run the suite.** Expected: PASS.

- [ ] **Step 5: Measure coverage.** `node --test --experimental-test-coverage packages/logger/test/*.test.mjs`, without source maps: Node reports the same source file from two bundles as one of them, and counts imports and types as uncovered. Count `dist/index.js`, `dist/testing.js`, `dist/internal/*` in full, and `dist/index.browser.js` only the blocks under a `// src/` comment (the other blocks are pino and its dependencies). Expected: at least 90 % of these lines in both builds. Add tests for what is missing, or name each line that a unit test cannot reach in the report.

- [ ] **Step 6: Commit**: `fix(logger): honour production in the browser build`, `test(logger): cover the browser build`

---

### Task 6: The development output shows the real reason

Finding core-15.

**Files:**
- Modify: `packages/logger/src/pretty.ts`
- Test: `packages/logger/test/pretty.test.mjs`

- [ ] **Step 1: Write the failing tests** (child process with `pretty: true`, as in the file). The error is `new Error('Failed query: update "x"\nsecond line', { cause })` with code `ECODE`; the cause has the message `duplicate key value violates unique constraint` and the code `23505`.

```js
assert.match(output, /Error \[ECODE\]: Failed query: update "x"\nsecond line\n\s+at /);
assert.equal(output.split("second line").length - 1, 1);
assert.match(output, /\nCaused by: Error \[23505\]: duplicate key value violates unique constraint\n\s+at /);
```
  Also: an error without a code prints `Error: m` as today; two nested causes print two `Caused by:` lines; an `AggregateError` prints each inner error as `\n  - Error [ECONNREFUSED]: …`; with `NODE_ENV=production` and `pretty: true` cause and code appear without a stack; with `process.stdout.isTTY = true` the output of `error` holds `\u001b[31mERROR\u001b[0m`, and an unknown level or an invalid `time` prints without colour and with `--:--:--` (call `createPrettyStream` through `pretty: true` with a `base` or fields that produce it, or leave the line to the coverage report).

- [ ] **Step 2: Build, run `pretty.test.mjs`.** Expected: FAIL: no `Caused by`, no code, `second line` twice.

- [ ] **Step 3: Implement.** Print `type [code]: message`, then the stack from its first `"\n    at "`, then `errors`, then follow `cause` with `Caused by: `. The input is the bounded record of `serializeError`, so the loop ends.

- [ ] **Step 4: Build, run the suite.** Expected: PASS.

- [ ] **Step 5: Commit**: `fix(logger): print code and causes in the development output`

---

### Task 7: Read the active service, capture the shared logger in tests

Findings core-12 (second half), core-20.

**Files:**
- Modify: `packages/logger/src/config.ts`, `src/index.ts`, `src/testing.ts`
- Create: `packages/logger/test/capture.test.mjs`

**Interfaces:**
- Produces: `getLoggerService(): string` from the root entry, in both builds: `base.service` of the active configuration, else `process.env.SERVICE_NAME ?? "unknown"`. No copy of the options.
- Produces from `@nexload-sdk/logger/testing`: `type LogCapture = { entries: LogEntry[]; clear(): void; restore(): void; [Symbol.dispose](): void }` and `captureLogs(options?: Partial<Omit<LoggerOptions, "destination" | "force" | "pretty">>): LogCapture`. `config.ts` gets an internal `replaceConfiguration(options): () => void`, which returns the restore function; `configureLogger` and it build the entry in one place.

- [ ] **Step 1: Write the failing tests**
  - `getLoggerService()` is the service after `configureLogger`, follows `force`, is not changed by an ignored second call, is the same in a second copy, and is `"unknown"` or `SERVICE_NAME` without a configuration
  - `captureLogs({ service: "test", level: "trace" })` sees lines of the shared `logger`, of a module child made before, and of a second copy from `importCopy`; entries go through the real proxy, so `logger.error(new Error("boom"))` gives `entries[0].err.message === "boom"`
  - after `restore()` the first destination gets lines again, the captured `entries` do not grow, and the service is the old one; a second `restore()` changes nothing
  - without a configuration before, `restore()` leaves `configured` undefined and puts the same `fallbackLogger` object back
  - nested captures restore in reverse order; `capture[Symbol.dispose]()` equals `restore()`
  - `configureLogger({ service: "app" })` during a capture is ignored as usual and its warning is captured
  - `clear()` empties the same array

- [ ] **Step 2: Build, run `capture.test.mjs`.** Expected: FAIL: the names are not exported.

- [ ] **Step 3: Implement**, through the shared state, because `testing` can be another copy than the logger under test. The level defaults as in `configureLogger`.

- [ ] **Step 4: Build, run the suite and `node --test scripts/tests/packages.test.mjs`.** Expected: PASS; the browser entry still exports the same names as the Node entry.

- [ ] **Step 5: Commit**: `feat(logger): add getLoggerService and captureLogs`

---

### Task 8: Documentation, skill and changesets

**Files:**
- Modify: `packages/logger/README.md`, `docs/packages/CORE-PRIMITIVES.md` (section 1), `apps/docs/src/content/docs/packages/logger/{index,guides,api,agents,optimization}.mdx`, `apps/docs/examples/logger.ts`, `skills/logger/SKILL.md`, `skills/logger/references/{api-contract,logging-architecture,level-and-event-rules,migration-v4-v5}.md`, `skills/logger/evals/evals.json`
- Create: `skills/logger/references/migration-v5-v6.md`, `.changeset/logger-safe-lines.md`, `.changeset/logger-prerender-and-browser.md`, `.changeset/logger-service-and-capture.md`

- [ ] **Step 1: State what the code does now.** In README, guide pages and skill references:
  - redaction: who does what; class instances, `toJSON` values, child bindings, format arguments; the limit of one level below the top; deeper keys need a path; a `*.key` path of your own runs in pino on every field and costs time on each line; a raw Node request under `req` is not reduced, log its fields instead
  - errors: the new code pattern, the cut at `\nparams:`, the cap of the derived `msg`, `errors` of an `AggregateError`, objects with a string `message`, an `Error` under any top-level key
  - a log call never throws; the event `logger.write.failed`; no `try/catch` around a log call is needed
  - Next.js with `cacheComponents`: a log line and `resolveTraceId` do not abort a prerender; a line written while a page is prerendered appears in the build output, not per request; Next.js 16.5 does not run `instrumentation.ts` in `next build`, so set `SERVICE_NAME` in the build environment if these lines need a service; a `duration` made from `Date.now()` in a Server Component still aborts, use `performance.now()`
  - an `onRequestError` example in `instrumentation.ts`: `logger.error({ err, event: "web.request.failed", method: request.method, route: context.routePath }, "Request failed")`
  - browser: `info` and no stack in a production bundle; the bundler must replace `process.env.NODE_ENV`; without a bundler the build is in development mode
  - `getLoggerService`, `captureLogs` with an `afterEach(() => capture.restore())` example, and when to prefer `createTestLogger`
  - the benchmark table of Task 2 with the new numbers and the command, on the optimization page
  - remove statements that are no longer true, for example that `DEFAULT_REDACT_PATHS` are passed to pino
- [ ] **Step 2: Extend `examples/logger.ts`** with `getLoggerService()` and `captureLogs()`; add the new exports to the tables in README, `api.mdx` and `api-contract.md`. Link `migration-v5-v6.md` from `SKILL.md`. Add one eval: a Server Component that logs a degraded section under `cacheComponents`.
- [ ] **Step 3: Write the changesets**, each only for `"@nexload-sdk/logger"`; the first two `major`, the third `minor`. The same rows go into `migration-v5-v6.md`. Each break as before and after:

| | Before | After |
| --- | --- | --- |
| `getPayloadLoggerConfig().options.redact.paths` | defaults and custom paths | custom paths only; `options` also has `hooks`, `onChild` and more `formatters`: pass the object on as a whole |
| A derived `msg` | the raw `err.message` | at most 500 characters, without query parameters |
| `err` of a failed query | message with `params:` | cut before `params:` |
| `err.code` | starts with a letter | also five characters of `0-9A-Z`, such as `23505` |
| `err` that is an object with a `message` | `[object Object]` | `type`, `message`, `code`, `cause` |
| `{ error: new Error("m") }` | `{}` or its own fields | serialized like `err` |
| `URL` or `Buffer` as a field | throws, or a placeholder | its JSON form |
| A log call with a throwing getter or destination | throws | writes `logger.write.failed`, or nothing |
| Production browser without a `level` | `debug`, with stacks | `info`, without stacks |

  Add what a consumer can delete: `try/catch` around log calls, an own cut of query parameters, a service check through `getPayloadLoggerConfig()`, a forced `configureLogger` in tests.
- [ ] **Step 4: Verify the unit.** With `heavy` and `--concurrency=2`: `pnpm exec turbo run build lint test --filter=@nexload-sdk/logger`; `pnpm exec turbo run test --filter=@nexload-sdk/payload-preset --filter=@nexload-sdk/payload-hooks --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms --filter=@nexload-sdk/seo` (they log through this package); `pnpm exec turbo run test:sqlite --filter=@nexload-sdk/payload-preset`; `pnpm skills:check`; `node --test scripts/tests/packages.test.mjs`; `pnpm --filter docs build`; `pnpm exec changeset status`. Then `git status --short`: restore generated docs that the build changed, only those files. A failure in another unit's test is a report, not an edit.
  Expected: all green. Report test counts, coverage, both benchmark tables, the result of the real Next build, and what was not run.
- [ ] **Step 5: Commit**: `docs(logger): describe redaction, prerender safety and test capture`, `chore(changeset): describe the logger breaks`
