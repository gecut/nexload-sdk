# payload-operations for the next major Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `@nexload-sdk/payload-operations` tells callers the truth about failures, holds no timer or listener after a call, does less work per request, and lets a host set limits per operation and observe each one.

**Architecture:** First the integration suite moves to Payload's real router and to both databases, so that the later changes are judged from outside. Then the contract core, the server (dispatch, error boundary, observer) and the client (answers, deadline, transport) change one part at a time. The JSON on the wire does not change at all; only what each side does with it.

**Tech Stack:** TypeScript 6.0.3, Zod 4.6.7, Payload 3.97.0, `@payloadcms/sdk` 3.97.0, `node:test`, esbuild through `@nexload-sdk/bundler`.

**Spec:** [`docs/superpowers/specs/2026-12-30-next-major-design.md`](../../specs/2026-12-30-next-major-design.md): sections 4, 5 "payload-operations", 6, 7 and 8.

**Inputs outside the repository:** `/tmp/claude-0/s/201295697200/scratchpad/find/operations.json` (findings; `correctedFix` wins over `fix`) and `testgaps.json` (area `operations`) in the same folder.

## Global Constraints

- Work only in `/home/user/wt/operations` on `unit/operations`. Change only `packages/payload-operations`, its docs and its skills. The allowed exceptions are named in the task that needs them.
- Payload peers `>=3.95.0 <4.0.0`, Zod peer `>=4.6.0 <5.0.0`, `engines.node` `^22.23.5 || ^24.22.3 || >=26.13.1`. ESM only. No native `using`. No new runtime dependency.
- **The wire is fixed.** Payment and SMS call this package from API to CMS, and both sides deploy separately. Success is the encoded output (200) or an empty 204. An error is `{ code, defined, message, status, data? }`. A field may be added, never renamed, removed or given a new meaning.
- Relative imports in `src` carry `.js`. Only `src/server/**` may value-import `payload`; only `src/cms/**` may import `@payloadcms/sdk`. ESLint enforces both.
- Tests import from `dist`, and test scripts do not build. Run them through turbo:
  `HEAVY=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy`
  `$HEAVY pnpm exec turbo run test --filter=@nexload-sdk/payload-operations --concurrency=2`
  Prefix turbo, tsc, eslint and suites with `$HEAVY`, never nested, with a long timeout.
- A test that boots Payload sets `typescript: { autoGenerate: false }`. Postgres is `postgres://postgres@127.0.0.1:55432/nx_operations`.
- Before a log call or a catch block, load `skills/logger/SKILL.md`. A log call never throws and never holds a body, a credential or error `data`.
- Never skip, weaken or delete a test to get green. Where a task changes an expected value, the task names the test and the reason.
- No edit of `version`, `CHANGELOG.md`, `apps/docs/src/generated` or `apps/docs/public`. No push, no publish. enola is not installed here; skip its steps.
- Public repository: say what the code does; no names of real shops, people or hosts; plain, short English.
- One or more Conventional Commits per task, only its paths, message ending after a blank line with exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. One side is upgraded and the other is not: the bytes of a success, a defined error and a validation error stay the same. (Task 4)
2. A URL arrives with other letter case or a trailing slash: it still reaches the right operation with the right access rule, as today. (Tasks 1 and 3)
3. A proxy answers 422 with its own body: the caller must not see `INPUT_VALIDATION_FAILED`, which means "never sent" and carries `data.issues`. (Task 6)
4. The caller's signal is already aborted when the call starts: the call rejects with the caller's reason and leaves no timer. (Task 7)
5. The host's observer throws or returns a rejected promise: the response is unchanged, the process stays up, and the failure is logged. (Task 5)

## Findings map

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| 01 one matcher per operation | 3 | 13 error data that JSON cannot hold | 4 |
| 02 async Zod everywhere | 2 | 14 hidden schema failure of error data | 4 |
| 03 real HTTP status lost | 6 | 15 undeclared errors pass through | 4 |
| 04 message text compared | 6 | 16 `Headers` instance dropped | 7 |
| 05 errors across `"use cache"` | 8 | 17 growth on a long-lived signal | 7 |
| 06 inherited names as access rule | 3 | 18 timeout above the timer limit | 7 |
| 07 aborted upload logged as failure | 4 | 19 access function reads the body | 4 (message), 9 (docs) |
| 08 wrong `basePath` in the docs | 9 | 20 paths that differ in case | 2 |
| 09 body limit per operation | 3 | 21 adapter with a `Request` body | 7 |
| 10 timeout per operation | 7 | 22 no server hook | 5 |
| 11 brands of two copies | 2 | 23 binary bodies | deferred |
| 12 abort while the body loads | 6 | 24 plugin object frozen | 7 |

Findings 03 and 15 ship in the same release, and 15 comes first.

**Test gaps:** router, two sets on one base path, collection slug, CORS, preflight (1); base path rules, case, two copies (2); own keys and bad leaves (3); body stream, media type, BigInt, undeclared errors, body read by access, log text (4); failure bodies, envelopes, abort (6); deadline, signals, native source, memory, plugins, headers, real fetch (7); `safe` tuples (8). The last line of the list, Postgres, is Task 1.

## Deferred

All are `api-gap` or `next-feature`. Design section 6 allows it: they are additive, the consumer has a correct way today, and no defect needs them.

