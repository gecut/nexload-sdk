# Package Audit Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the bugs, security gaps and shallow interfaces that the 2026-12-14 audit found in `@nexload-sdk/payload-db`, `seal`, `payment` and `sms`.

**Architecture:** Each fix lands in the module that owns the behaviour, test-first, through that module's interface (unit test for pure code, integration test against the Payload fixture for CMS operations). Public surface that nothing uses is deleted. None of these packages is released (all `0.0.0`, not on npm), so removing exports needs no deprecation.

**Tech Stack:** TypeScript ESM, Payload CMS 3 (SQLite fixture in tests), `node --test`, zod 4, pnpm + turbo.

**Spec:** the audit findings, summarised per task below. Design docs: `docs/superpowers/specs/2026-12-14-sms-design.md`, `docs/packages/payment.md`, `docs/packages/seal.md`.

## Global Constraints

- Edit `src/`, never `dist/`. Never use `console.*`; log with `@nexload-sdk/logger` (load `skills/logger/SKILL.md` before touching a log call or catch block).
- Work on `main`. Commit by explicit path. Never stage `docs/prompts/faralist-nexload-adoption.md`. No destructive git commands.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Do not edit changelogs or versions. Do not create new changesets; the existing unreleased ones (`.changeset/*-initial.md`, `payment-use-seal.md`) already describe these packages.
- Behaviour changes update the package `README.md` and `docs/packages/<name>.md` in the same commit. Docs under `apps/docs` follow if they mention the changed API; then run `pnpm -C apps/docs content:api:write` and `pnpm -C apps/docs content:llms:write` if those scripts exist, and commit the output.
- No secret, credential, OTP token or full phone number in a log line or error message.
- Per-package gate before each commit: `pnpm -C packages/<name> lint`, `pnpm -C packages/<name> test`, and `pnpm -C packages/<name> test:integration` where it exists. All must exit 0.

## Review Focus

- A report or claim that fails the same way every time must not cause an SMS or a task to be re-sent forever (Task 5 pins it).
- Shutdown during a pass must not start a new provider call after `stop()` was called (Tasks 4 and 5 pin it).
- A provider that accepted the message must never be retried because of a local post-processing error (Task 5 pins it).
- Money: a success reported for an ended attempt with the wrong amount must still queue a BNPL cancel (Task 3 pins it).
- Existence probing: an unknown id and another owner's id must answer the same error (Task 3 pins it).

---

### Task 1: payload-db — honest lock, correct table names, tested transactions

Findings: `holdRow` returns `true` without locking when no transaction is open, and `list-stuck-attempts` uses it only to bump `updatedAt`; `collection.replaceAll("-", "_")` is not Payload's `toSnakeCase`; `status`/`claimedAt` columns are read without the `columnOf` guard; the transaction promise has no tests.

**Files:**
- Modify: `packages/payload-db/src/index.ts`, `packages/payload-db/README.md`, `packages/payload-db/package.json`
- Modify: `packages/payment/src/payload/operations/list-stuck-attempts.ts:133`
- Test: `packages/payload-db/test/unit/transitions.test.mjs`

**Interfaces:**
- Produces: `touchRow(req, collection, id, statuses): Promise<boolean>` (no transaction needed; bumps `updatedAt` where status is in `statuses`). `holdRow(...)` keeps its signature but throws `TypeError("holdRow needs an open transaction (req.transactionID).")` when `req.transactionID` is missing.

- [ ] **Step 1: Write failing tests** in `transitions.test.mjs` with the existing fake adapter:
  - `holdRow throws without a transaction` → `assert.rejects(..., /needs an open transaction/)`.
  - `touchRow updates without a transaction` → returns `true`, fake records one update on the pool db.
  - `resolves camelCase slugs like Payload` → slug `smsMessages` finds table key `sms_messages`.
  - `runs on the request session` → with `req.transactionID = "t1"` and `adapter.sessions.t1.db`, the update goes to the session db, not the pool db.
  - `withTransaction commits an owned transaction and rolls back on throw`; `withTransaction never commits a joined transaction`.
  - `endLease and transition return null when no row matches`.
  - `missing status column throws the clear TypeError` (same message shape `columnOf` already uses).
