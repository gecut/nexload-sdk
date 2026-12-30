# SMS Unit (sms, seal) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An SMS queue that keeps its working provider, never sends a message again when it already knows the result, never waits without a limit, and does not grow for ever.

**Architecture:** CMS decides what may be sent: it ends expired and lost messages first, then claims a batch in one statement. The worker keeps every result that CMS did not store and reports it before it claims new work. Each contract change is additive. `seal` gets the rule "will this document have credentials after the write", and `sms` uses it to guard activation.

**Tech Stack:** TypeScript 6.0.3, Payload 3.97.0 (floor 3.95.0), Zod 4.6.7, `node:test`, SQLite and Postgres adapters, the private `plugin-kit` and `payload-db`.

**Spec:** `docs/superpowers/specs/2026-12-30-next-major-design.md` (sections 4, 5 "seal and sms", 6, 7, 8). Hand-over: "Handed to other units" in `kit.md`, in this folder.

## Global Constraints

- Work only in `/home/user/wt/sms` on `unit/sms`. Change only `packages/sms`, `packages/seal`, their guides, `apps/docs` pages and example files, their skills, and `.changeset`. Not `payload-db`, `plugin-kit`, the lockfile, the catalog, `turbo.json` or the workflows.
- Peers: `payload`, `@payloadcms/*` `>=3.95.0 <4.0.0`; `zod` `>=4.6.0 <5.0.0`. ESM only. Relative imports in `src` carry `.js`. No built file or `.d.ts` names `payload-db` or `plugin-kit` (`internal-deps.test.mjs`), so public types that mirror theirs are written out in `sms`.
- R1: a timer or listener ends with its work. R2: every in-memory list has a bound. R5: a failure is never reported as success. R6: no log holds a token, a credential, a full phone number or an idempotency key.
- R7: CMS and API deploy separately. A new API with an old CMS, and the reverse, must keep sending.
- Every fix has a test that failed first. Never skip, weaken or delete a test. Three tests pin behaviour that this plan changes on purpose; the tasks name them and what they pin instead.
- Before a log call or catch block, load `skills/logger/SKILL.md`.
- `H=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy` goes before each turbo, tsc, eslint, suite or docs command, never nested, with a long timeout. `T="$H pnpm exec turbo run"`, `S="--filter=@nexload-sdk/sms --concurrency=2"`, `L="--filter=@nexload-sdk/seal --concurrency=2"`.
- One integration file: `$T build $S`, then in `packages/sms`: `$H node --test --test-force-exit test/integration/<file>`. "On Postgres" is the same command with `NEXLOAD_TEST_DB=postgres SMS_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_sms`. "On both" means both runs.
- A fixture boot sets `typescript: { autoGenerate: false }`. Rerun a failed timing test alone before you judge it. Stop only processes you started.
- Do not commit `apps/docs/src/generated` or `apps/docs/public`. No push, no publish, no version or CHANGELOG edit.
- Public repository: state behaviour, no names of real shops, people or hosts. Plain, short English.
- Conventional Commits with only the paths of the task. Each message ends with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. One message whose report CMS refuses every time: the other messages still go out, and this one is not sent again (Task 5).
2. `stop({ timeoutMs })` with kept results and a CMS that never answers: it resolves in time (Task 5).
3. An admin edits the title or sender of the active provider without typing credentials: the save works (Task 2).
4. Two transactions queue the same idempotency key and the first one rolls back: the second one queues the message (Task 6).
5. The clocks of CMS and API differ by minutes: a message is neither sent late nor failed early (Tasks 3 and 5).

## Findings and tasks

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| sms-seal-1 activation without credentials | 2 | sms-seal-10 `sendNow` waits for the log | 4 |
| sms-seal-2 full batch waits (kit core-07) | 5 | sms-seal-11 statements per message (kit core-11) | 3 |
| sms-seal-3 lost report | 3, 5 | sms-seal-12 unreadable refusal | 2 |
| sms-seal-4 Kavenegar `entries` | 4 | sms-seal-13 plaintext without a provider | 3 |
| sms-seal-5 claim scan | 3 | sms-seal-14 sent after `expiresAt` | 3, 5 |
| sms-seal-6 starved messages | 3 | sms-seal-15 stampede on the provider cache | 4 |
| sms-seal-7 no retention | 7 | sms-seal-17 idempotency key | 6 |
| sms-seal-8 send without a lease | 5 | sms-seal-9 CMS deadlines (kit core-06) | 4 |

Also here: `instanceof` of error subclasses, seal's cache after idle time, seal's browser bundle (1); `onSettled` and `logFailures` (7); a check of `adapterTimeoutMs` at creation (4); one Payload instance in the test fixture (2); worker `status()`, `stop(options)`, `runPass` (5).

Test gaps: activation, REST refusals, `MessageRetryAction` (2); concurrent opens, idle plaintext, `SealedCredentialsField` races (1); claim order, limit, expiry without a provider (3); object entries, `sendNow` record failures, `providerCacheMs`, provider's own code (4); worker schedule, failed then stored report, lease overrun, CMS that hangs, expiry between claim and send (4, 5). The suites already run on Postgres since the foundation unit.

**Deferred** (section 6: additive API that the consumer does not need and no defect requires):

- sms-seal-18, an account or credit call on adapters. Kind `next-feature`. The consumer has a job that works; the verifier calls it a missing feature, not a defect.
- sms-seal-19, `retry.onTimeout`. Kind `api-gap`. The consumer weighed it and chose at-least-once; the verifier says to defer. The docs keep the caveat.