- **23, binary input and output.** The verifier asks for a separate design: multipart needs its own limits and access rules. Return photos travel as base64 within the limit of Task 3.
- **05, second report: a `digest` on `CMSOperationError` and `readCMSErrorDigest`.** The design chose the serializable result form (Task 8), which also carries `data`. Two ways would compete.
- **22, the `wrap(next, context)` form.** The verifier of the second report leaves it out: a trace context can be opened around the Payload route handler.
- **19, a second-stage `authorize` hook.** The verifier rejects it: `req.clone()` in access and a check in the handler both work.

## File Structure

| Path in `packages/payload-operations` | Responsibility |
| --- | --- |
| `src/internal/codec.ts` (new) | the only place that calls Zod to parse, encode or decode |
| `src/server/create-payload-endpoints.ts` | checks options once, builds the operation map and the two endpoints |
| `src/server/request-body.ts` (new) | reads, bounds and parses the request body |
| `src/server/execute-operation.ts` | access, input, handler, output, in that order |
| `src/server/report.ts` (new) | failure log and observer call |
| `src/errors/http-status-error.ts` (new) | HTTP status to framework error |
| `src/errors/control-flow.ts` (new) | recognises the control-flow errors of Next.js |
| `src/errors/to-result.ts` (new) | serializable result |
| `src/plugins/timeout/deadline.ts` (new) | one timer and one listener with an end |
| `tests/integration/fixture.mjs`, `cases.mjs` (new) | one Payload app and the shared cases for both databases |
| `tests/unit/helpers.mjs` (new) | `postEndpoint`, fake requests |

In the tasks, a path that starts with `src/` or `tests/` is inside `packages/payload-operations`.

---

### Task 1: The integration suite runs through Payload's router, on SQLite and Postgres

**Files:**
- Create: `packages/payload-operations/tests/integration/{fixture,cases,postgres.test}.mjs`
- Modify: `packages/payload-operations/tests/integration/sqlite.test.mjs`, `packages/payload-operations/package.json`
- Modify outside the unit, each a few lines: `turbo.json`, `.github/workflows/test.yml`, `pnpm-lock.yaml` (one importer entry)

**Interfaces:**
- Produces: `createOperationsFixture({ db, key }): Promise<{ payload, baseURL, fetch, client, token, wire, destroy }>`. `fetch(url, init)` calls `handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key, request: new Request(url, init) })` from `payload`. `baseURL` is `"http://localhost:3000/api"`. `wire` is an array of `{ status, text, headers }`.
- Produces: `runCases(t, fixture)`; script `test:postgres`; variable `PAYLOAD_OPERATIONS_POSTGRES_URL`.

- [ ] **Step 1: Write fixture and cases.** Move the four checks of today's `sqlite.test.mjs` with all their assertions. The fixture has `users` (auth) and `orders`, `cors: ["https://app.example.com"]`, and three endpoint sets: the current contract on the default base path; a second set `orders.note` on the same base path with `maxBodyBytes: 64`; a third set with `basePath: "/orders"`, which is also a collection slug. New cases:

```js
await t.test("two sets on one base path are both reachable, each with its own limit", …);
// orders.create with 200 bytes -> 200; orders.note with 200 bytes -> 413 PAYLOAD_TOO_LARGE; with 20 bytes -> 200
await t.test("an unknown operation gets Payload's own 404", …);       // status 404, body.message starts with "Route not found"
await t.test("letter case and a trailing slash still reach the operation", …); // /operations/ORDERS/Create and /operations/orders/create/ -> 200
await t.test("a base path that starts with a collection slug is not reachable", …); // POST /api/orders/<operation> -> 404
await t.test("CORS headers are on 200, 204, 401, 422 and the preflight", …);
// Origin https://app.example.com -> access-control-allow-origin equals it on all five; OPTIONS answers 204
```

- [ ] **Step 2: Write `postgres.test.mjs`.** `postgresAdapter({ pool: { connectionString }, schemaName })` with `schemaName` `operations_<12 hex>`. A missing URL throws `PAYLOAD_OPERATIONS_POSTGRES_URL is not set`: the script is asked for by name, so it must not pass without a database. `destroy` ends Payload, then runs `SET lock_timeout = '10s'; DROP SCHEMA "<name>" CASCADE`, as the payment fixture does. Before `getPayload`, await `setImmediate` and print one plain line (foundation plan, "For the package units").

- [ ] **Step 3: Wire it.** `test:sqlite` runs `tests/integration/sqlite.test.mjs`; `test:postgres` runs `node --test --test-force-exit tests/integration/postgres.test.mjs`. Add dev dependency `"@payloadcms/db-postgres": "catalog:"` and run `pnpm install --lockfile-only`, then `pnpm install --frozen-lockfile --offline`. Add the variable to `env` of `test:integration` and `test:postgres` in `turbo.json` and to the `integration` job of `test.yml`. Correct the comment above "Test on SQLite and Postgres", which names this package as one without a Postgres suite.

- [ ] **Step 4: Run**
`PAYLOAD_OPERATIONS_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_operations $HEAVY pnpm exec turbo run test:sqlite test:postgres --filter=@nexload-sdk/payload-operations --concurrency=2`, then `$HEAVY node --test scripts/tests/tasks.test.mjs`.
Expected: PASS. These cases describe today's behaviour. If one fails, check it against Payload's `handleEndpoints.js` before you change the expectation.