- [ ] **Step 2: Run** `pnpm -C packages/payload-db test` → the new tests FAIL.
- [ ] **Step 3: Implement.** Add `to-snake-case` (the helper `@payloadcms/drizzle` uses) to `dependencies` and use it in the table lookup. Route every `table.status` / `table.claimedAt` read through `columnOf`. Add `touchRow`; make `holdRow` throw without a transaction. Add JSDoc to `transition` and `endLease`: collection hooks see the new `status` in `originalDoc` (the raw update runs first), and without adapter transactions (`transactionOptions: false`) the status update and the data update are two commits.
- [ ] **Step 4:** Switch `list-stuck-attempts.ts:133` to `touchRow`. Fix the README line "Locks a row" and document `touchRow`.
- [ ] **Step 5: Run** the payload-db gate, then `pnpm -C packages/payment test && pnpm -C packages/payment test:integration` → all PASS (payment bundles payload-db, so build payment too).
- [ ] **Step 6: Commit** `fix(payload-db): split touchRow from holdRow and match Payload table names`.

### Task 2: seal — one-piece field, readable key ids, bounded cache

Findings: the caller must wire `hooks.beforeChange` and `hooks.afterRead` by hand, and forgetting `afterRead` leaks the sealed token on Local API reads; there is no public way to see which key id sealed a stored token, so rotation step 3 cannot be checked; the opener cache has no size limit and prunes on every `get`; `SealedCredentialsField.sealer` is unused.

**Files:**
- Modify: `packages/seal/src/payload/sealed-credentials-field.ts`, `packages/seal/src/core/format.ts`, `packages/seal/src/index.ts`, `packages/seal/src/open/cache.ts`, `packages/seal/README.md`, `docs/packages/seal.md`
- Modify: `packages/payment/src/payload/collections/methods.ts:67`, `packages/sms/src/payload/collections/providers.ts:74-76`
- Test: `packages/seal/test/unit/payload-field.test.mjs`, `packages/seal/test/unit/cache.test.mjs`, `packages/seal/test/unit/seal.test.mjs`

**Interfaces:**
- Produces: `sealedCredentialsField(options): { fields: Field[] }` — the hooks move onto the fields (`beforeChange` on the input field writes the sealed and flag siblings via `siblingData`; `afterRead` on the sealed field returns `null`). `readSealHeader(token: string): { kid: string; purpose: string } | undefined` exported from `@nexload-sdk/seal`. `createOpenCache({ maxEntries?: number })` default `maxEntries: 256`, oldest-first eviction, pruning only on `set`.

- [ ] **Step 1: Write failing tests:**
  - `field hooks seal input without collection hooks` → run the input field's `beforeChange` with `siblingData = { type, credentialsInput }`; `siblingData.sealedCredentials` is a compact JWE, `hasCredentials === true`, input cleared.
  - `sealed field afterRead returns null`.
  - `readSealHeader returns kid and purpose`; `readSealHeader returns undefined for garbage`.
  - `cache evicts the oldest entry past maxEntries`.
- [ ] **Step 2: Run** `pnpm -C packages/seal test` → FAIL.
- [ ] **Step 3: Implement.** Keep the rejection behaviour (`rejectInput`, issue paths only). Remove `hooks` and `sealer` from `SealedCredentialsField`. If a Payload field hook cannot write a sibling that is not in the submitted data, set it on `siblingData` anyway (Payload persists `siblingData` from field `beforeChange`); confirm through Step 5.
- [ ] **Step 4:** Remove the hook wiring from payment `methods.ts` and sms `providers.ts` (sms keeps `activationGuard`). Add a rotation step to the README: "count stored tokens by `readSealHeader(token).kid` before removing an old private key".
- [ ] **Step 5: Run** the seal gate, then payment and sms `test` and `test:integration` → all PASS. These integration suites are the proof that field hooks seal on create/update and hide the token on read.
- [ ] **Step 6: Commit** `refactor(seal): move credential hooks onto the fields and export readSealHeader`.

### Task 3: payment — money and race bugs

Findings 1–3, 9–11 of the payment audit.