Open: two separate requests that activate two providers at the same moment, on SQLite without transactions, can switch each other off and leave no provider active. Postgres always keeps at least one. It was so before this unit.

Open, small: `sendNow` loses its log row, with one error line, when the `redact` of a custom adapter returns data that JSON cannot hold. The worker reports such a result again without the data; `sendNow` does not.

Not taken, as the verifier corrected: shared decryption in `createOpener` (under 2 ms), a background log write as the default (loses rows at shutdown), a contract operation for retention.

## Decisions

- **Sensitive messages are sent at most once per claim.** Memory in the API cannot survive a restart of the API. So CMS hands a sensitive message out again only after a report: when its lease runs out without one, it ends as `failed` with `CLAIM_LIMIT` and its tokens are cleared, sent or not. A graceful stop gives unsent messages back, so only a crash or a lost claim answer costs a message. A provider timeout is still retried, as documented.
- **No new error code and no new status.** `CLAIM_LIMIT` already means "claimed too often without a report"; for a sensitive message the limit is one.
- **Relative expiry on the wire.** `expiresInMs` is measured from the moment before the claim call, so clock differences do not matter and an error makes the message end early, never late.

## Facts checked during planning

- A REST duplicate calls the collection's `beforeChange` with `operation: "create"` and the source document as `originalDoc`. A `beforeDuplicate` hook that returns `false` makes the copy inactive, but `isActive: true` in the request body wins over it. The panel sends `{}`. `disableDuplicate` works for the button, the Local API and REST in 3.97.0; the review saw the REST route pass, so the guard must hold alone.
- Payload answers 500 "Something went wrong." unless the error has `isPublic: true` or another status. `APIError` puts its data into `cause`; set `cause` after construction.
- `lockDocuments: false` removes `payload_locked_documents_rels.sms_messages_id`, a column that exists today. That is a migration.
- `insert(table).values(row).onConflictDoNothing({ target }).returning({ id })` works on both databases on the handle of the request's transaction, leaves the transaction usable, and lets one of three racing calls win. Payload fills no defaults there; the table does.
- `sensitive: { not_equals: true }` also matches null.
- Postgres 16, 300,000 finished rows with `next_attempt_at` null and 20,000 queued rows: the claim query of Task 3 takes 0.02 to 0.7 ms, the query for ended messages 2 to 4 ms with `next_attempt_at is not null` in it, and 46 ms when it is sorted by `expires_at`.
- Admin entry of `seal`, minified: 104,123 bytes gzip with `import { z }`, 52,045 with `import * as z`.
- `packages/payload-fields/test/admin-harness.mjs` renders admin components without a DOM. Copy the idea, not the file.

## File structure

- `packages/seal/src/core/errors.ts`, `open/cache.ts`, `payload/sealed-credentials-field.ts`, `payload/client/*`: changed.
- `packages/sms/src/payload/collections/refusal.ts` (new): `SmsError` to a public `APIError`.
- `packages/sms/src/payload/operations/end-messages.ts` (new): ends expired and lost messages. `claim-messages.ts`: only claims.
- `packages/sms/src/payload/messages/insert-once.ts` (new): the insert with a unique key. `purge.ts` (new): retention.
- `packages/sms/src/server/active-provider.ts`, `record-immediate.ts`, `pending-reports.ts` (new): cache, log writes, kept results. `create-server.ts` and `worker.ts` compose them.
- `packages/sms/test/unit/fake-cms.mjs` (new): a queue in memory with leases, for worker tests without Payload.

---

### Task 1: Seal and error classes

**Files:**
- Modify: `packages/seal/src/core/errors.ts`, `src/open/cache.ts`, `src/payload/client/sealed-credentials-field.tsx`, `src/payload/sealed-credentials-field.ts`, `src/payload/index.ts`; `packages/sms/src/core/errors.ts`; every `import { z } from "zod"` in both `src` folders
- Test: `packages/seal/test/unit/{errors,cache,open,payload-field,entry-isolation}.test.mjs`, new `admin-harness.mjs`, `credentials-field.test.mjs`; `packages/sms/test/unit/errors.test.mjs`

**Interfaces:**
- Produces: `SealedCredentialsField.willHoldCredentials(change: CredentialsChange): boolean`, with the exported type `CredentialsChange = { data: Record<string, unknown> | undefined; operation: string; originalDoc?: Record<string, unknown> | undefined }`. It says whether the document has credentials once this write is stored, by the same rules as the field hook.
- Produces: brand `Symbol.for("@nexload-sdk/sms/SmsError")` on `SmsError`; `isSmsError` checks brand and known code, not the name.

- [ ] **Step 1: Write the failing tests**