- [ ] **Step 5: Commit** `test(payload-operations): run the integration suite through Payload's router on SQLite and Postgres`

---

### Task 2: Contract core: shared brands, unique paths, synchronous schemas

**Files:**
- Create: `src/internal/codec.ts`, `tests/unit/copies.test.mjs`, `tests/unit/async-schemas.test.mjs`
- Modify: `src/internal/symbols.ts`, `src/contract/{operation,traversal,types}.ts`, `src/client/{request-operation,response}.ts`, `src/server/execute-operation.ts`, `src/errors/defined-error.ts`, `tests/unit/contract.test.mjs`, `tests/types/public-api.ts`

**Interfaces:**
- Produces: `operation({ async?: boolean, errors?, input, output })`; `CMSOperation` gains `readonly async: boolean` (default `false`).
- Produces, in `codec.ts` (internal, each callable with `await`):

```ts
interface CodecContext { readonly async: boolean; readonly name: string } // name: "orders.create"
function parseValue(schema: z.ZodType, value: unknown, context: CodecContext): MaybePromise<z.ZodSafeParseResult<unknown>>
function encodeValue(schema: z.ZodType, value: unknown, context: CodecContext): MaybePromise<unknown>
function decodeValue(schema: z.ZodType, value: unknown, context: CodecContext): MaybePromise<unknown>
```

- `parseOperationResponse(response, operation, { name })` and `validateDefinedError(error, operation, name)` take the operation name for this context.

- [ ] **Step 1: Write the failing tests**

```js
test("a contract and an error of a second copy are recognised", …);
// load dist a second time from a copied folder (temp folder inside the package's node_modules/.cache, removed afterwards)
// createOperationsClient({ operations: contractOfCopyB }) does not throw
// isCMSOperationError(errorOfCopyB) and isDefinedError(errorOfCopyB, "E") are true
test("paths that differ only in letter case are refused", …);
// defineCMSOperations({ getUser, getuser }) -> TypeError "Duplicate operation path: /operations/getuser"
// also for namespaces: { Users: { get }, users: { get } }
test("base paths are normalized or refused", …);
// client URLs: "commerce", "/commerce/", "//commerce//" -> /commerce/…; "", "/", "/a//b", "/a?b", "/1a" throw TypeError
test("an async schema without async: true is refused with a clear message", …);
// input with .refine(async () => true): the client call rejects with TypeError
//   'Operation "users.check" has an asynchronous schema. Set async: true in operation().'; fetch is not called
// output and error data on the server: 500, and the logged err has that message
test("async: true runs asynchronous input, output and error-data schemas on both sides", …);
test("operation refuses an async option that is not a boolean", …); // TypeError "Operation async must be a boolean."
```

- [ ] **Step 2: Run the unit suite.** Expected: the new tests FAIL (invalid leaf for the second copy; duplicate accepted; async schema accepted).

- [ ] **Step 3: Implement.** Both runtime brands use `Symbol.for` with today's strings (`@nexload-sdk/payload-operations/operation`, `…/error`); the promise brand is a type only and may follow. `paths` in `visitTree` holds lower-cased paths; the message keeps the original spelling. `codec.ts` calls `schema.safeParse`, `z.encode`, `z.decode` for `async: false` and the `Async` forms otherwise, and turns `z.core.$ZodAsyncError` into the `TypeError` above with the Zod error as `cause`. Do not try the synchronous form first and fall back: that runs refinements twice and drops a promise. No other file calls Zod to parse, encode or decode. Replace `instanceof CMSOperationError` in `client/response.ts` with `isCMSOperationError`.

- [ ] **Step 4: Run** the unit suite, `test:types`, `lint` and `test:sqlite`. Expected: PASS. Then compare `z.encode` with `z.encodeAsync`, and `z.decode` with `z.decodeAsync`, in a scratch script (24 items of about 20 fields, 2,000 rounds, under a minute). Expected on Node 22: the synchronous form takes at most half the time. Put the numbers in the commit body.

- [ ] **Step 5: Check the other callers:** `$HEAVY pnpm exec turbo run test --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms --concurrency=2`. Expected: PASS; neither contract has an asynchronous schema.

- [ ] **Step 6: Commit** `feat(payload-operations)!: run schemas synchronously unless an operation asks for async` and `fix(payload-operations): share brands between copies and refuse paths that differ only in case`

---

### Task 3: One endpoint per set, limits per operation, own keys only

**Files:**
- Modify: `src/server/{create-payload-endpoints,tree,types,index,execute-operation}.ts`
- Create: `tests/unit/helpers.mjs`, `tests/unit/endpoints.test.mjs`
- Modify: every unit test that searches `endpoints` by path; `tests/types/public-api.ts`
- Modify outside the unit: `packages/sms/test/integration/fixture.mjs`, `packages/payment/test/integration/{fixture,collections.test}.mjs` (test lookup only)

**Interfaces:**
- Produces: `createPayloadEndpoints(options): Endpoint[]` returns exactly two entries, `options` and `post`, both with the path `` `${basePath}/:operation(${paths.join("|")})` ``, where `paths` are the operation paths without the base path, for example `/operations/:operation(greet|users/find)`. Metadata `path` stays the full path `/operations/users/find`.
- Produces: `maxBodyBytes?: number | CMSOperationBodyLimits<TOperations>`, both types exported from `./server`:

```ts
export interface CMSOperationBodyLimits<TOperations extends CMSOperationsTree> {
  default?: number
  overrides?: CMSOperationBodyLimitOverrides<TOperations> // partial tree of numbers, shaped like CMSOperationAccessOverrides
}
```

- Produces: `assertTreeLeaves(tree, expectedNames, { allowMissing: boolean, isLeaf: (value: unknown) => boolean, label: string })`.
- Produces: test helper `postEndpoint(endpoints, path): { handler(req) }`. It finds the entry as Payload does, with the `match` of the `path-to-regexp` that `payload` itself resolves (`createRequire(require.resolve("payload"))`), sets `req.routeParams` and calls the handler. `undefined` when nothing matches.

- [ ] **Step 1: Write the helper** and replace `endpoints.find((ep) => ep.method === "post" && ep.path === "/operations/x")` in the unit tests by `postEndpoint(endpoints, "/operations/x")`. Assertions stay as they are. Run the unit suite. Expected: PASS on the old code, too.

- [ ] **Step 2: Write the failing tests**

```js
test("a set of 50 operations returns one post and one options endpoint", …); // length 2
test("each operation reaches its own handler, access rule and metadata", …);
// nested names, names with "-" and "_", one name that is the start of another ("carts/get", "carts/getAll")
test("letter case and a trailing slash reach the same operation", …);
test("a handler called without a known route parameter answers 404", …); // framework envelope NOT_FOUND, defined false; no handler runs
test("an operation named like an Object.prototype member uses access.default", …);
// for valueOf, toString, toLocaleString: default () => false, overrides { other: () => false } -> 401, handler not called
test("unknown, missing and wrong leaves are refused", …);
// "Unknown handler leaf: x", "Missing handler leaf: y", "Invalid handler leaf: z", "Unknown access override leaf: x",
// "Invalid access override leaf: x", "Unknown maxBodyBytes override leaf: x", "Invalid maxBodyBytes override leaf: x" (a string)
test("maxBodyBytes takes a default and overrides", …);
// { default: 10, overrides: { upload: 100 } }: 50 bytes -> greet 413, upload 200; without default the limit is DEFAULT_MAX_BODY_BYTES
test("a body limit that is not a positive integer is refused", …);
// 0, -1, 1.5, NaN, as number, default and override -> TypeError; plain number and default: "maxBodyBytes must be a positive integer."
// override: "maxBodyBytes must be a positive integer: upload"
```

Type tests: an override for an unknown operation is a compile error; a number still compiles.

- [ ] **Step 3: Run the unit suite.** Expected: FAIL (length 100; `valueOf` answers 200; an object as limit throws).

- [ ] **Step 4: Implement.** `createPayloadEndpoints` builds one `Map<string, Entry>` keyed by the lower-cased operation path; an `Entry` holds access, definition, handler, limit, frozen metadata and the error factories, which are now created once and not per request. The POST handler lower-cases `req.routeParams.operation` for the lookup, because `path-to-regexp` ignores case and returns the raw text. Segments hold only letters, digits, `_` and `-`, so the pattern needs no escaping. Do not register a bare wildcard: a second set on the same base path would never be reached. `getTreeValue` uses `Object.hasOwn`.

- [ ] **Step 5: Follow in the two fixtures.** `callEndpoint` in both returns `handleEndpoints({ config: payload.config, request })`. In `collections.test.mjs`, "all contract operations are mounted" reads the names from the pattern: `/\((.*)\)$/.exec(path)[1].split("|")` must include `payment/<name>` for all eleven names. Nothing else changes in those packages.

- [ ] **Step 6: Run** the unit, type, lint, SQLite and Postgres suites of this package. Then `test` and `test:integration` of payment and sms, one package at a time. Expected: PASS.

- [ ] **Step 7: Commit** `perf(payload-operations)!: register one endpoint per operation set`, `feat(payload-operations): set the body limit per operation`, `fix(payload-operations): read only own keys of handler and access trees`

---

### Task 4: The server error boundary

**Files:**
- Create: `src/server/request-body.ts`, `src/server/report.ts`, `tests/unit/error-boundary.test.mjs`
- Modify: `src/server/execute-operation.ts`, `src/errors/defined-error.ts`, `tests/unit/{failure-logging,request-body}.test.mjs`

**Interfaces:**
- Produces: `readRequestInput(req: PayloadRequest, maxBodyBytes: number, name: string): Promise<unknown>`. It throws a `CMSOperationError` only for a fault of the request; any other error is a server failure.
- Produces: `reportFailure(req: PayloadRequest, name: string, error: unknown): void`, today's log call with the same event, fields and message.
- Produces: `validateDefinedError(...)` resolves to `{ error: CMSOperationError<string, unknown, true> } | { reason: string }`.

- [ ] **Step 1: Write the failing tests**