**Files:** `packages/payment/src/server/worker.ts`, `src/payload/operations/list-stuck-attempts.ts`, `src/payload/operations/record-verification.ts`, `src/payload/admin/retry-task.ts`, `src/server/callback.ts`, `src/payload/operations/submit-card-to-card.ts` (and the withdraw path), `src/server/create-server.ts`; tests in `test/integration/{verify,tasks,card-to-card,start-race,server}.test.mjs`.

- [ ] **Step 1: Write failing integration tests:**
  - `reconciler keeps a callback-less redirected attempt retryable before the verify deadline` (adapter without `inquiry`, provider answers not-paid inside the window → attempt stays `redirected`/`verifying`, not `failed`; past the deadline → `failed`).
  - `wrong-amount success on an ended attempt queues a cancel` (attempt `failed`, BNPL method, success with wrong amount → one `cancel` task and one failed verification row).
  - `admin retry of a superseded deliver task is refused` → `INVALID_TRANSITION`, still exactly one queued deliver task.
  - `parseCallback throw is logged without the raw error` → logger records only `adapterErrorFields` keys, response is `error`.
  - `card-to-card submit and withdraw answer NOT_OWNER for a missing attempt`.
  - `concurrent start with one key returns the same redirect to both` (server-level race).
- [ ] **Step 2: Run** `pnpm -C packages/payment test:integration` → FAIL.
- [ ] **Step 3: Implement** each fix at the line the finding names: record non-success as `retryable` while `!pastVerifyDeadline` for adapters without `inquiry`; in `recordVerification` queue the cancel and write the failed verification whenever a wrong-amount success arrives, independent of `endAttempt`'s result; throw `INVALID_TRANSITION` when the deliver `claimField` loses in `retryTask`; wrap `parseCallback` in try/catch logging `adapterErrorFields(error)`; map a missing attempt to `NOT_OWNER`; on `INVALID_TRANSITION` from `attachAuthority` re-read via `startAttempt` and return the stored redirect.
- [ ] **Step 4: Run** the payment gate → PASS.
- [ ] **Step 5: Commit** `fix(payment): close verify, cancel, retry and start races`.

### Task 4: payment — task backoff in CMS, stop between items, one status table, smaller interface

Findings 4, 6, 7, 8, 12, 13 of the payment audit and finding 5 of the sms audit (payment side).

**Interfaces:**
- Produces: tasks collection field `runAfter` (date, indexed, default now). `reportTask` sets `runAfter = now + backoff` on retry; `claimTasks` claims only `runAfter <= now`. `sourcesOf(target): readonly Status[]` in `src/core/status.ts` built from the transition table. Helpers `readMethodRow`, `relationId`, `storedId` move to `src/payload/methods/method-rows.ts`; `readMethodRow` calls `readMethodRows`.

- [ ] **Step 1: Write failing tests:**
  - integration `backed-off tasks do not hold claim slots` (30 tasks in backoff + 1 fresh task → first claim returns the fresh task).
  - integration `stop during a pass starts no new adapter call` (adapter call blocks on a promise; call `stop()`; release; assert the adapter saw 1 call, not the batch size).
  - unit `sourcesOf matches every hard-coded from-list` — then the hard-coded lists in `begin-verify.ts`, `record-verification.ts`, `settle.ts` (`ENDED`, `ENDED_GATEWAY`, `FAILABLE`, `LIVE`, `VERIFIABLE`) are replaced by `sourcesOf` calls.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Remove worker-side backoff skipping. Pass a `shouldStop: () => boolean` into the worker pass and check it before each item. Delete the `refund` and `settle` task kinds, `AdapterImplementation.refund`, the `refund` capability, the mock's `refund`/`refundScenarios`, and `refund: true` in `mockDescriptor`. Delete the `transition` export from `./payload` (and `src/payload/transition.ts` if nothing else imports it; keep `internal-deps.test.mjs`). Keep one `InvoiceStatus` (in `core/status.ts`). Remove `AUTHORITY_MISMATCH` and the never-thrown `AMOUNT_MISMATCH`/`VERIFY_WINDOW_MISSED` from `errorsFor` in `src/contract/index.ts`. Document in README and `docs/packages/payment.md` that a late or wrong-amount success on a non-BNPL gateway must be refunded by the host outside the system (the `onInvoicePaidLate` event is the hook).