```js
// errors.test.mjs of both packages (E is SealError or SmsError, code a valid one)
class OwnError extends E { name = "OwnError"; }
test("a subclass accepts only its own errors", …); // new E(code) instanceof OwnError === false; new OwnError(code) instanceof OwnError and instanceof E; isSealError / isSmsError(new OwnError(code)) === true
// sms: an Error with name "SmsError" and a known code, but no brand, is not an SmsError; one with the brand from another copy is
// cache.test.mjs
test("a value leaves memory at its end of life without another call", …); // createTtlCache(20): set; after 80 ms size === 0
test("the cache does not keep the process alive", …); // child process: createOpener with cacheTtlMs 60_000, one open, exits by itself within 5 s
// open.test.mjs
test("concurrent opens of one token", …); // 20 at once: equal values, no two the same object
// payload-field.test.mjs, willHoldCredentials with discriminatorField "provider"
// create, no input -> false, also with originalDoc { provider: "mock", hasCredentials: true } (a copy); create with input -> true; "" and null count as no input
// update { title: "x" } on hasCredentials true -> true; on false -> false; update { provider: "other" } on true -> false; the same with input -> true
// custom inputField and flagField are used
// entry-isolation.test.mjs
test("the admin entry leaves out the parts of Zod that nobody uses", …); // esbuild, browser, minify, react and @payloadcms/ui external: gzip <= 60_000
// credentials-field.test.mjs, component rendered through the harness
test("the token of an older edit is dropped", …);      // two valid edits in one tick: one token reaches setValue, and it opens to the second value
test("a change of type during a seal drops the token", …); // the value ends as null
test("until the token is ready the form holds the refused value", …); // "invalid" right after the edit
test("a key that does not import shows its message", …);
test("a hidden form forgets the typed values", …);     // after unmount() of the harness the state holds {}
```

Take `esbuild` in the test through `createRequire` from `tools/bundler`, so no dependency is added.

- [ ] **Step 2: Run** `$T test $L` and `$T test $S`. Expected: FAIL in the new tests, except concurrent opens and the seal races, which pin today's behaviour.
- [ ] **Step 3: Implement.** `static [Symbol.hasInstance]` returns the brand check when `this` is the base class, else `super[Symbol.hasInstance](value)`, as `PayloadSchemaError` does. The cache keeps one timer for its first entry (entries stand in order of their end), `unref`ed where that exists, cleared when the cache is empty, and capped at 2147483647 ms. The component clears `values` in a `useLayoutEffect` cleanup. The field hook and `willHoldCredentials` share the rule, they do not repeat it. `import * as z from "zod"` everywhere.
- [ ] **Step 4: Run** `$T test lint $L`, `$T test lint $S`, `$T test --filter=@nexload-sdk/payment --concurrency=2`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(seal): end cached plaintext on time and tell error subclasses apart`, `perf(seal): import Zod as a namespace`, `fix(sms): brand SmsError`

---

### Task 2: A provider without credentials cannot become active

Findings sms-seal-1 and sms-seal-12.

**Files:**
- Create: `packages/sms/src/payload/collections/refusal.ts`, `packages/sms/test/unit/admin-harness.mjs`, `packages/sms/test/unit/retry-action.test.mjs`, `packages/sms/test/integration/provider-activation.test.mjs`
- Modify: `packages/sms/src/payload/collections/providers.ts`, `packages/sms/test/integration/{fixture,providers.test}.mjs`

**Interfaces:**
- Consumes: `willHoldCredentials` (Task 1).
- Produces: `refusal(error: SmsError, status: number, message: string): APIError` with `isPublic: true`, `data: { code, ...details }` and the `SmsError` as `cause`.
- Produces for tests: `setup({ configure })`, a plugin `(config) => config` that runs after `smsPlugin`; `h.rest(method, path, { user, body })` returns `{ status, body }` through `handleEndpoints`; the fixture passes its `payloadInstanceCacheKey` there and in `callEndpoint`.

- [ ] **Step 1: Write the failing tests** (`provider-activation.test.mjs`; `A` is the working active provider)

```js
const active = async () => (await h.find("sms-providers", { isActive: { equals: true } })).map((doc) => doc.id);
test("a copy of the active provider is inactive", …);
// booted with configure that sets disableDuplicate false, so the guard and the field hook stand alone: h.rest("POST", `/sms-providers/${A.id}/duplicate`, { user: h.admin, body: {} }) -> 200, isActive false, hasCredentials false; active() is [A.id]
test("a copy that asks to be active is refused", …);     // the same with body { isActive: true } -> 422, active() is [A.id]
test("the panel offers no copy", …);                     // config.disableDuplicate === true; payload.duplicate rejects
test("a new active provider needs credentials", …);      // create without credentialsInput, with null and with "" -> INVALID_CREDENTIALS { reason: "missing" }; active() is [A.id]
test("activating a provider without credentials is refused", …); // update isActive true -> refused; the same update with credentialsInput -> active() is [B.id]
test("a new type for the active provider needs new credentials", …); // two mapped types; active() still [A.id] and getActiveProvider returns its sealed token
test("the active provider can be edited without credentials", …); // title and sender: 200, still active, token unchanged
test("a bulk activation leaves a provider with credentials active", …); // payload.update with a where that matches A and one without credentials: the result lists an error for the second, active() is [A.id]
test("one call activates at most one provider", …);      // added in review: a bulk update that reaches several providers and would activate one is refused whole, 409 INVALID_TRANSITION { reason: "one-active-provider" }; the panel's bulk edit does not offer isActive
test("an admin sees why", …);
// REST create without credentials: 422, errors[0].message "برای فعال‌کردن این سرویس پیامک، اطلاعات اتصال آن را وارد کنید."
// REST activate an unmapped type: 409, message holds "otp", "timed" and "notice", data.code "PROVIDER_UNMAPPED"
// REST with a wrong credentials object: 422, message holds "apiKey", the body does not hold the typed value, no error entry in h.logs
```

`providers.test.mjs`: "activating a type some template does not map" reads `error.data` (`{ code, type, templates }`) and `error.cause.details`; a Local API caller finds the `SmsError` in `cause`. `retry-action.test.mjs`: the button posts to `/api/sms-messages/7/retry` with `credentials: "include"`; 200 shows success and reloads; 409 with `INVALID_TRANSITION` and a rejected `fetch` show their messages; without the confirmation no call is made.

- [ ] **Step 2: Run** the two provider files. Expected: FAIL, the copy is active and the answers are 500.
- [ ] **Step 3: Implement.** The guard checks the mapping first (409), then `willHoldCredentials` (422), only when the write activates a provider or changes the type of an active one. `isActive` gets `hooks: { beforeDuplicate: [() => false] }`, the collection `disableDuplicate: true`. Messages: `messageFa`, then the template names or the issue paths in brackets; only the missing credentials have the text of the test. `rejectInput` returns a refusal too. Statuses come from the contract's error definitions. `SmsError` itself gets no `status`.
- [ ] **Step 4: Run** both files on both databases, then `$T test lint $S`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(sms)!: refuse to activate a provider without credentials`