```js
test("a body stream that fails part-way answers 400 and logs nothing", …);
// 400 BAD_REQUEST "Request body could not be read."; handler not called; also when req.text() rejects
test("a multi-byte character split across chunks arrives whole", …);          // "سلام" split inside a letter
test("only application/json is accepted, with or without parameters", …);
// "application/json", "Application/JSON; charset=utf-8" -> 200; "application/jsonp", "application/json-seq", "text/json", none -> 415
test("an access function that reads the body gets a clear failure", …);
// 500; logged err.message: 'The request body was already read before operation "greet". An access function must not read req; use req.clone() or check the input in the handler.'
// reading req.clone() in access -> 200
test("an undeclared framework error of a handler becomes a logged 500", …);
// new CMSOperationError({ code, data: { secret: 1 }, defined: false, message: "upstream detail", status }) for BAD_REQUEST,
// PAYLOAD_TOO_LARGE, UNSUPPORTED_MEDIA_TYPE and NOT_FOUND: 500, body has neither message nor data, one log entry with the original error.
// The same when access throws it.
test("output or error data that JSON cannot hold answers 500 and is logged once", …);
// z.bigint() in the output, and in the data of a defined error: package envelope INTERNAL_SERVER_ERROR, one log entry, the call never rejects
test("the log says why a defined error was refused", …);
// data { available: "3" } for z.int(): err.message matches /^Defined error "OUT_OF_STOCK" was refused: data is invalid at "available": /
// err.cause is the thrown error. Data without a declared schema, another status, and an undeclared code each name their reason.
test("the wire format does not change", …);
// exact JSON text of a success, a defined error with and without data, a 401 and a 422, in today's key order
```

- [ ] **Step 2: Run the unit suite.** Expected: FAIL, except the split character and the wire format, which pin today's behaviour.

- [ ] **Step 3: Implement.** Move the body functions to `request-body.ts`. Catch only `reader.read()` and `req.text()` for the 400, with the original error as `cause`; the size and chunk-type errors pass unchanged. Before reading, throw a plain `Error` with the text above when `req.bodyUsed` is true or `req.body.locked` is true. Compare the media type before `;`, trimmed and lower-cased. In `executeOperation`, handle errors of `readRequestInput` at its call, and remove `safeCodes`: from access and handler only a valid defined error keeps its status. Build every error response through one function that, when `Response.json` throws, logs the cause and answers with `createInternalError`. The reason text uses the issue paths and messages of `sanitizeZodIssues`, never the value.

- [ ] **Step 4: Run** unit, type, lint and `test:sqlite`, then the unit suites of payment and sms. Expected: PASS.

- [ ] **Step 5: Commit** `fix(payload-operations)!: keep undeclared errors of a handler inside the server` and `fix(payload-operations): answer and log body, media type and serialization failures correctly`

---

### Task 5: A server observer

**Files:**
- Modify: `src/server/{types,index,create-payload-endpoints,execute-operation,report}.ts`, `tests/types/public-api.ts`
- Create: `tests/unit/observer.test.mjs`

**Interfaces:**
- Produces, exported from `./server`:

```ts
export interface CMSOperationSettledEvent {
  readonly code?: string          // the error code; absent on success
  readonly durationMs: number     // from the start of the access check to the finished response
  readonly error?: unknown        // for a 500 the original failure, as in the log; otherwise the CMSOperationError
  readonly operation: CMSOperationMetadata
  readonly req: PayloadRequest
  readonly status: number
}
// CreatePayloadEndpointsOptions
onSettled?: (event: CMSOperationSettledEvent) => void | Promise<void>
logFailures?: boolean             // default true
```

- [ ] **Step 1: Write the failing tests**

```js
test("the observer sees each outcome exactly once", …);
// 200, 204, 401, 403, 400, 413, 415, 422, defined 409, handler throw 500, output schema 500, output not serializable 500
// status and code match the response; durationMs is a finite number >= 0; error is undefined on success and the thrown Error on a handler throw
test("a preflight is not an operation", …);                       // OPTIONS: observer not called
test("an observer that throws or rejects changes nothing", …);
// response unchanged, no unhandledRejection, one log entry with event "payload_operations.observer.failed"
test("a slow observer does not delay the response", …);           // a promise that never settles
test("logFailures: false leaves the failure to the observer", …); // no "payload_operations.operation.failed" entry, observer called
test("logFailures: false without onSettled is refused", …);       // TypeError "logFailures: false requires onSettled."
test("an observer alone keeps the failure log", …);
```

- [ ] **Step 2: Run the unit suite.** Expected: FAIL, the observer is never called.

- [ ] **Step 3: Implement.** The body of `executeOperation` returns `{ response, code?, error? }`; a thin outer function measures with `performance.now()`, notifies and returns the response. The observer is not awaited; its rejection is caught. Its failure is logged through `req.payload.logger.error` with `{ err, event: "payload_operations.observer.failed", operation, outcome: "failure" }` and the message `Operation observer failed`, also with `logFailures: false`. The failure log stays on by default even with an observer: a host that only wants a metric must not lose its error log unseen.

- [ ] **Step 4: Run** unit, type and lint. Expected: PASS. **Step 5: Commit** `feat(payload-operations): observe every operation once`

---

### Task 6: The client reports what happened

**Files:**
- Create: `src/errors/http-status-error.ts`, `tests/unit/client-failures.test.mjs`
- Modify: `src/client/{response,request-operation}.ts`, `tests/unit/client-codec.test.mjs`

**Interfaces:**
- Produces: `createHTTPStatusError(status: number, cause?: unknown): CMSOperationError<string, undefined, false>`, message `` `The server answered with HTTP status ${status}.` ``
- Changes: `parseOperationResponse(response, operation, { name, signal }: { name: string, signal?: AbortSignal | null })`.