- [ ] **Step 4: Run** the payment gate and `pnpm -C apps/docs content:api` (regenerate if it reports drift) → PASS.
- [ ] **Step 5: Commit** in two commits: `fix(payment): back off tasks in CMS and stop between items`, `refactor(payment): derive transition sources and drop unused surface`.

### Task 5: sms — no endless re-send, no double send, bounded backoff

Findings 1, 2, 5, 6, 13, 14 of the sms audit.

**Interfaces:**
- Produces: messages field `claims` (number, default 0), incremented by `claimMessages`. A row whose `claims` reaches `maxTries + maxClaimOverrun` (constant 5) is set `failed` with code `CLAIM_LIMIT` instead of being claimed. `retry.maxDelayMs` option (default 600_000, `>= baseDelayMs`) caps the normal backoff; `maxTries` max 20.

- [ ] **Step 1: Write failing tests:**
  - integration `a report that always fails ends as failed after the claim limit`.
  - integration `redact throwing after acceptance still reports sent with null providerData`.
  - integration `stop during a pass starts no new provider call`.
  - integration `backoff with many tries stays a valid date` (maxTries 20, tries 19 → `nextAttemptAt - now <= maxDelayMs`).
  - unit kavenegar `non-JSON 200 body throws PROVIDER_ERROR`.
  - unit worker batch `batch budget counts report time` (batch size formula uses `adapterTimeoutMs + reportAllowanceMs`, `reportAllowanceMs = 1000`).
- [ ] **Step 2: Run** `pnpm -C packages/sms test && pnpm -C packages/sms test:integration` → FAIL.
- [ ] **Step 3: Implement.** In the worker, before reporting, clip `failureCode` to 100 chars and `providerMessageId` to 200; if the report fails validation, report once more without `providerData`. Move `adapter.redact` into its own try in `runtime.ts`. Add `shouldStop` to the pass like Task 4. Kavenegar: sent only when `data?.return?.status === 200`. Add `CLAIM_LIMIT` to errors and contract. Log CMS errors with full `err`; keep `adapterErrorFields` only for adapter errors.
- [ ] **Step 4: Run** the sms gate → PASS.
- [ ] **Step 5: Commit** `fix(sms): stop endless re-sends and double sends`.

### Task 6: sms — held setup errors, privacy, trimmed interface

Findings 3, 4, 7, 8, 12, 15 of the sms audit.

- [ ] **Step 1: Write failing tests:**
  - unit melipayamak `-110 throws PROVIDER_ACCOUNT`.
  - integration `unknown template on the API holds the message` → new code `TEMPLATE_NOT_DEPLOYED` is in `HELD_RETRY_CODES`; tries unchanged, heldTries +1. The provider's own `TEMPLATE_UNKNOWN` stays permanent.
  - unit receptor `mask keeps only 09 and the last 4 digits` → `maskReceptor("09121234567") === "09*****4567"`.
  - integration `where query on tokens is refused` (REST/local `where[tokens.token][equals]` with access enforced returns no rows or a query error).
  - integration `admin retry of an immediate message is refused`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `tokensReadable` returns `false` when `doc` is undefined. Delete `testCredentials` from the adapter descriptor type and the mock, `ClaimedMessage.tries`, and the public export of `KAVENEGAR_LOOKUP_URL` (keep it module-private). Update README, `docs/packages/sms.md`, apps/docs sms pages and `skills/sms/*` where they mention changed behaviour; run `pnpm skills:check` if the script exists.
- [ ] **Step 4: Run** the sms gate and `pnpm build` from the repo root → PASS.
- [ ] **Step 5: Commit** `fix(sms): hold undeployed templates, tighten masking and token access`.

## Deferred (needs the user's decision, not in this plan)

- sms message TTL (expire time-bound OTPs queued during an outage).
- A private shared package for the code copied between payment and sms (`callCms`, `withDeadline`, worker loop, `constantTimeEqual`, `adminAction`, adapter registry).
- Attempt-level refunds for late payments on normal gateways (documented as host responsibility in Task 4 instead).