---

### Task 3: A queue that ends, orders and claims its messages well

Findings sms-seal-5, 6, 11, 13, and the CMS half of 3 and 14.

**Files:**
- Create: `packages/sms/src/payload/operations/end-messages.ts`, `packages/sms/test/integration/claim-order.test.mjs`
- Modify: `src/payload/operations/{claim-messages,report-message}.ts`, `src/payload/collections/messages.ts`, `src/contract/schemas.ts`
- Test: `test/integration/{limits,expiry,messages,claim-race}.test.mjs`, `test/unit/{contract,admin-config}.test.mjs`

**Interfaces:**
- Consumes: `claimLeases(req, collection, rows, now, leaseCutoff, { counter })` and `endLease` of `payload-db`.
- Produces: `endMessages(req: PayloadRequest, options: { now: Date; leaseCutoff: Date; claimLimit: number; logger: Logger }): Promise<void>`, at most `END_BATCH = 100` rows for each call.
- Produces on the wire, both additive: `ClaimedMessageSchema.expiresInMs: z.number().int().positive().optional()`; a new member `z.object({ outcome: z.literal("released") })` of `ReportResultSchema`: queued again at once, no try spent.

- [ ] **Step 1: Write the failing tests**

```js
// expiry.test.mjs
test("an expired message ends without an active provider", …); // otp, expiresAt in the past, no provider: claim -> { provider: null, messages: [] }; row failed, EXPIRED, tokens null
test("a claimed message tells how long it is worth sending", …); // timed: 0 < expiresInMs <= 120_000; notice: no key
// claim-order.test.mjs, limit 9 as the worker uses
test("expired messages take no place in the batch", …);  // 150 expired + 1 fresh: the first claim returns the fresh one; 100 rows are failed, after a second claim 150
test("held messages go behind newer ones", …);           // 30 held through reports and due again later than a fresh one: the fresh one is in the first batch
test("a batch never exceeds its limit and follows nextAttemptAt", …); // 20 due rows: 9, 9, 2, in the order of nextAttemptAt
test("a finished message has no next attempt", …);       // nextAttemptAt null after sent, failed, EXPIRED and CLAIM_LIMIT; set again after an admin retry
// limits.test.mjs
test("a sensitive message whose report is lost is not handed out again", …); // otp, claim(1) twice: seen 1; failed, CLAIM_LIMIT, claims 1, tokens null; the same without an active provider
test("a sensitive message with a reported retry is handed out again", …);    // retry PROVIDER_ERROR, due: claimed again
// messages.test.mjs
test("released: queued at once, no try spent", …);       // status queued, tries, heldTries and lastError unchanged, claims 0, claimedAt null, nextAttemptAt <= now; the next claim returns it
test("released under an old lease changes nothing", …);
// claim-race.test.mjs: two workers, 10 rows: each row has claims === 1
// contract.test.mjs: an answer without expiresInMs parses; released parses
// admin-config.test.mjs: collection("sms-messages").lockDocuments === false
```

Changed on purpose: "a message claimed again and again without a report ends as failed after the claim limit" uses `notice` instead of `otp` and drops its last assertion, which the new sensitive test pins.

- [ ] **Step 2: Run** the changed files. Expected: FAIL.
- [ ] **Step 3: Implement.** Order in `claimMessages`: `endMessages`, provider check, candidates, `claimLeases` with `counter: "claims"`. Where clauses:

```ts
// endMessages, sort "nextAttemptAt"; the exists clause keeps the query on the rows that are not finished
{ and: [
  { nextAttemptAt: { exists: true } },
  { or: [{ status: { equals: "queued" } }, leaseRanOut] }, // leaseRanOut: claimed, claimedAt before leaseCutoff
  { or: [{ expiresAt: { less_than_equal: now } }, { and: [leaseRanOut, { or: [{ sensitive: { equals: true } }, { claims: { greater_than_equal: claimLimit } }] }] }] },
] }
// candidates, sort "nextAttemptAt", limit input.limit
{ and: [
  { or: [dueAndQueued, { and: [leaseRanOut, { sensitive: { not_equals: true } }, { claims: { less_than: claimLimit } }] }] },
  { or: [{ expiresAt: { exists: false } }, { expiresAt: { greater_than: now } }] },
] }
```