Mapping: 400 `BAD_REQUEST`, 401 `UNAUTHORIZED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 405 `METHOD_NOT_SUPPORTED`, 408 `TIMEOUT`, 409 `CONFLICT`, 413 `PAYLOAD_TOO_LARGE`, 415 `UNSUPPORTED_MEDIA_TYPE`, 429 `TOO_MANY_REQUESTS`, 500 `INTERNAL_SERVER_ERROR`, 501 `NOT_IMPLEMENTED`, 502 `BAD_GATEWAY`, 503 `SERVICE_UNAVAILABLE`, 504 `GATEWAY_TIMEOUT`. Any other 4xx, 422 included, is `BAD_REQUEST` and any other 5xx is `INTERNAL_SERVER_ERROR`, both with the real number as `status`. A status outside 400 to 599 is `createInternalError(cause)` with 500.

- [ ] **Step 1: Write the failing tests**

```js
test("a failure without an envelope keeps the HTTP status", …);
// HTML bodies with each status of the table, 418, 422 and 599: code and status as above, defined false, data undefined, cause set, body text not in message
// Payload's { message: 'Route not found "/x"' } with 404 -> NOT_FOUND 404; status 304 -> INTERNAL_SERVER_ERROR 500
test("a proxy's 422 is not an input validation failure", …);     // code "BAD_REQUEST", status 422
test("an envelope is trusted only as far as it fits", …);
// envelope status differs from the HTTP status -> HTTP status, defined false
// defined true with an undeclared code, or a status that differs from the contract -> HTTP status, defined false
// defined false (UNAUTHORIZED 401, INPUT_VALIDATION_FAILED 422 with issues) -> passed through with message and data
test("a declared error with another message is still that error", …);
// envelope message "Not found.", contract "Not found" -> defined true, message "Not found"
test("an abort while the body loads rejects with the caller's reason", …);
// for a 200 and a 404 response whose body stream errors with signal.reason: rejects with the same reason object, default AbortError and custom reason;
// the signal from call options and from baseInit
test("a broken body without an abort is a server error", …);     // 200: INTERNAL_SERVER_ERROR 500 with cause
test("an invalid output stays INTERNAL_SERVER_ERROR even when the signal is aborted later", …);
```

- [ ] **Step 2: Run the unit suite.** Expected: FAIL with `INTERNAL_SERVER_ERROR` 500 and for the abort cases.

- [ ] **Step 3: Implement.** Separate the two steps on the success path: reading the body (a timeout becomes `CMSClientTimeoutError`; else the original error when `signal.aborted`; else a `CMSOperationError` unchanged; else internal) and decoding (any failure is internal). The signal is `init.signal` of the request that `createOperationInit` built. The message comparison goes away in the client only; `validateDefinedError` on the server keeps it. All rejected envelopes on the failure path use `createHTTPStatusError(response.status, value)`.

The test "defined-error response: data decode mismatch" in `client-codec.test.mjs` now expects `UNAUTHORIZED` 401 with `defined: false` in place of 500: the design says the client keeps the real HTTP status. Rename it to say so and keep its other assertions.

- [ ] **Step 4: Run** unit, type, lint and `test:sqlite`; then the unit and integration suites of payment and sms, whose clients read these answers. Expected: PASS.

- [ ] **Step 5: Commit** `fix(payload-operations)!: keep the HTTP status of a failed call` and `fix(payload-operations): pass a caller's abort through while the body loads`

---

### Task 7: Deadline, plugins and transport

**Files:**
- Create: `src/plugins/timeout/deadline.ts`, `tests/unit/transport.test.mjs`
- Modify: `src/plugins/timeout/timeout-plugin.ts`, `src/plugins/define-client-plugin.ts`, `src/transport/types.ts`, `src/client/request-operation.ts`, `src/cms/create-cms-client.ts`, `tests/unit/{timeout-plugin,entry-points}.test.mjs`, `tests/types/public-api.ts`

**Interfaces:**
- Produces: `TimeoutPluginOptions { timeout: number | ((request: CMSClientTransportRequest) => number) }`.
- Produces: `CMSClientTransportRequest` gains `readonly onSettled?: (callback: () => void) => void`. It is set for `source: "operation"`: the callback runs once when the call has ended, its body included. A plugin that passes `{ ...request }` on keeps it.
- Produces, internal: `startDeadline(timeout: number, parent?: AbortSignal | null): { signal: AbortSignal, timedOut(): boolean, unref(): void, dispose(): void }`.

- [ ] **Step 1: Write the failing tests** (count timers with wrapped `setTimeout`/`clearTimeout`, listeners with `getEventListeners(signal, "abort")` from `node:events`)

```js
test("a finished call leaves no timer and no listener", …);
// 100 calls with one shared caller signal and timeout 60_000: 0 open timers, 0 abort listeners;
// for success, 204, failure response, transport rejection, invalid output, caller abort and expiry
test("a long-lived signal does not grow the heap", …);
// child process with --expose-gc on the running Node: 5,000 calls warm-up, then 20,000 calls; growth after gc below 1 MB
test("a caller abort passes through unchanged", …);         // same reason object, isTimeoutError false; before the headers and while the body loads
test("a signal that is already aborted ends the call at once", …); // caller's reason, no open timer
test("a deadline during the body is a timeout", …);          // headers at once, body never ends: TIMEOUT 408, isTimeoutError true, for 200 and 500
test("a native SDK call keeps the native TimeoutError", …);  // source "payload": name "TimeoutError", not a CMSOperationError
test("a finished native SDK call does not keep the process alive", …); // child process, timeout 30_000, exits within 5 s
test("the timeout can depend on the operation", …);
// (request) => request.operation?.name === "files.upload" ? 200 : 20 with a 80 ms transport: upload resolves, the other rejects with "after 20ms"
test("a timeout that a timer cannot hold is refused", …);
// 2 ** 31 -> TypeError "Timeout must not exceed 2147483647ms."; 2 ** 31 - 1 is accepted; old messages stay
// a function that returns 0, NaN or 2 ** 31: the call rejects with the same TypeError and nothing is sent
test("a plugin may keep state on itself", …);                // class plugin with this.count++ works through defineClientPlugin; the same object comes back
test("duplicate and malformed plugins are refused", …);      // "Duplicate CMS client plugin: a", "Invalid CMS client plugin."
test("headers and fetch options reach the transport", …);
// call header wins over base header, Content-Length removed, JSON content type; cache and next pass through
test("native SDK calls send baseInit.headers in every form", …); // Headers, entry list, plain object: cms.payload.find sends authorization
test("the fetch adapter sends a Request with a body through real fetch", …);
// http server on port 0 receives method, headers and the whole body; cache, redirect, keepalive, integrity, referrerPolicy reach the transport init
```

- [ ] **Step 2: Run the unit suite.** Expected: FAIL for listeners, heap on Node 22, function timeouts, 2 ** 31, stateful plugin, header forms and the real `Request`.

- [ ] **Step 3: Implement.** `startDeadline` owns one `AbortController`, one `setTimeout` and one parent listener. Expiry removes the listener and aborts with `new DOMException("The operation timed out.", "TimeoutError")`. A parent abort clears the timer and forwards `parent.reason`; an aborted parent does so at once. `dispose` ends both. The plugin disposes when the transport rejects; otherwise through `request.onSettled`, and without it (native SDK) it calls `unref()` once the headers are there, and expiry ends it. No `AbortSignal.timeout` and no `AbortSignal.any`. `requestOperation` runs the callbacks in `finally` after `parseOperationResponse`.
`defineClientPlugin` returns the object without freezing it. `createCMSClient` hands the SDK `{ ...baseInit, headers: Object.fromEntries(new Headers(baseInit.headers)) }`. The adapter copies `body`, `cache`, `credentials`, `headers`, `integrity`, `keepalive`, `method`, `mode` (not `"navigate"`, which `fetch` refuses), `redirect`, `referrer`, `referrerPolicy`, `signal`, and sets `duplex: "half"` when `input.body` is not null.

- [ ] **Step 4: Run** unit on Node 22, and on Node 24 if it is installed; type, lint, `test:sqlite`. `grep -rn "AbortSignal\.\(any\|timeout\)" packages/payload-operations/src` prints nothing. Expected: PASS. Run a failed timing test alone before you judge it.

- [ ] **Step 5: Commit** `fix(payload-operations): end the timer and the listener of a call with the call`, `feat(payload-operations): choose the timeout per operation`, `fix(payload-operations): keep plugin objects, headers and request bodies intact`

---

### Task 8: Defined errors cross a cache boundary

**Files:**
- Create: `src/errors/{to-result,control-flow}.ts`, `tests/unit/results.test.mjs`
- Modify: `src/errors/{index,safe,types}.ts`, `src/index.ts`, `src/client/response.ts`, `tests/types/public-api.ts`

**Interfaces:**
- Produces, exported from the root and `./errors`:

```ts
export type CMSOperationResult<TData, TDefinedError>
  = | { readonly data: TData, readonly ok: true }
    | { readonly error: CMSSerializedError<TDefinedError>, readonly ok: false }
// CMSSerializedError distributes over the union: { code, data, message, status }, narrowed by `code`
export function toResult<const TPromise extends PromiseLike<unknown>>(promise: TPromise): Promise<CMSOperationResult<…>>
```

- Produces, internal: `isControlFlowError(error: unknown): boolean`: an object whose string `digest` starts with `NEXT_`, or equals `DYNAMIC_SERVER_USAGE`, `BAILOUT_TO_CLIENT_SIDE_RENDERING` or `HANGING_PROMISE_REJECTION`.

- [ ] **Step 1: Write the failing tests**

```js
test("toResult turns a defined error into plain data", …);
// { ok: false, error: { code: "OUT_OF_STOCK", data: { available: 3 }, message, status: 409 } }
// structuredClone gives an equal value; prototype of result and error is Object.prototype; no cause, no stack
test("toResult returns data unchanged", …);                      // { ok: true, data }
test("toResult rejects with every other error", …);
// timeout, 503, undeclared NOT_FOUND, TypeError: rejects with the same object, so that a cache never stores an outage
test("safe returns its three tuples", …);                        // [null, data, false], [definedError, undefined, true], [error, undefined, false]
test("safe and the client let control-flow errors of Next.js pass", …);
// for NEXT_REDIRECT;…, NEXT_HTTP_ERROR_FALLBACK;404, NEXT_PRERENDER_INTERRUPTED and the three names above: safe rejects with the same object;
// a response body that rejects with one: the call rejects with it, unwrapped
// a numeric digest is an ordinary error
```