`endMessages` claims its rows with one `claimLeases` without a counter and ends each with `endLease`, so host hooks still run. It keeps the events `sms.message.expired` and `sms.message.claim_limit_reached`, one line for each message; expiry wins when both apply. Every write of `sent` or `failed` sets `nextAttemptAt: null`. Read the rows with `claims` and pass ids as Payload returned them.
- [ ] **Step 4: Run** all integration files on both databases, `$T test lint $S`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(sms)!: end expired and lost messages first and claim in one statement`

---

### Task 4: API calls with a deadline

Findings sms-seal-4, 9, 10, 15.

**Files:**
- Create: `packages/sms/src/server/active-provider.ts`, `src/server/record-immediate.ts`, `packages/sms/test/unit/{fake-cms.mjs,send-now.test.mjs}`
- Modify: `src/server/{create-server,runtime,worker}.ts`, `src/server/adapters/kavenegar.ts`
- Test: `test/unit/{server-options,kavenegar}.test.mjs`

**Interfaces:**
- Produces: `SmsServerOptions.cmsTimeoutMs?: number` (default 10_000) and `recordWaitMs?: number` (default 1_000; 0 does not wait, `Infinity` waits for the write); `SmsServer.flush(): Promise<void>`, resolves when every log write that `sendNow` left behind has ended.
- Internal: `SmsRuntime.callCms: <T>(operation: (signal: AbortSignal) => Promise<T>) => Promise<T>` replaces the module-level `callCms`; `createActiveProvider(runtime, cacheMs): () => Promise<DeliveryProvider>`; `createImmediateLog(runtime, waitMs): { record(input): Promise<void>; flush(): Promise<void> }`.
- `fake-cms.mjs`: `createFakeCms({ messages, provider, now })` with `sms`, `rows`, `calls` and `fail(name, error, times)`.

- [ ] **Step 1: Write the failing tests**

```js
// send-now.test.mjs with the fake CMS and mock adapter
test("a CMS that never answers ends sendNow", …);  // cmsTimeoutMs 30, getActiveProvider hangs: rejects within 1 s, error.name "TimeoutError", isSmsError false; the signal given to the operation is aborted
test("a slow log write does not hold the answer", …); // recordWaitMs 20, record takes 300 ms: messageId within 200 ms; flush() waits, then the row is there
test("a failed log write is logged once and the send succeeds", …); // before and after the wait: messageId, one sms.immediate.record_failed
test("recordWaitMs Infinity waits for the write", …);
test("the log writes left behind have a bound", …);  // recordWaitMs 0, 101 sends with a write that hangs: call 101 waits for its own write
test("a sensitive template keeps no code in the record", …); // tokens "[redacted]" in what record gets
test("100 concurrent sends read the provider once", …); // calls.getActiveProvider === 1; again 1 within providerCacheMs, 2 after it
test("a failed read is not cached", …);             // all callers of the failed read reject, the next call reads again
test("a provider's own failure code", …);           // failureCode "x-17": SmsError PROVIDER_ERROR, details.providerCode "x-17"
// server-options.test.mjs: TypeError for adapterTimeoutMs and cmsTimeoutMs 0, NaN, Infinity and 2 ** 31; recordWaitMs -1 and NaN
// kavenegar.test.mjs: entries as one object -> messageId "8792343"; redact gives [{ messageid, status, statustext, cost }] without receptor and message; entries null and "x" -> []
```

- [ ] **Step 2: Run** `$T test $S`. Expected: FAIL.
- [ ] **Step 3: Implement.** `createCmsCaller(toSmsError, { timeoutMs, onTimeout })`, where `onTimeout` returns a `DOMException` named `TimeoutError` with "CMS did not answer within <ms> ms."; every CMS call passes `{ signal }` as its second argument. The provider read shares one promise and forgets it when it rejects. A write past `recordWaitMs` stays in a set of at most 100; when the set is full, `sendNow` waits for its write. The wait clears its timer. `kavenegar.ts` normalizes `entries` once, for `send` and `redact`.
- [ ] **Step 4: Run** `$T test lint $S`, then `server.test.mjs` and `server-safety.test.mjs` on SQLite. Expected: PASS.
- [ ] **Step 5: Commit** `fix(sms): give every CMS call a deadline`, `fix(sms): read a Kavenegar answer with one entry`

---

### Task 5: A worker that keeps what it knows

Findings sms-seal-2, 3, 8, 14, and the worker options of the kit unit.

**Files:**
- Create: `packages/sms/src/server/pending-reports.ts`, `packages/sms/test/unit/{worker,pending-reports}.test.mjs`, `packages/sms/test/integration/restart.test.mjs`
- Modify: `src/server/{worker,index}.ts`, `test/integration/server-safety.test.mjs`

**Interfaces:**
- Consumes: `runtime.callCms` (Task 4), `expiresInMs` and `released` (Task 3), `createWorkerLoop` of `plugin-kit`.
- Produces, exported from `./server`:

```ts
export type SmsWorkerOptions = { intervalMs?: number; leaseMs?: number; runPass?: (pass: () => Promise<void>) => Promise<void> };
export type SmsWorkerStopOptions = { timeoutMs?: number; signal?: AbortSignal };
export type SmsWorkerStatus = {
  state: "idle" | "started" | "stopping" | "stopped"; runningSince: string | null;
  lastPass: { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean } | null;
};
export type SmsWorker = { start(): void; tick(): Promise<void>; stop(options?: SmsWorkerStopOptions): Promise<void>; status(): SmsWorkerStatus };
```

- Internal: `createPendingReports(runtime): { send(input: ReportInput): Promise<{ status: string } | "gone">; get(messageId: string): ReportInput | undefined; flush(): Promise<boolean>; ids(): string[] }`.

Rules of the kept results, which hold ids and results only, never tokens:

- `send` removes the entry when CMS answers or says `MESSAGE_NOT_FOUND`; any other failure keeps it, adds one to its failures and rejects.
- `flush` sends the entries with their own `claimedAt`, in order. A failed entry moves to the end. `flush` stops at an entry with fewer than `BLOCKING_FAILURES = 5` failures and resolves to `false`: the pass then claims nothing. An entry with 5 or more no longer blocks. After 3 failed calls `flush` stops in any case.
- A claimed message with a kept `sent` or `failed` result is not sent: that result is reported under the new `claimedAt`. A kept `retry` does not count: its message is sent as usual.
- The last `flush`, in `stop()`, does not end at the first failure, because no pass follows. It starts with the entries that failed least and ends after 3 failed calls.
- At most `MAX_PENDING = 100`; the oldest leaves with one error line, `sms.report.dropped`.

- [ ] **Step 1: Write the failing tests**

```js
// worker.test.mjs, fake CMS
test("a failed report is repeated before new work and nothing is sent twice", …); // report fails for one pass: the next pass reports with the first claimedAt, then claims; 1 provider call for each message, all rows sent
test("while CMS refuses reports, nothing new is claimed", …); // 3 passes: calls.claimMessages stays 1, status().lastPass.outcome "failure"
test("one message that CMS always refuses does not stop the others", …); // from the 5th failure on, new messages go out; the refused one has 1 provider call
test("a message handed out again with a known result is reported, not sent", …); // under the new claimedAt
test("no send without enough lease", …); // reports of 300 ms, leaseMs 1_000, adapterTimeoutMs 400: elapsed + timeout < leaseMs at every provider call; the rest is released and skipped is counted
test("two workers and a slow CMS: one provider call for each message", …);
test("a message that expired in the batch is not sent", …); // expiresInMs 50, the send before it takes 80 ms: failed EXPIRED, no provider call; the same with the clock of CMS 10 minutes ahead or behind
test("stop gives unsent messages back", …); // 3 claimed, stop during the first send: 1 sent, 2 queued; a CMS that refuses "released" causes one warning and no rejection
test("start repeats passes, and a full batch is followed at once", …); // intervalMs 60_000, 20 messages, batch 9: after the first pass all are sent without another interval
test("a full batch without progress waits the interval", …); // provider throws for all: 1 claim
test("a hung CMS holds neither the schedule nor stop", …); // cmsTimeoutMs 30, claimMessages hangs: a second pass runs; stop() resolves
test("stop tries once more to report", …); // idle worker with a kept result, CMS back: stop() stores it; CMS hung and timeoutMs 50: stop() resolves within 500 ms with one error, sms.worker.reports_lost, that holds the message ids
test("status, runPass and wrong intervals", …); // idle -> started -> stopped; runPass wraps scheduled passes and tick(); intervalMs 2 ** 31 -> RangeError at worker()
// pending-reports.test.mjs: failures, rotation, 3 calls, the bound of 100, "gone"
// restart.test.mjs, real plugin on both databases
test("CMS restarts between claim and report", …); // report throws in pass 1, claimedAt moved 2 minutes back, pass 2 works: 1 send each, rows sent
test("API restarts with a lost report", …); // a second createSmsServer after the lease ran out: otp has 1 send and ends CLAIM_LIMIT with tokens null; notice goes out again, as documented
```

`server-safety.test.mjs`, "a report that always fails ends as failed after the claim limit": 14 passes instead of 12, `claimedAt` moved back between passes instead of a 150 ms lease, and `sends === 1` instead of 8. It still ends as `failed` with `CLAIM_LIMIT`.

- [ ] **Step 2: Run** `$T test $S` and the two integration files. Expected: FAIL.
- [ ] **Step 3: Implement.** Pass: `flush`; end when it is `false` or `shouldStop()`; take `performance.now()`; claim; then for each message: stop or lease check (release this and all later messages, in parallel, through `callCms`), kept result, expiry, send. The report falls back to a result without `providerData` only when the operations client says that CMS refused the data (`DATA_REFUSALS`), not after a timeout or a lost connection. Return `{ more: messages.length === limit && sent + failed > 0, outcome }`; `outcome` is `failure` when a report failed, `flush` blocked, or the job caught an error. Loop options: `slowAfterMs: leaseMs`, `runPass`, events `sms.worker.started`, `.stopped`, `.pass_failed`, `.pass_slow`, `.stop_timed_out`. `stop` waits for the loop, then flushes once inside the time that is left, also when it is called twice. Logs: ids and counts only.
- [ ] **Step 4: Run** `$T test lint $S`, the integration files `server`, `server-safety`, `provider-setup`, `restart` on both databases. Expected: PASS.
- [ ] **Step 5: Commit** `fix(sms): report known results before new work and never send without a lease`, `feat(sms): worker status, stop limit and pass wrapper`

---

### Task 6: An idempotency key for `enqueueSms`

Finding sms-seal-17; design section 5.

**Files:**
- Create: `packages/sms/src/payload/messages/insert-once.ts`, `packages/sms/test/integration/idempotency.test.mjs`
- Modify: `src/payload/messages/enqueue.ts`, `src/payload/collections/messages.ts`, `src/payload/index.ts`; `test/types/templates.ts`

**Interfaces:**
- Produces:

```ts
export type EnqueueSmsOptions = { /** 1 to 200 characters. A second call with the same key queues nothing. */ idempotencyKey?: string };
export type EnqueueSmsResult = { queued: true; id: string } | { queued: false; reason: "invalid-receptor" } | { queued: false; reason: "duplicate"; id: string };
export async function enqueueSms<T>(req, input: SmsMessageInput<T>, options?: EnqueueSmsOptions): Promise<EnqueueSmsResult>;
```

- Internal: `insertOnce(req: PayloadRequest, row: Record<string, unknown> & { idempotencyKey: string }): Promise<{ id: string | number; created: boolean }>`.
- Field `idempotencyKey` on `sms-messages`: text, `unique: true`, optional, read-only, shown only when set. Existing rows keep null.

- [ ] **Step 1: Write the failing tests** (on both databases)

```js
test("the same key queues one message", …); // second call { queued: false, reason: "duplicate", id: first.id }; one row; other keys and calls without a key queue
test("a duplicate leaves the transaction usable", …); // in one open transaction: key, key again, then a message without a key; commit: 2 rows
test("a rolled-back message frees its key", …);
test("two transactions with one key", …); // Postgres: the second call waits; first commits -> duplicate; first rolls back -> queued. SQLite: one after the other
test("calls at once without a transaction", …); // 5 calls: one queued, four duplicates with its id
test("a keyed row equals one without a key", …); // same columns but id, key and times; the worker sends it; otp gets sensitive and expiresAt
test("a refused message does not use its key", …); // invalid receptor, then the same key with a valid one -> queued
test("a wrong key is refused", …); // "", 201 characters, 5 -> TypeError, no row
test("the key is never logged", …); // JSON.stringify(h.logs) does not hold it
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `insertOnce` takes the handle of the request's transaction (`payload.db.sessions[await req.transactionID]?.db`, else `payload.db.drizzle`), inserts with `onConflictDoNothing` on the key, and reads the existing id through `payload.find` with `req` when nothing was returned. If that finds nothing, because the row was deleted in between, it tries once more and then throws. It sets `lastWriteTimestamp` as `payload-db` does. A database without `drizzle` gives the `TypeError` that `payload-db` gives. Without a key `enqueueSms` still uses `payload.create`. JSDoc: with a key the hooks that a host added to `sms-messages` do not run; a key is taken as long as its row exists, also when the message failed; the content is not compared.
- [ ] **Step 4: Run** the file and `enqueue.test.mjs` on both databases, `$T test lint $S`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sms)!: take an idempotency key in enqueueSms`

---

### Task 7: Retention, and a view on the operations

Finding sms-seal-7; `onSettled` and `logFailures` of the operations unit.

**Files:**
- Create: `packages/sms/src/payload/messages/purge.ts`, `packages/sms/test/integration/retention.test.mjs`
- Modify: `src/payload/{options,plugin,index}.ts`, `src/payload/messages/runtime.ts`, `test/integration/plugin.test.mjs`

**Interfaces:**
- Produces: `SmsPluginOptions.retention?: { sentMs?: number; failedMs?: number }`, no default; `SmsPluginOptions.onSettled` and `.logFailures`, with the types of `CreatePayloadEndpointsOptions`, passed on unchanged.
- Produces: `purgeSmsMessages(req: PayloadRequest, options?: { batchSize?: number; maxBatches?: number }): Promise<{ deleted: number; more: boolean }>` from `./payload`, defaults 500 and 20. It deletes `sent` rows whose `updatedAt` is older than `sentMs`, and `failed` rows older than `failedMs`. `more` says that rows are left.

- [ ] **Step 1: Write the failing tests**

```js
test("only finished messages past their time go", …); // sent, failed, queued and claimed rows, old and new (setColumns updatedAt); retention { sentMs: 86_400_000 } leaves old failed rows
test("one call has a bound", …);        // 7 old rows, batchSize 2, maxBatches 2: { deleted: 4, more: true }, then { deleted: 3, more: false }
test("a message that an admin queued again stays", …);
test("a host row that points to a message stays", …); // host collection with a relationship, added through setup({ configure }); on Postgres the field is null afterwards
test("a deleted row frees its idempotency key", …);
test("without the option it refuses", …); // TypeError that names smsPlugin retention
// plugin.test.mjs: retention {}, { sentMs: 0 }, { sentMs: 1.5 }, { failedMs: NaN }: TypeError; batchSize 0 and 5_001, maxBatches 0: TypeError
test("a host sees each operation once", …); // onSettled gets sms.claimMessages with status 200, and an anonymous call with 401 or 403 as the endpoint answers; logFailures false without onSettled throws
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** For each status: find ids sorted by `updatedAt`, then one `payload.db.deleteMany` that repeats status and age with the ids, then count the ids that are left. No collection hooks run. One `sms.messages.purged` line with counts, `info` when rows went, else `debug`.
- [ ] **Step 4: Run** on both databases, `$T test lint $S`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sms): delete finished messages after a retention time`, `feat(sms): pass onSettled and logFailures to the operations`

---

### Task 8: Docs, skills and changesets

**Files:**
- Modify: `packages/{sms,seal}/README.md`, `docs/packages/{sms,seal}.md`, `apps/docs/src/content/docs/packages/{sms,seal}/*.mdx`, `apps/docs/examples/{sms,seal}.ts`, `skills/sms/**`, `skills/seal/**`
- Create: `.changeset/sms-providers.md`, `sms-queue.md`, `sms-server-worker.md`, `sms-enqueue-retention.md`, `seal-field-and-cache.md`

- [ ] **Step 1: Docs.** Every new option, export, log event and default of Tasks 1 to 7. In all API examples: ``baseURL: `${process.env.CMS_URL}/api` ``, `basePath: "/operations"`, `plugins: [timeoutPlugin({ timeout: 5_000 })]`, and the shutdown of `kit.md` followed by `await sms.flush()`. Say plainly: what is sent at most once and what at least once; a duplicate after a crash or a provider timeout; a sensitive message that was not reported ends as `CLAIM_LIMIT` although it may have been delivered; expiry needs a worker that polls; the limits of the key; retention is off by default, a host keeps one worker object, also when its scheduler calls `tick()`, and calls `stop()` before the process ends, because the results that CMS did not take live in that object; how to run `purgeSmsMessages` from a job of the host, and that a host that counts messages keeps at least its window. Remove what is no longer true ("oldest first", "stay claimed until their lease runs out", `import { z }` in the examples).

- [ ] **Step 2: Changesets**, `minor`, only `@nexload-sdk/sms` or `@nexload-sdk/seal`, each saying that a 0.x minor holds breaks. Before and after:

| Change | Before | After |
| --- | --- | --- |
| Activation without credentials, copies included | accepted, the working provider was switched off | refused, `INVALID_CREDENTIALS`, 422; give `credentialsInput` in the same write |
| Copy of a provider | active like its source | no button; a copy is inactive |
| Refusals of `sms-providers` | `SmsError`, 500 in the panel | `APIError` 422 or 409 with a readable text; the `SmsError` is `error.cause` |
| `isSmsError` | name and code | brand and code |
| `instanceof` a subclass of `SealError`, `SmsError` | true for every error of the base | true for its own |
| Sensitive message, lease ran out without a report | sent again, up to `maxTries + 5` times | `failed`, `CLAIM_LIMIT`, tokens cleared |
| Claim order | `createdAt` | `nextAttemptAt` |
| Lost report | sent again after the lease | reported first, no new work until it is stored |
| `EnqueueSmsResult` | two members | a third one, `reason: "duplicate"` |
| `sendNow` with a slow CMS | waits for the log write | at most `recordWaitMs` (1 s); `recordWaitMs: Infinity` for the old way; `flush()` at shutdown |
| CMS calls | no limit | `cmsTimeoutMs`, 10 s, a `TimeoutError` |
| Wrong times | failed at each call | error when the server or worker is created |

Also the rows on shutdown, backlog, `tick()`, `intervalMs`, trace id and "Failed step" from the hand-over table of `kit.md`.

Database, for hosts with migrations: new nullable column `sms_messages.idempotency_key` with a unique index, null for existing rows; `payload_locked_documents_rels.sms_messages_id` goes away with its index and foreign key. Once: `UPDATE sms_messages SET next_attempt_at = NULL WHERE status IN ('sent', 'failed');` (without it the claim stays as slow as before, nothing breaks). Existing rows: queued ones go on; a sensitive message that is `claimed` at the upgrade and never reported ends as `CLAIM_LIMIT`. Order: the new column before the new CMS code; drop the lock column when no old CMS process runs. CMS and API work in either order. With a new CMS and an old API, sensitive messages that the old API leaves unsent at its shutdown end as `CLAIM_LIMIT`, so update the API soon after.

- [ ] **Step 3: Verify the unit**

`$T build lint test test:integration test:postgres --filter=@nexload-sdk/sms --filter=@nexload-sdk/seal --filter=@nexload-sdk/payment --concurrency=1` with `SMS_POSTGRES_URL` and `PAYMENT_POSTGRES_URL` set; `$H pnpm test:repo`; `pnpm skills:check`; `$T build --filter=docs --concurrency=2`, then `git restore apps/docs/src/generated apps/docs/public`; `pnpm exec changeset status --since=<commit before this plan>`. Read the generated types of a Postgres boot once and compare the columns and indexes with the changeset.
Coverage from each package folder: `node --test --experimental-test-coverage --enable-source-maps` over its unit files, for `sms` also the integration files. At least 90 % of lines, or name what a test cannot reach.
Expected: all green, a clean tree after the commit. Report the suite counts and each file changed outside the two packages.

- [ ] **Step 4: Commit** `docs(sms): describe delivery, limits and retention`, `docs(seal): describe the credentials rule and the cache`, `chore(changeset): describe the sms and seal changes`

## Final state

All findings in the table above are fixed and have a test. sms-seal-18 and sms-seal-19 are deferred. Decisions of the final review:

- A credentials field that leaves the page while it seals keeps the token. Payload unmounts the fields of a tab that is not open, and the token is then the valid value of the form. A cleanup that dropped it would leave the refused value `"invalid"` there, and the save would fail. A change of type drops the token already, because the field sees the new type before it is hidden.
- A message with an idempotency key gets `createdAt` and `updatedAt` from the call, as one without a key. The default of the table was the start of the transaction on Postgres.
- The limits of a key (no field defaults, no validation, no hooks) and of `purgeSmsMessages` (one message that a required host field needs holds back every newer one) are in the JSDoc and the guides.