Type tests: `result.error.code === "NOT_FOUND"` narrows `result.error.data` to `{ id: string }`; an operation without errors gives `error: never`.

- [ ] **Step 2: Run the unit suite.** Expected: FAIL, `toResult` is not exported and `safe` returns a tuple for a redirect.

- [ ] **Step 3: Implement** the three functions. No import of `next`: the package has no such peer. In `response.ts` the check stands before the timeout check in both body-read catches.

- [ ] **Step 4: Run** unit, type, lint. The browser bundle tests in `entry-points.test.mjs` cover the root and `./errors`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(payload-operations): add toResult for cached functions` and `fix(payload-operations)!: do not swallow control-flow errors of Next.js`

---

### Task 9: Docs, skills and changesets

**Files:**
- Modify: `packages/payload-operations/README.md`, `docs/packages/PAYLOAD-SUITE.md` (section B), `apps/docs/src/content/docs/packages/payload-operations/{index,guides,api,optimization,agents}.mdx`, `skills/payload-operations/{core,client,server}/SKILL.md`, their `references/*.md` and `evals/evals.json`
- Create: `.changeset/operations-{contract,server,errors,client}.md`, each only `"@nexload-sdk/payload-operations": major`

- [ ] **Step 1: Correct the base path everywhere** (finding 08). Payload removes `routes.api` before it matches, so the pair is `basePath: "/operations"` (or none) on both sides and `baseURL: "https://cms.example.com/api"`. Places: README, `index.mdx`, `guides.mdx` (client examples, 404 entry, migration examples), `client/SKILL.md`, `client-construction.md`. The 404 entry says that the `basePath` of `createPayloadEndpoints` must not contain the API route, and must not start with a collection slug, because Payload then looks only at the endpoints of that collection.
Check: `git grep -nE 'basePath: "/api|baseURL: "https://cms.example.com"' -- packages/payload-operations skills/payload-operations docs/packages apps/docs/src/content` prints nothing.

- [ ] **Step 2: Describe what changed**, one place in each text: `async: true`; the endpoint pattern, `req.routeParams.operation` and `handleEndpoints` for tests; `maxBodyBytes` with `default` and `overrides`; `onSettled` and `logFailures`; the status table of Task 6; `toResult` with a `"use cache"` example that rethrows outages; `safe` and control flow; the function form of `timeout`; `onSettled` of a transport request for plugin authors; access must not read `req`, `req.clone()` buffers without `maxBodyBytes`, and checks of the input belong in the handler; headers per native SDK call must be a plain object, because the SDK spreads them. Replace `console.*` in the examples of `guides.mdx` by `@nexload-sdk/logger`. `response-handling.md` and the client evals no longer ask for an equal message. Replace "`z.encodeAsync`/`z.decodeAsync`" where the text describes what the package calls.

- [ ] **Step 3: Write the changesets**, each break as before/after:

| Changeset | Before | After |
| --- | --- | --- |
| contract | async refinements and transforms just work | `operation({ async: true, … })`; otherwise the call fails with a `TypeError` |
| contract | `{ getUser, getuser }` accepted, the second unreachable | refused by `defineCMSOperations` |
| contract | a contract built with 2.x | upgrade this package, `payment` and `sms` together: brands are shared from 3.0 on |
| server | `endpoints.find((e) => e.path === "/operations/orders/create")` | two endpoints with a pattern; in tests call `handleEndpoints` from `payload` |
| server | two endpoint sets for one large body | `maxBodyBytes: { overrides: { returns: { create: 21_000_000 } } }`; two sets still work |
| server | `application/jsonp` accepted | only `application/json`, parameters allowed |
| server | hand-written wrapper around the handler tree for logs | `onSettled`, with `logFailures: false` when it logs failures itself |
| errors | undeclared `BAD_REQUEST`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE` of a handler reached the caller | logged 500; declare the error in the contract and throw `errors.X()` |
| errors | every answer without an envelope was `INTERNAL_SERVER_ERROR` 500 | real status and its code with `defined: false`; check `defined`, or use `isDefinedError`, before you read a code as a business answer |
| errors | `safe()` returned a tuple for a redirect or `notFound()` | it rejects with it |
| client | a plugin that wraps two `timeoutPlugin`s | `timeoutPlugin({ timeout: (request) => … })` |
| client | `timeout: 2 ** 31` accepted, fired after 1 ms on Node | refused |

The errors changeset also states: the JSON on the wire is unchanged, so API and CMS can be deployed in any order.

- [ ] **Step 4: Verify the unit**

Run: `pnpm skills:check`, `node scripts/audit-reasoning-skills.mjs`, `pnpm exec changeset status`, `$HEAVY pnpm --filter docs build`, then restore generated files with `git checkout -- apps/docs/src/generated apps/docs/public`. Run `build`, `lint`, `test`, `test:types`, `test:sqlite`, `test:postgres` of this package, `$HEAVY pnpm test:repo`, and `test`, `test:integration` of payment and sms.
Measure coverage with `node --test --experimental-test-coverage --test-coverage-include='dist/**' tests/unit/*.test.mjs`: at least 90 % of lines, or name the lines that a unit test cannot reach.
Expected: all green, `git status` clean after the commits. Report counts and what was not run.

- [ ] **Step 5: Commit** `docs(payload-operations): describe the next major` and `chore(changeset): describe the breaks of payload-operations`
