# Payment Unit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A payment engine that accepts discounts, never books a payment twice, never loses a captured payment, ends abandoned attempts, and keeps one slow provider from holding up the rest.

**Architecture:** CMS owns a reconcile clock on each attempt (`nextReconcileAt`, `reconcileTries`, `redirectedAt`), also for an ended attempt that a callback asked about again, and decides in one conditional update whether an attempt ends. The API worker asks providers in bounded lanes without moving the customer's attempt, and only reports what it heard. Every wire change is an optional field that the other side may ignore, so API and CMS can be deployed in any order.

**Tech Stack:** TypeScript 6.0.3, Payload 3.97.0 (floor 3.95.0), Zod 4.6.7, React 19.3, `node:test`, SQLite and Postgres adapters, Bun 1.4 for one process test.

**Spec:** `docs/superpowers/specs/2026-12-30-next-major-design.md` (sections 4, 5 "payment", 6, 7, 8)

## Global Constraints

- Work only in `/home/user/wt/payment` on `unit/payment`. Change only `packages/payment`, `docs/packages/payment.md`, the payment pages and example of `apps/docs`, `skills/payment` and new `.changeset` files. A defect elsewhere is reported, not fixed.
- Peers: `payload`, `@payloadcms/ui` `>=3.95.0 <4.0.0`; `zod` `>=4.6.0 <5.0.0`. ESM only. Relative imports in `src` carry `.js`. `src/payload/**` makes no network call. `.`, `./server` and `./testing` never import `payload`.
- `@nexload-sdk/plugin-kit` and `@nexload-sdk/payload-db` are private: devDependencies only, never named in a built file or a `.d.ts`. Of `payload-hooks`, use only its public functions.
- **Money safety comes first.** No path books a payment twice, loses a captured payment, or ends an attempt that can still be paid. A timeout or an error from CMS or a provider is an unknown outcome, never a failure.
- Contract changes are additive: a new input field is optional and an old CMS ignores it; a new output field is optional and an old API ignores it.
- Load `skills/logger/SKILL.md` before you touch a log call or a catch block. An adapter error leaves only through `adapterErrorFields`. No log or error holds an authority, credentials or provider data.
- Every fix has a test that failed first. Never skip, weaken or delete a test. A test that pins old behaviour is rewritten to the new promise; each task names those tests.
- A new file that boots Payload uses `fixture.mjs`, one boot per file. SQLite races use `transactions: false`; Postgres always runs with transactions, and a race file asserts that with `usesTransactions`.
- Commands, from the worktree root, with a long timeout. Never nest `$H`.
  - `H=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy`
  - `B="$H pnpm exec turbo run build --filter=@nexload-sdk/payment --concurrency=2"`: before each test run, because tests read `dist`.
  - `U="$H node --test"` with files of `packages/payment/test/unit`.
  - `I="$H node --test --test-force-exit"` with files of `packages/payment/test/integration`.
  - `P="env NEXLOAD_TEST_DB=postgres PAYMENT_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_payment $I"`.
  - `L="$H pnpm exec turbo run lint --filter=@nexload-sdk/payment --concurrency=2"`.
- Run only the files that a task names. If a timing test fails, rerun it alone first. Stop only processes that you started. enola is not installed here: skip it.
- No push, publish, version or CHANGELOG edit. Do not commit `apps/docs/src/generated` or `apps/docs/public`.
- Public repository: state behaviour, not how to misuse the old version. No names of real shops, people or hosts. Plain, short English.
- Conventional Commits with only the paths of the task. Each message ends with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. A callback moves an attempt to `verifying` while the worker decides that nobody paid: the attempt does not end (Tasks 2 and 11).
2. CMS does not answer in time after the provider confirmed the payment: the browser gets `pending`, never `error` or `failed`, and the worker records the payment later (Task 4).
3. Rows written before the upgrade have null in every new column: they are picked up at once, and an open one is not ended early (Task 2).
4. The new API talks to an old CMS, or the reverse, during a deploy: each payment is still recorded once (Task 11).
5. A customer comes back after the attempt ended, the provider confirms the payment, and CMS is down at that moment: the worker asks again and the payment is recorded (Tasks 2 and 5).

## Findings and tasks

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| api-01, cms-01 abandoned attempts never end | 2, 5 | cms-05 two provider refunds overwrite each other | 8 |
| api-02 discount breaks the list | 1 | cms-06 slow event handler | 6 |
| api-03, cms-03 losing start fails the winner | 3 | cms-07 lock queries | 9 |
| api-04 invalid adapter answer | 4, 5, 10 | cms-08 item rows rewritten | 9 |
| api-05 reconciler moves to `verifying` | 5 | cms-09 mode change in flight | 3 |
| api-06 sequential pass | 5 | cms-10 refund recorded twice | 8 |
| api-07 idle timeout of the host | 12 | cms-11 button active again | 8 |
| api-08, cms-15 provider references dropped | 2, 4 | cms-13 unreported task runs for ever | 7 |
| api-09, cms-12 pending task fails | 7 | cms-14 delivery after a full refund | 7 |
| api-10 key after a failed start | 3, 12 | cms-16 second payment during a verify | 3 |
| api-11 callback body | 4 | cms-18 events without backoff | 6 |
| api-12 late success looks paid | 4 | cms-19 rejection without a value | 6 |
| api-13, cms-02 mismatch on an ended attempt | 6 | cms-20 repeated item ids | 8 |
| api-14 method without an adapter | 3 | cms-21 disabled method or card on replay | 3 |
| api-15 stop during a hung call | 5, 12 | cms-22 card attempts of a cancelled invoice | 9 |
| api-18 timing options | 4, 5 | cms-23 rounding step below one unit | 1 |
| api-19 batch outlives its lease | 5 | cms-24 receipt collection | 9 |
| api-21 contract suite | 10 | cms-26 plugin options and event facts | 6 |
| api-23 worker status | 5 | critic-callback-without-authority | 4 |
| api-24 invoice reference for `request` | 3 | cms-04 owner id | 9 |

**Handed over by merged units:** `touchRow` for a retryable result (Task 2); `status()`, `stop(options)`, `runPass`, `slowAfterMs`, `more`, `outcome`, the pass signal and the capped default interval (Task 5); `claimLeases` (Task 7); CMS deadlines and the check of timeouts at creation (Task 4); `onSettled` and `logFailures` (Task 6); transactions needed for refunds and approval, shutdown example and changeset text (Task 12).

**Test gaps.** Each gap of `payment-api` and `payment-cms` in `testgaps.json` has a test in the task of its finding; the shared pass of parallel `tick()` calls is in Task 5, Postgres locks and Bun in Task 11. The React components stay thin: their pending state, error and success are tested through `runAdminAction` (Task 8), not in a browser. The shutdown of one process with the SMS and the payment worker is left to the last wave.

**Found while planning, in no finding:**
- An ended attempt is never listed for the worker. When a late callback finds the payment confirmed but CMS cannot record it, or the verify times out, nobody asks again and the money is lost from view. Ending abandoned attempts makes this case more common (Tasks 2 and 5).
- A replay of `start` sends the customer back to the provider without moving the window (Task 2).
- After a provider accepted a refund with `pending`, five errors in a row would still fail it and free its amount (Task 7).
- A `deliver` task that is queued when the purchase is cancelled is still sent (Task 7).
- `defineAdapterDescriptor` accepts `Infinity`, which no date can hold (Task 2).
- `runTask` calls `adapter.redact` inside the `try` of the provider call, so a throwing `redact` turns a finished cancel into a retry (Task 5).
- The worker fails an attempt without inquiry as `VERIFY_WINDOW_MISSED` even when a callback began to verify it a moment before (Tasks 2 and 5).

**Found in the final review**, fixed there: `attachAuthority` without adapter transactions was two writes; a losing start hid that the other one was already `verifying` or `paid`; a card-to-card start beside `cancelInvoice` could give out a card; a `created` sandbox attempt could still be started after its method went live.

**Deferred** (design section 6, additive API that no defect needs). Only the rest of cms-26: labels, slug overrides, hiding the refund action, a TTL per invoice, one open invoice per `ref`. The verifier's correction leaves them to the host, which can change the built config. Also not taken: the `ATTEMPT_ENDED` code that api-10 mentions, because `details.status` already says it.

## Decisions

- **Abandoned attempts.** An attempt ends without a final provider answer only when all of these hold: the provider answered exactly `pending` to `inquiry` (or the adapter has no `inquiry`), the attempt is still `redirected`, and its window plus 5 minutes is over. CMS checks the last two in the update itself. `verifying` attempts are never ended this way; they are asked again with a growing delay.
- **Ended attempts.** `nextReconcileAt` on a `failed`, `cancelled` or `expired` attempt means that a callback with the right authority asked about it and no final answer is stored yet. The worker asks until it gets one. Every move to an ended status or to `paid` clears the column, so an ended attempt without such a callback is never listed.
- **Window.** It starts at `redirectedAt`, the last time CMS gave out the redirect, or at `expiresAt` when that is null. `attachAuthority` refuses after `expiresAt`, so that is the latest time a customer could have been sent. Counting from `createdAt` could end an attempt too early.
- **Delay.** Inside window + 5 min: `reconcileAfterMs`. After it: `max(reconcileAfterMs, min(reconcileAfterMs × 2^reconcileTries, 6 h))`, with `reconcileTries + 1` each time.
- **Moves of an attempt.** Every move that can meet a payment (`verifying`, `paid`, `failed`, `cancelled`, `expired`) is one conditional update, `updateAttempt` in `attempt-api.ts`. `transition` claims the status and then writes the whole row; without adapter transactions a payment recorded between the two is undone by the second write. Collection hooks that a host adds to `payment-attempts` do not run for these moves; the events and the `on*` handlers are the way to follow them. `attachAuthority` goes through `changeRow`: `transition` with adapter transactions, and one update that also sets `authorityKey` without them, so a failed write never leaves a `redirected` attempt without an authority. The card-to-card moves stay on it too: approval needs a transaction, so no payment can come between the two writes.
- **Pending tasks.** Any API already reports a pending task as `outcome: "retry", error: "PENDING"`. CMS now gives that pair its own meaning, so no wire field is needed and any deploy order works. A task with a stored `pending` was accepted by the provider, so an error after it is an unknown outcome and never fails the task; only `succeeded`, `failed` or 20 lost claims end it.
- **Mismatch event.** `onAttemptFailed` with `AMOUNT_MISMATCH` and both amounts, also for an ended attempt. A new event name would need an enum migration.

## Facts checked during planning

- `payload.db.updateOne({ collection, where, data, req, options: { atomic: true } })` on SQLite (with and without transactions) and Postgres: stores a JSON column, a relationship, a date and a group; keeps the `items` rows of an invoice; returns the row without `items`; returns `null` when `where` no longer matches. `{ not_equals: "X" }` also matches null. `updatedAt` moves unless `data.updatedAt` is null.
- Ten parallel `recordVerification` calls through the operations all succeed on the three set-ups above.
- The six machine-written collections have no hooks of their own except `payment-attempts` (`setDerivedKeys`).
- Client calls take `(input, { signal })`. Both sides parse with `z.object`, which drops unknown keys. A new enum value would fail on the old side, so none is added to an operation.
- All callback tests except those that build their own adapter send `authority=mock-<attemptId>`; `mockAdapter.parseCallback` returns none when the parameter is missing.
- `stop()` of the kit aborts the pass signal only when it gives up waiting. A cut-off call rejects with the reason of that signal.

## File structure

| Path (under `packages/payment/src`) | Responsibility |
| --- | --- |
| `payload/attempts/clock.ts` (new) | window, delay and the conditional updates that move, set or clear the clock of an attempt |
| `payload/db/move-row.ts` (new) | one conditional update of changed columns for collections without hooks |
| `payload/db/ids.ts` (new) | an id as the target collection stores it |
| `server/report.ts` (new) | a provider answer made safe for the contract |
| `server/callback-body.ts` (new) | the callback request with a bounded body |
| `server/reconcile.ts`, `server/tasks.ts` (new) | the two passes; `server/worker.ts` keeps options, validation and the loop |
| `payload/client/run-action.ts` (new) | the admin action without React, so a unit test can run it |

---

### Task 1: A discount is valid from end to end

**Files:**
- Modify: `src/contract/schemas.ts`, `src/contract/index.ts`, `src/core/pricing.ts`
- Test: `test/unit/contract.test.mjs`, `test/unit/pricing.test.mjs`; create `test/integration/discount.test.mjs`

**Interfaces:**
- Produces: `SignedMoneySchema = z.object({ amount: z.number().int(), unit: z.enum(["IRR", "IRT"]) })`, exported with the other schemas, used only for `methods[].adjustment.amount`.

- [ ] **Step 1: Write the failing tests**

```js
// contract: the listMethods output accepts adjustment.amount -50_000 and 0; payable and invoice.amount of -1 are still refused; 1.5 is refused
// pricing (cms-23)
assert.deepEqual(computePayable({ base: money(1000, "IRT"), percent: -5, roundingStep: money(1, "IRR") }).payable, money(950, "IRT"));
assert.throws(() => computePayable({ base: money(1000, "IRT"), percent: 0, roundingStep: money(0, "IRR") }), RangeError);

// discount.test.mjs, real Payload, client and server: methods with adjustmentPercent -5 and 0, invoice 1_000_000 IRR
const { methods } = await server.listMethods({ invoiceId, ownerId });
assert.deepEqual(methods.map((m) => [m.adjustment.percent, m.adjustment.amount.amount, m.payable.amount]), [[-5, -50_000, 950_000], [0, 0, 1_000_000]]);
// start with expectedPayable 950_000, callback paid: attempt paid, invoice paid, paidAmount 950_000 IRR, one onInvoicePaid with amount 950_000
// manual refund of base 400_000 → amount 380_000; then base 600_000 → 570_000 and the invoice is "refunded"
// percent -99.99 lists; a method whose payable rounds to 0 is left out and the others stay
// roundingStep 1 IRR: an IRT invoice and an IRR invoice both list their methods
```

- [ ] **Step 2: Run** `$B && $U …/contract.test.mjs …/pricing.test.mjs && $I …/discount.test.mjs`. Expected: FAIL; the list throws `INTERNAL_SERVER_ERROR`.
- [ ] **Step 3: Implement.** In `computePayable`, refuse a `roundingStep.amount` that is not above 0, convert it, then use at least 1.
- [ ] **Step 4: Run** the same, `test/integration/start.test.mjs`, and `$P …/discount.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment): accept a discount in the contract` and `fix(payment): use a rounding step of at least one unit`

---

### Task 2: The reconcile clock in CMS

**Files:**
- Create: `src/payload/attempts/clock.ts`, `test/unit/clock.test.mjs`, `test/integration/clock.test.mjs`
- Modify: `src/contract/index.ts`, `src/payload/collections/attempts.ts`, `src/payload/attempts/attempt-api.ts` (`StoredAttempt`), `src/payload/operations/{attach-authority,begin-verify,record-verification,list-stuck-attempts,start-attempt,fail-attempt}.ts`, `src/payload/settle/settle.ts`, `src/adapter/define.ts`
- Test: `test/integration/{verify,tasks,worker,start}.test.mjs`, `verify-helpers.mjs`, `test/unit/adapter.test.mjs`

**Interfaces:**
- Produces, columns of `payment-attempts`, all read-only in the panel: `nextReconcileAt` (date, `index: true`), `reconcileTries` (number, default 0; null counts as 0), `redirectedAt` (date).
- Produces, contract: `recordVerification` input `abandoned: z.boolean().optional()`. Meaning, in its comment: "API knows of no callback and the provider reports no payment. CMS ends the attempt only while it is still `redirected` and its window plus 5 minutes is over; otherwise the result counts as `retryable`. For an attempt that ended before, it stops the asking."
- Produces, `clock.ts`:

```ts
export const WINDOW_MARGIN_MS = 5 * 60_000;
export const MAX_RECONCILE_DELAY_MS = 6 * 60 * 60_000;
export type AttemptClock = Pick<StoredAttempt, "expiresAt" | "redirectedAt" | "reconcileTries">;
export function windowEnd(attempt: AttemptClock, timing: AdapterDescriptor["timing"]): number; // start + verifyDeadlineMs
export function nextReconcile(attempt: AttemptClock, timing: AdapterDescriptor["timing"], now: number): { nextReconcileAt: string; reconcileTries: number };
/** One conditional update on the status just read (`redirected`, `verifying` or ended). False when the attempt moved on. */
export function rescheduleAttempt(req: PayloadRequest, attempt: StoredAttempt, timing: AdapterDescriptor["timing"] | undefined): Promise<boolean>;
/** Marks an ended attempt with an authority for the worker: `nextReconcileAt` = now + `reconcileAfterMs`, tries 0. */
export function watchEnded(req: PayloadRequest, attempt: StoredAttempt, timing: AdapterDescriptor["timing"] | undefined): Promise<void>;
/** Clears `nextReconcileAt` of an ended attempt, on the status just read. */
export function unwatchEnded(req: PayloadRequest, attempt: StoredAttempt): Promise<void>;
```

- Produces, test helpers: `h.record(attemptId, result, extra = {})` sends `{ attemptId, result, ...extra }`; `h.age(attemptId, ms)` moves `createdAt`, `updatedAt`, `expiresAt` and `redirectedAt` back by `ms` and sets `nextReconcileAt` to null.

- [ ] **Step 1: Write the failing tests**

```js
// unit, timing { reconcileAfterMs: 60_000, verifyDeadlineMs: 1_200_000 }
// windowEnd: redirectedAt + 20 min; without redirectedAt expiresAt + 20 min
// nextReconcile inside the window + 5 min: now + 60 s, tries unchanged. After it: tries 0 → 60 s and 1; tries 3 → 480 s and 4;
// tries 50 → 6 h; reconcileTries null counts as 0; reconcileAfterMs of 30 days → 30 days, never less
// adapter.test: a timing value of Infinity or NaN → Error "Adapter timing values must be positive"

// integration
test("an abandoned attempt expires once its window is over", …);
// redirected, h.age 26 min: record({ status: "retryable" }, { abandoned: true }) → attemptStatus "expired"; no verification row; no onAttemptFailed
// the same with { status: "failed", failureCode: "VERIFY_WINDOW_MISSED" } → "failed", one onAttemptFailed
test("abandoned ends nothing else", …);
// inside window + 5 min, and for a `verifying` attempt aged 10 days: status unchanged, nextReconcileAt set, also with status "failed"
test("a success after the expiry still settles", …);              // record paid → invoice paid, one onInvoicePaid
test("retryable and pending keep provider references", …);
// request stored { a: 1 }; retryable with { b: 2 }, then pending with { c: 3 } → providerRef { a: 1, b: 2, c: 3 }
test("beginVerify restarts the clock", …);                        // redirected with tries 4 → verifying, tries 0, nextReconcileAt null
test("a row from before the upgrade is listed without a data migration", …);
// nextReconcileAt, reconcileTries and redirectedAt null, updatedAt older than reconcileAfterMs → listed;
// createdAt 25 min ago and expiresAt 5 min ago → abandoned does not end it and pastVerifyDeadline is false
test("a rescheduled attempt is not listed before its time", …);
test("a backlog cannot starve attempts inside their window", …);
// 60 attempts past the window and due, 5 inside it, limit 10 → the 5 are in the answer, and so are 5 of the backlog
test("a type with many attempts does not take every slot", …);    // 60 of type mock, 3 of mock-deliver, limit 10 → all 3 are listed
test("each unresolved attempt gets its turn", …);                 // 60 due, limit 10, each listed one recorded retryable: 6 calls list all 60
test("an attempt whose method was deleted is rescheduled, not listed", …); // nextReconcileAt set; one error log
test("retryable works without adapter transactions", …);          // SQLite, transactions: false: resolves
test("a replayed start moves the window", …);
// redirected 20 min ago, replay gives the stored redirect; 10 min later abandoned does not end it (window counts from the replay)
test("an ended attempt is asked again after a callback, until the answer is final", …);
// for failed, cancelled and expired, each with an authority: not listed, whatever its age. peek changes nothing. beginVerify → status
// unchanged, nextReconcileAt = now + reconcileAfterMs; once due it is listed with its ended status; retryable and pending → later time,
// tries + 1, status unchanged; paid → settled and nextReconcileAt null; failed, cancelled, or retryable with abandoned → null, no event,
// no verification row, not listed again
test("ending an attempt clears its clock", …);                    // rescheduled, then failed / cancelled / expired / paid → nextReconcileAt null
```

- [ ] **Step 2: Run** `$B && $U …/clock.test.mjs && $I …/clock.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `attachAuthority` sets `redirectedAt`. So does `replay` before it gives out the redirect of a `redirected` attempt, with one atomic update on that status; when the attempt moved on, read it again and answer its new status.
  - `beginVerify` calls `watchEnded` for an ended attempt, not with `peek`. Every move to `paid`, `failed`, `cancelled` or `expired` also sets `nextReconcileAt: null`, in the same single update (`updateAttempt`).
  - `rescheduleAttempt` updates through `payload.db.updateOne` with `atomic: true`, never `payload.update`, which would write the whole row over a status that moved meanwhile. It moves `updatedAt`. It does not touch the references: `addProviderRef` in `attempt-api.ts` stores those before anything else, also without transactions. Without `timing` (type not registered) it uses 6 h.
  - `recordVerification`: `retryable` and `pending` reschedule. `abandoned` with `retryable`, `pending` or `failed`: when the window plus margin is over, try one update from `redirected` alone (to `expired`, or to `failed` through `endAttempt`); when it does not win, reschedule. For an ended attempt that is watched, `isSettledAlready` no longer returns early: `retryable` and `pending` without `abandoned` reschedule, `pending` and `retryable` with it, `failed`, `cancelled` and a wrong amount call `unwatchEnded`, and the right amount settles; one that is not watched stays as it is. Log `payment.attempt.expired_unpaid` (info) after a win.
  - `listStuckAttempts`: for `redirected` and `verifying`, due means `nextReconcileAt <= now`, or `nextReconcileAt` null and `updatedAt < now − reconcileAfterMs`. For ended ones it means `nextReconcileAt <= now` only. Two queries per type, each sorted by `updatedAt`: inside window + margin, and past it; ended ones count as past it. Merge each group round robin over the types. The first group gets `limit − ceil(limit / 5)` slots, the second the rest; unused slots go to the other group. `pastVerifyDeadline` is `windowEnd < now`.
- [ ] **Step 4: Follow in old tests.** Tests that backdate `updatedAt` or `createdAt` use `h.age`. `tasks.test.mjs` "listStuckAttempts honours each type's …" keeps its assertions.
- [ ] **Step 5: Run** the new files, `verify`, `tasks`, `worker`, `start` and `e2e` on SQLite, and `$P …/clock.test.mjs …/verify.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(payment)!: end abandoned attempts and retry open ones with a growing delay`, `fix(payment): keep asking about an ended attempt whose payment may be captured`, `fix(payment): keep provider references of unfinished answers`

---

### Task 3: Start and list

**Files:**
- Modify: `src/server/create-server.ts`, `src/contract/index.ts`, `src/core/errors.ts`, `src/adapter/types.ts`, `src/server/runtime.ts` (`ContextInput`), `src/payload/options.ts`, `src/payload/collections/attempts.ts`, `src/payload/attempts/{statuses,attempt-api}.ts`, `src/payload/operations/{start-attempt,fail-attempt,begin-verify,list-stuck-attempts,claim-tasks}.ts`
- Test: `test/integration/{start,start-race,server}.test.mjs`, `test/unit/{status,errors}.test.mjs`; create `test/integration/start-guards.test.mjs`

**Interfaces:**
- Consumes: `windowEnd`, `WINDOW_MARGIN_MS`.
- Produces: column `methodSnapshot.mode` (text, optional, read-only; null means the current mode of the method), and `modeOf(attempt: StoredAttempt, method: { mode: "sandbox" | "live" }): "sandbox" | "live"` in `attempt-api.ts`.
- Produces: `FAILABLE = ["created"]`. `failAttempt` refuses `redirected` with `INVALID_TRANSITION`.
- Produces, contract: `startAttempt` output `ref: z.object({ type: z.string(), id: z.string() }).optional()`, and the error `VERIFICATION_IN_PROGRESS` ("Another payment for this invoice is being verified.", 409) with a Persian message in `core/errors.ts`.
- Produces: plugin option `blockWhileVerifying?: boolean`, default `false`.
- Produces: `AdapterContext.invoice?: { id: string; ref?: { type: string; id: string } }`, set only for `request`. Without `ref` when CMS is older.
- Produces, internal: `failAttempt(attemptId, code): Promise<"failed" | "refused" | "unrecorded">` in the server. `refused` is a `PaymentError` with `INVALID_TRANSITION`; everything else is logged as today.

- [ ] **Step 1: Write the failing tests**

```js
// start-race: two starts with one key, the winner attaches, then the loser's request (a) times out, (b) throws
assert.deepEqual(loser.redirect, winner.redirect);
assert.equal((await getAttempt(attemptId)).status, "redirected"); // no onAttemptFailed; a later callback settles it
// two starts with one key, the loser's request fails while the winner's is still running → both reject, no redirect leaves, status failed
// start: rewrite the redirected half of "failAttempt sets failed with failureCode":
await assert.rejects(fail({ attemptId: redirected.attemptId, code: "GATEWAY_ERROR" }), operationCode("INVALID_TRANSITION"));
// server: after GATEWAY_TIMEOUT the same key rejects with code INVALID_TRANSITION and details.status "failed"; a new key gives a redirect
// server: a replay while the attempt is `redirected` returns the redirect, also after listStuckAttempts and a retryable record
// server: a type without an adapter → available false, one warn "payment.method.adapter_missing"; card-to-card stays true
// server: request sees ctx.invoice { id, ref: { type: "order", id: "o-1" } }; verify and inquiry see none

// start-guards
test("replaying a created attempt needs its method enabled", …);           // METHOD_UNAVAILABLE; enabled again → works
test("replaying a card-to-card attempt needs its card enabled", …);
// card disabled or removed → METHOD_UNAVAILABLE and no card number in the answer; another card disabled → unchanged
test("blockWhileVerifying refuses a second payment inside the window", …);
// first attempt verifying: new key → VERIFICATION_IN_PROGRESS; first only redirected → allowed; aged past window + 5 min → allowed
// default options → allowed; the first attempt's own callback still settles
test("a mode change does not reach payments already started", …);
// started live, method set to sandbox: replay, beginVerify, listStuckAttempts and claimTasks answer "live"; with the snapshot null, "sandbox"
```

- [ ] **Step 2: Run** `$B && $I …/start-race.test.mjs …/start-guards.test.mjs …/server.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** On `refused`, `requestRedirect` calls `attachedRedirect` and returns it with the existing `payment.attempt.start_raced` log; without a stored redirect it throws the original error. The guard is in `assertPaymentPathOpen(req, invoice, options)`. The enabled checks run in `replay` for `created` only: a customer already at the provider keeps the redirect. Compare the snapshotted card by number. `createAttempt` stores the mode; the four readers use `modeOf`; a task whose method was deleted keeps the mode of its attempt. Correct the comments of `failAttempt` and `status.test.mjs`.
- [ ] **Step 4: Run** the same files plus `start`, `e2e` and the unit tests, and `$P …/start-race.test.mjs …/start-guards.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment)!: keep the winner's payment when a concurrent start fails`, `fix(payment): refuse a repeated start on a disabled method or card`, `fix(payment): verify a payment in the mode it started in`, `feat(payment): block a second payment during a verify, and give adapters the invoice reference`

---

### Task 4: Callback, CMS deadlines and safe reports

**Files:**
- Create: `src/server/report.ts`, `src/server/callback-body.ts`, `test/unit/{report,server-options}.test.mjs`, `test/integration/callback.test.mjs`
- Modify: `src/server/{runtime,callback,create-server,worker}.ts`, `src/adapter/{types,define}.ts`, `src/core/errors.ts`, `src/contract/index.ts`, `src/payload/operations/{record-verification,begin-verify}.ts`, `src/payload/settle/settle.ts`
- Test: `test/integration/{server,e2e}.test.mjs`

**Interfaces:**
- Produces: server option `cmsTimeoutMs?: number`, default 10 000. Code `CMS_TIMEOUT` ("CMS did not answer in time.", 504) with a Persian message.
- Produces: `ServerRuntime.callCms<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T>`, from `createCmsCaller(toPaymentError, { timeoutMs, onTimeout })`, and `ServerRuntime.cmsTimeoutMs`. All callers use `runtime.callCms((signal) => runtime.cms.x(input, { signal }))`; the module-level `callCms` goes away.
- Produces: descriptor option `callbackAuthority?: "required" | "none"`, default `"required"`.
- Produces: `readCallbackRequest(request: Request, signal: AbortSignal): Promise<Request>` and `MAX_CALLBACK_BODY_BYTES = 65_536`. Too large throws `CallbackBodyTooLargeError` (`code: "CALLBACK_BODY_TOO_LARGE"`).
- Produces, `report.ts`:

```ts
/** The answer as `recordVerification` takes it, or undefined when it has no usable status. */
export function safeReport(adapter: PaymentAdapter, answer: unknown, log: Logger, fields: Record<string, unknown>): VerifyReport | undefined;
export function safeTaskResult(adapter: PaymentAdapter, answer: unknown, log: Logger, fields: Record<string, unknown>): (Omit<TaskResult, "providerData"> & { providerData?: unknown }) | undefined;
```

- Produces, contract: `recordVerification` input `callbackRef: ProviderRefSchema.optional()`, the references of the callback request. CMS adds only those that the attempt lacks. An older CMS ignores the field.
- Produces, contract: `late: z.boolean().optional()` in the output of `recordVerification` and in the `final` state of `beginVerify`. Set to `true` only for a `paid` attempt that is not the `paidAttempt` of its invoice. Internally `SettleResult` gets `late`.

- [ ] **Step 1: Write the failing tests**

```js
// server-options: adapterTimeoutMs, eligibilityTimeoutMs, cmsTimeoutMs of NaN, 0, -1, Infinity, 2 ** 31 → RangeError naming the option
// credentialsTtlMs 0 stays valid (no cache); NaN is refused by the opener as today
// invalid callbackUrl or resultUrl → TypeError; an adapter type given twice → Error

// report
// refNumber 123 → "123"; cardMasked null and failureCode {} → left out; providerRef "x" or [] → left out
// redact throws, or returns a cycle or a BigInt → no providerData, status and amount stay; one error "payment.provider.result_invalid"
//   with the field names and no value
// status "ok", null or undefined as answer → undefined
// paid without verifiedAmount, or with { amount: "5", unit: "IRR" } or { amount: 1.5, … } → { status: "retryable", failureCode: "VERIFIED_AMOUNT_MISSING" }

// callback, against real Payload
test("a callback without an authority changes nothing", …);
// Location status=pending; attempt still redirected; verify not called; beginVerify called only with peek; one warn "payment.callback.authority_missing"
test("a descriptor can declare that its provider sends no authority", …); // callbackAuthority "none" → paid; callback providerRef is not stored
test("callback references survive a verify that does not finish", …);
// request stored { type: 1 }; callback { type: 9, tracking: "t" } with the right authority; verify throws, times out, or answers pending →
// attempt.providerRef { type: 1, tracking: "t" }, and the worker's inquiry gets it. Wrong or missing authority → nothing stored
test("a parser that never answers ends at the deadline", …);     // status=pending, nothing changed
test("a body over 64 KiB is refused", …);
// by content-length without reading, and by counting a chunked body: status=error, parseCallback not called, the stream is cancelled
// 65_536 bytes arrive whole, with method and content type
test("a late success says so", …);
// invoice cancelled, expired, or paid by another attempt: status=paid&late=1, and again for a repeated callback; a normal payment has no `late`
test("a CMS that does not answer after a confirmed payment gives pending", …);
// recordVerification hangs, cmsTimeoutMs 50: status=pending within 1 s; beginVerify hanging → pending as well, never error; the call's signal aborted
test("an invalid answer of the provider is recorded without the bad field", …); // cardMasked null, refNumber 5 → invoice paid, refNumber "5"
```

- [ ] **Step 2: Run** `$B && $U …/report.test.mjs …/server-options.test.mjs && $I …/callback.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Load the logger skill. In `beginVerify` of `callback.ts`, `CMS_TIMEOUT` is not a refusal: only other `PaymentError`s become `CallbackRefused`. `isTimeout` stays about providers.
  - `parseCallback` gets the request of `readCallbackRequest`, both inside `withDeadline(adapterTimeoutMs)`. A GET or an empty body passes unchanged. A timeout answers `pending`; any other parse failure answers `error` as today.
  - A missing authority answers `pending` before the second `beginVerify`, unless the descriptor says `"none"`.
  - Callback references: only when the authority was present and matched, only keys that the attempt does not have when CMS writes them, under the references of the answer (`callbackRef`).
  - `safeReport` replaces `toReport` and `lacksVerifiedAmount`; `undefined` counts as a thrown answer. `providerData` that `JSON.stringify` refuses is left out. The worker uses the new functions in place of the old ones, with no other change here.
  - Also check in `createPaymentServer` with one local helper that a timer can hold the three deadlines.
- [ ] **Step 4: Run** the same, `server`, `e2e`, `worker` and `verify`, and `$P …/callback.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment)!: change nothing for a callback without an authority`, `fix(payment): bound the callback body, the parser and each CMS call`, `fix(payment): record a provider answer without its invalid fields`, `feat(payment): mark a late success on the result URL`

---

### Task 5: The worker

**Files:**
- Create: `src/server/reconcile.ts`, `src/server/tasks.ts`, `test/unit/worker-options.test.mjs`, `test/integration/worker-lanes.test.mjs`
- Modify: `src/server/{worker,index,runtime}.ts`
- Test: `test/integration/{worker,e2e}.test.mjs`

**Interfaces:**
- Consumes: `runtime.callCms`, `safeReport`, `safeTaskResult`, contract input `abandoned`.
- Produces, exported from `./server` and declared in payment itself:

```ts
export type WorkerOptions = { intervalMs?: number; leaseMs?: number; runPass?: (pass: () => Promise<void>) => Promise<void> };
export type PaymentWorkerStopOptions = { timeoutMs?: number; signal?: AbortSignal };
export type PaymentWorkerStatus = {
  state: "idle" | "started" | "stopping" | "stopped";
  runningSince: string | null;
  lastPass: { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean } | null;
};
export type PaymentWorker = { start(): void; stop(options?: PaymentWorkerStopOptions): Promise<void>; tick(): Promise<void>; status(): PaymentWorkerStatus };
```

- Produces, internal: `reconcilePass(runtime, { shouldStop, signal }): Promise<PassSummary>` and `taskPass(runtime, leaseMs, shouldStop): Promise<PassSummary>` with `PassSummary = { counts: Record<string, number>; full: boolean; stored: number }`. Constants `PROVIDER_LANES = 5`, `MAX_TIMEOUTS = 3`.
- Values: default interval `min(2147483647, max(30_000, smallest reconcileAfterMs))`. Default lease `max(120_000, 2 × (adapterTimeoutMs + cmsTimeoutMs))`. `leaseMs` must be a safe integer above `adapterTimeoutMs + cmsTimeoutMs`, else `RangeError` when the worker is created; otherwise no task of a batch could ever start in time.

- [ ] **Step 1: Write the failing tests**

```js
// worker-options: intervalMs NaN, 0, -1, 2 ** 31 → RangeError; leaseMs NaN, 0, 1.5, adapterTimeoutMs + cmsTimeoutMs → RangeError
// an adapter with reconcileAfterMs of 30 days → worker() works; status() is { state: "idle", runningSince: null, lastPass: null }

// worker: rewrite "a redirected attempt goes through beginVerify, then inquiry, and is paid": paid, and beginVerify is not called
test("asking the provider leaves the customer's payment open", …);   // inquiry pending → still redirected; start with the same key returns the redirect
test("pending past the window ends an attempt that nobody returned from", …);
// aged 26 min: one tick → expired. Inquiry answers retryable, throws or times out → not ended. `verifying` aged 10 days and pending → not ended
test("an adapter without inquiry does not fail an attempt whose callback just arrived", …);
// listStuckAttempts returns it as redirected, a callback moves it to verifying, then the worker reports → status verifying, no onAttemptFailed
test("a refund is not sent again when redact throws", …);            // cancel succeeded, redact throws: one provider call, task succeeded, refund succeeded
test("a payment confirmed after its attempt ended is recorded when CMS is back", …);
// expired attempt, callback verify answers paid, recordVerification fails once → status=pending; h.setColumns moves nextReconcileAt back;
// one tick → attempt paid, one onInvoicePaid. The same when the verify times out. With and without inquiry
test("parallel tick calls share one pass", …);             // five tick() during a pass → one more pass, all five resolve
test("an attempt that CMS refuses to record gives up its slot", …);  // recordVerification fails for one id → a best-effort retryable record follows

// worker-lanes, fake CMS object with counters
test("a hung provider does not delay another provider or the tasks", …);
// 49 attempts of `slow` (adapterTimeoutMs 200), 1 of `fast`, 1 task: `fast` recorded and the task reported in under 150 ms;
// at most 7 calls to `slow`; all 49 recorded retryable
test("a provider that answers again resets the count of timeouts", …);
test("at most five calls per provider run at once", …);
test("open attempts give one error line per pass", …);
// rewrite the 24 h test: 30 attempts → one "payment.attempt.unresolved" with count 30 and 20 attempt ids; none while the attempts are younger
test("a task does not start when its lease could run out first", …);
// leaseMs 1000, adapterTimeoutMs 300, cmsTimeoutMs 100, a CMS that returns 4 tasks whatever the limit, 290 ms each, reports of 90 ms:
// no call starts later than 600 ms after the claim request; with the defaults claimTasks gets { limit: 3, leaseMs: 120000 }
test("a full batch that stored something is followed at once", …);   // 120 attempts, all paid: 3 passes without waiting; all pending → one pass
test("a mismatch found in a pass is cancelled in the same tick", …); // worker.test "a BNPL amount mismatch …" stays green
test("stop with a limit cuts off an inquiry but not a refund", …);
// hung inquiry, stop({ timeoutMs: 50 }) → resolves in under 500 ms, its signal is aborted, nothing recorded, no error line about it
// hung cancel: its signal is not aborted by stop; hung CMS call → tick settles after cmsTimeoutMs
test("status shows a failed pass", …);                               // listStuckAttempts rejects → lastPass.outcome "failure"; next pass "success"
```

- [ ] **Step 2: Run** `$B && $U …/worker-options.test.mjs && $I …/worker-lanes.test.mjs …/worker.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Reconcile: group by `methodType`; the groups run in parallel, each with up to 5 attempts at once. After 3 timeouts in a row, the rest of the group is recorded `retryable` without a call. CMS timeouts do not count.
  - With `inquiry`: ask, then record. An answer of exactly `pending` is sent as `{ status: "retryable", failureCode, providerRef }` with `abandoned: true`; CMS decides. Without `inquiry`: a `redirected` attempt past its window is reported `failed`, `VERIFY_WINDOW_MISSED`, `abandoned: true`, without `beginVerify`; log `verify_window_missed` only when CMS answers `failed`. Inside its window it keeps `beginVerify` before `verify`: a verify that succeeded but was not recorded must not look like an abandoned one. An ended attempt from the list is asked in the same way, without `beginVerify`; `failed` and `cancelled` are final for it.
  - Inquiries get the signal of the pass (`withDeadline(…, { signal })`); a cut-off one counts as `abandoned` and records nothing. `verify` and tasks do not get it.
  - Tasks: take the local time before `claimTasks`; skip a task when the time since then plus `adapterTimeoutMs + cmsTimeoutMs` is more than `leaseMs`, so its report arrives inside the lease. `taskBatch` becomes `min(20, max(1, floor(leaseMs / (adapterTimeoutMs + cmsTimeoutMs)) − 1))`, so a skip needs a slow claim and does not use up the claims of Task 7. Call `safeTaskResult` after the `try` of the provider call.
  - Pass: `reconcile` and `tasks` in parallel, then one more task pass when reconcile stored something and the worker is not stopping. `more` is true when a list or claim was full and at least one item reached a stored final result. `job` returns its outcome; one failed job makes the pass a `failure`.
  - Loop options: `slowAfterMs: leaseMs`, `runPass`, events `payment.worker.{started,stopped,failed,slow,stop_timed_out}`.
- [ ] **Step 4: Run** the same and `e2e`, then `$P …/worker.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment)!: ask the provider without moving the customer's attempt`, `perf(payment): reconcile providers side by side`, `fix(payment): keep tasks inside their lease and never repeat a finished one`, `feat(payment): worker status and stop with a limit`

---

### Task 6: Events, mismatches and plugin options

**Files:**
- Modify: `src/payload/operations/record-verification.ts`, `src/payload/settle/settle.ts`, `src/payload/events/{events,jobs}.ts`, `src/payload/collections/events.ts`, `src/payload/card-to-card/jobs.ts`, `src/payload/{options,plugin,index}.ts`
- Test: `test/integration/{verify,events,plugin}.test.mjs`; create `test/integration/mismatch-race.test.mjs`

**Interfaces:**
- Produces: `onAttemptFailed` payload for `AMOUNT_MISMATCH` gets `expectedAmount: Money`, `verifiedAmount: Money | null` and `cancelQueued: boolean`. `onInvoicePaidLate` payload gets `cancelQueued: boolean`.
- Produces: column `nextDispatchAt` (date, `index: true`) on `payment-events`. Null means the old rule (`updatedAt` older than 60 s).
- Produces, from `./payload`: `REDISPATCH_TASK_SLUG`, `REVIEW_OVERDUE_TASK_SLUG`.
- Produces, plugin options:

```ts
schedules?: { redispatchEvents?: ScheduleConfig[]; reviewOverdue?: ScheduleConfig[] }; // set as `schedule` of the two tasks; default none
onSettled?: (event: CMSOperationSettledEvent) => void | Promise<void>;                  // both passed to createPayloadEndpoints
logFailures?: boolean;
```

- [ ] **Step 1: Write the failing tests**

```js
test("a wrong amount on an ended attempt reaches the host once", …);
// for failed, cancelled and expired: record paid with 999_999 twice → one more onAttemptFailed { failureCode: "AMOUNT_MISMATCH",
// expectedAmount: 1_000_000 IRR, verifiedAmount: 999_999 IRR }, one failed verification row, status unchanged, failureCode AMOUNT_MISMATCH;
// then the right amount → paid
// a live attempt: one event with the same two amounts, as before
// mismatch-race: 5 rounds of two concurrent wrong-amount reports on one ended attempt → one event, one row, at most one cancel task
// paid late: cancelQueued true for the BNPL type with exactly one cancel task, false for mock

test("a slow handler does not hold the answer", …);
// handler of 5 s → recordVerification resolves in under 4 s, dispatchedAt null, one warn "payment.event.dispatch_slow"; after 6 s dispatchedAt is set
test("a rejection without a value is a failure", …);              // Promise.reject() and `throw undefined` → tries 1, lastError "undefined", not dispatched
test("a failing event waits longer each time", …);
// after failure n: nextDispatchAt − now is min(60 s × 2^(n−1), 1 h) ± 5 s; the job skips it before that and tries it after;
// "payment.event.dispatch_failed" is a warn, and an error only at try 10; it is still tried at 11
// a row with nextDispatchAt null and updatedAt 2 min old is dispatched. Rewrite "events that keep failing back off …" to the new column

// plugin: schedules reach config.jobs.tasks; without the option the tasks have no `schedule`; the two slugs keep their values
// onSettled sees a 200 and a 401; logFailures: false without onSettled → TypeError "logFailures: false requires onSettled."
```

- [ ] **Step 2: Run** `$B && $I …/mismatch-race.test.mjs …/verify.test.mjs …/events.test.mjs …/plugin.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** For an ended attempt, claim the report with one atomic `updateOne`: status is the one just read, and `failureCode` `not_equals` `AMOUNT_MISMATCH`; it sets only `failureCode`. Write the row, the event and the cancel task only after a win. Race the inline dispatch in `writeEvent` against 3 000 ms with a timer that is cleared; the handler goes on, and nothing is written at the limit. Track failure with a boolean. The job filter uses `nextDispatchAt`; its doc comment becomes true.
- [ ] **Step 4: Run** the same, `e2e` and `card-to-card`, and `$P …/mismatch-race.test.mjs …/events.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment): report a wrong amount on an ended attempt once`, `fix(payment): dispatch events with a limit, a backoff and no silent failure`, `feat(payment): task slugs, schedules and an operation observer`

---

### Task 7: Provider tasks and delivery

**Files:**
- Modify: `src/payload/collections/tasks.ts`, `src/payload/tasks/queue.ts`, `src/payload/operations/{claim-tasks,report-task}.ts`, `src/payload/admin/retry-task.ts`, `src/payload/invoices/invoice-api.ts`, `src/payload/refunds/refund-api.ts`, `src/contract/index.ts`, `src/adapter/types.ts`, `src/server/tasks.ts`
- Test: `test/integration/{tasks,worker}.test.mjs`; create `test/integration/task-claims.test.mjs`

**Interfaces:**
- Produces: columns `claims` and `polls` (number, default 0, null counts as 0) on `payment-tasks`. Constants `MAX_UNREPORTED_CLAIMS = 20`, `MAX_TASK_DELAY_MS = 6 h`, `PENDING_ALERT_MS = 3 days`.
- Rule: a `retry` report fails the task at `MAX_TASK_TRIES` only while `polls` is 0. After that it is queued again with `min(2^tries × 30 s, 6 h)`.
- Rule: 20 claims without a report fail a task only while the provider has not accepted it. After that the outcome is unknown, so it is queued again in 6 h with the error line `payment.task.report_missing`, and its refund keeps its amount.
- Produces, contract: `claimTasks` output `previousResult: z.unknown().optional()`; the comment of `reportTask` says that `outcome: "retry"` with `error: "PENDING"` means "accepted, not final".
- Produces: `AdapterContext.previous?: { refNumber?: string; failureCode?: string; providerData?: unknown }`, for tasks only: the last `pending` answer, `providerData` as `redact` left it.

- [ ] **Step 1: Write the failing tests**

```js
test("a pending task is polled for as long as the provider needs", …);
// 12 reports { outcome: "retry", error: "PENDING", result: { refNumber: "R1" } }: tries 0, status queued, result stored,
// runAfter − now 60 s, 120 s, 240 s … capped at 6 h (± 5 s); the refund stays queued and holds its amount; then succeeded → invoice refunded
// a retry with GATEWAY_TIMEOUT between two polls raises tries and keeps the stored result; ten of them after one PENDING → still queued,
//   the refund still holds its amount; without a PENDING the fifth one fails the task as before; outcome "failed" ends it at once
// a task created 4 days ago and still pending → one error "payment.task.pending_long" per report, and it is not failed
// the next claim has previousResult { refNumber: "R1" }; the adapter's cancel sees ctx.previous.refNumber "R1"
test("a task whose result never arrives fails after 20 claims", …);
// 20 claims, each lease expired without a report: the 21st call returns no such task; status failed, lastError "REPORT_MISSING",
// refund failed, one onTaskFailed; two concurrent claims at that point write one event; admin retry → claims, polls and tries 0
// a report of any outcome sets claims to 0; two concurrent claims of 10 tasks return each task once
test("a cancelled purchase is not delivered", …);
// delivery queued with a deliver task not yet claimed, then the cancel succeeds → that task is "failed" with lastError "PURCHASE_CANCELLED",
//   claimTasks does not return it, no onTaskFailed, admin retry → INVALID_TRANSITION
// full provider refund succeeded: delivery "not-required", markDelivered → DELIVERY_NOT_PENDING, no deliver task
// a cancel task of another, late attempt leaves the delivery alone; fully refunded by hand → markDelivered still queues; partly refunded → queues
```

- [ ] **Step 2: Run** `$B && $I …/task-claims.test.mjs …/tasks.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Claim with `claimLeases(req, TASKS_SLUG, rows, now, leaseCutoff, { counter: "claims" })`, one call for all rows below the cap. Rows at the cap have their own query, and each call ends one of them: `claimLeases` with the counter, so that a report after the read keeps the task, then `endLease` to `failed` and `onTaskFailed` in one transaction. `onSucceeded` of a `cancel` whose attempt is the invoice's `paidAttempt` moves `delivery_status` from `pending`, `queued` or `failed` to `not-required`, and the `queued` `deliver` tasks of that attempt to `failed`. In `onFailed` and the success of `deliver`, the existing `claimField` from `queued` then does nothing, which is right. Keep `MAX_TASK_TRIES`.
- [ ] **Step 4: Run** the same, `refunds`, `worker` and `worker-lanes`, and `$P …/task-claims.test.mjs …/tasks.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment): poll an accepted provider task until it is final`, `fix(payment): fail a task whose result never arrives`, `fix(payment): do not deliver a cancelled purchase`

---

### Task 8: Refunds and the admin panel

**Files:**
- Create: `src/payload/client/run-action.ts`, `test/unit/run-action.test.mjs`, `test/integration/refund-race.test.mjs`
- Modify: `src/payload/refunds/refund-api.ts`, `src/payload/collections/refunds.ts`, `src/payload/admin-endpoints.ts`, `src/payload/client/{actions.tsx,helpers.ts}`, `src/core/errors.ts`, `src/contract/index.ts` (`errorDefinitions` only)
- Test: `test/integration/refunds.test.mjs`, `test/unit/admin-config.test.mjs`

**Interfaces:**
- Produces: code `REFUND_IN_PROGRESS` ("Another provider refund of this invoice is in progress.", 409), with a Persian message and a text in `adminErrorMessage`.
- Produces: `RefundInput.idempotencyKey?: string`; refund endpoint body `idempotencyKey` optional, 1 to 200 characters. Column `idempotencyScope` (text, `unique: true`, hidden, read-only) on `payment-refunds` with `<invoiceId>:<key>`, null without a key.
- Produces, client: `newIdempotencyKey(): string` in `helpers.ts`, 32 hex characters from `crypto.getRandomValues`, because `randomUUID` needs a secure context. And:

```ts
export function runAdminAction(options: {
  send: () => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
  setPending: (pending: boolean) => void;
  succeed: () => void;                 // toast and reload
  fail: (message: string) => void;
}): Promise<void>;
```

- [ ] **Step 1: Write the failing tests**

```js
test("the same refund request twice is one refund", …);
// manual and provider: same key and body → same refundId, one row, one task, refundedAmount once; no key → two refunds, as before
// same key with another amount, reason, mode or items → IDEMPOTENCY_CONFLICT; the same key on another invoice → its own refund
test("one provider refund at a time", …);
// partial refund 1 queued and backed off: refund 2 in provider mode → REFUND_IN_PROGRESS and no row; manual → allowed;
// refund 1 done → refund 2 works with the total after refund 1. Retry of a failed refund while another is queued → REFUND_IN_PROGRESS;
// retry of the only one → works
test("repeated item ids refuse a partial provider refund", …);
// a, a, b: partial → REFUND_NOT_SUPPORTED, details.reason "repeated-item-ids"; full cancel and manual refund still work
// refund of a cancelled or expired invoice that was paid late → INVALID_TRANSITION, nothing written
// refund-race, 5 rounds: two refunds of 60 on 100 → one succeeds, one REFUND_EXCEEDS_PAID; two of 40 → refundedAmount 80;
// two with one key → one row, both answers have its id; two provider refunds → one REFUND_IN_PROGRESS

// run-action: ok → succeed once, setPending(true) and never false; a refusal, a non-JSON body or a rejected send → fail once, then setPending(false);
// succeed that throws → fail and setPending(false)
// newIdempotencyKey matches /^[0-9a-f]{32}$/, differs per call and works without crypto.randomUUID; buildRefundBody carries the key
```

- [ ] **Step 2: Run** `$B && $U …/run-action.test.mjs …/admin-config.test.mjs && $I …/refunds.test.mjs …/refund-race.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Under the invoice hold: look for the scope first, compare mode, base amount, reason and items, then check for another `queued` provider refund, then plan. `requeueProviderRefund` makes the same check without the refund itself. The hold serializes the callers; the unique index is the last guard. A repeat answers the refund as it stands now, also when it has failed since, and logs `payment.refund.repeated`. `RefundAction` keeps one key in state from opening the form until the page reloads, also when a field changes: after a lost answer the first request may be on record, and a corrected form with a new key would refund twice. With the same key it is `IDEMPOTENCY_CONFLICT`. A refused request stores nothing, so its key stays free. `useAdminAction` calls `runAdminAction`.
- [ ] **Step 4: Run** the same and `$P …/refund-race.test.mjs …/refunds.test.mjs`. On SQLite the race file needs transactions, because a hold without them is refused; when a round fails with `SQLITE_BUSY`, assert only the stored state there. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment): record a repeated refund request once`, `fix(payment): allow one provider refund at a time`, `fix(payment): keep the admin action disabled until the page has reloaded`

---

### Task 9: Invoices, receipts and smaller writes

**Files:**
- Create: `src/payload/db/{move-row,ids}.ts`, `test/integration/{writes,receipts,invoice-race}.test.mjs`
- Modify: `src/payload/invoices/invoice-api.ts`, `src/payload/settle/settle.ts`, `src/payload/refunds/refund-api.ts`, `src/payload/operations/{report-task,start-attempt,submit-card-to-card,withdraw-card-to-card}.ts`, `src/payload/card-to-card/{review,receipt-access}.ts`, `src/payload/plugin.ts`, `src/payload/collections/{invoices,attempts,verifications,refunds,tasks,events}.ts`
- Test: `test/integration/{invoice,card-to-card,plugin}.test.mjs`

**Interfaces:**
- Produces:

```ts
// ids.ts: `customIDType ?? db.defaultIDType` of the collection; a text that is no number stays as it is, so Payload names the field
export function storedIdOf(req: PayloadRequest, collection: string, id: string | number): string | number;
// move-row.ts: `transition` as one conditional update that writes only the columns in `data`. The result has no array rows
export function moveRow<S extends string, TDoc = Record<string, unknown>>(
  req: PayloadRequest, collection: string, id: string | number, from: S | readonly S[], data: { status: S } & Record<string, unknown>,
): Promise<TDoc | null>;
```

- Produces: `CreateInvoiceInput.owner: string | number`. `cancelInvoice` also cancels the `created` card-to-card attempts of the invoice.

- [ ] **Step 1: Write the failing tests**

```js
// invoice: createInvoice with String(owner.id) and with owner.id → both stored; owners with a custom text id → stored as text;
// "abc" on numeric ids → ValidationError that names Owner
test("cancelInvoice ends card-to-card attempts that were not submitted", …);
// created → cancelled; a gateway attempt that is redirected stays, and its late payment is recorded; submit afterwards → INVALID_TRANSITION
// a failure inside the host's transaction rolls both back
// card-to-card: submit and cancelInvoice at once, 5 rounds → either awaiting-review with a review invoice, or both cancelled; no deadlock

// receipts: receiptUploadCollection that is not in the config → buildConfig throws TypeError
//   'paymentPlugin: receiptUploadCollection "receipts" is not a collection. Add it before paymentPlugin.'; added by a plugin before → guarded
// receipts with their own text id on a numeric database → submit works and the claim is stored

// writes: count statements through a drizzle logger (SQLite) for an invoice of 50 items
// paid, refunded, delivered and approved: no statement writes or deletes payment_invoices_items, the items stay equal
// one gateway payment runs no statement on payload_locked_documents
// lockDocuments is false on the six collections and not on payment-methods
// a host that adds an afterChange hook to payment-invoices still gets it for "paid"
// SQLite with transactions: false, a gateway payment recorded just after the write that moves the invoice for a submit
//   (open → awaiting-review), a withdraw or a reject (awaiting-review → open): the invoice stays paid, also with a host hook
```

- [ ] **Step 2: Run** `$B && $I …/writes.test.mjs …/receipts.test.mjs …/invoice.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `moveRow` (and `endRowLease` for tasks, and `markDelivered`) falls back to the two writes of `transition` when the built collection has a `beforeValidate`, `beforeChange`, `afterChange`, `beforeOperation` or `afterOperation` hook and the request has an open transaction, so a hook of the host still runs. Without a transaction it always makes the one update: the second write of `transition` would put a paid invoice back to `awaiting-review` or `open`. Use it for invoices and refunds, and the lease of tasks with the same rule; attempts use `updateAttempt` (see Decisions). Read the invoice again where its items are needed. `approveCardToCard` holds the invoice with `holdRow`. `cancelInvoice` moves the invoice first, then its attempts, in one `withTransaction`: `submitCardToCard` takes the rows in the same order.
- [ ] **Step 4: Run** the same, `card-to-card`, `refunds`, `tasks`, `verify`, `plugin`, and `$P` for `writes` (skip only the SQLite statement counter there by using the Postgres logger), `receipts`, `invoice`, `card-to-card`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payment): take the owner id as a string or a number`, `fix(payment): end open card-to-card attempts with their invoice`, `fix(payment)!: refuse a receipt collection that does not exist`, `perf(payment)!: write only changed columns and skip document locks`

---

### Task 10: The adapter contract suite

**Files:**
- Modify: `src/testing/index.ts`
- Test: `test/unit/mock-contract.test.mjs`

**Interfaces:** `runAdapterContract` keeps its signature. More adapters can fail it.

- [ ] **Step 1: Write the failing tests** (collect the runner's tests with a fake `t`, as the file does)

```js
// a redact that leaves a PEM secret with line breaks in a string, in a nested array, or as an object key → the redact test fails;
//   a masked one passes; the failure text does not hold the secret
// expectError { code: "INVALID_CREDENTIALS" } passes for any Error with that `code`, and for a PaymentError; an Error without it fails
// verify or inquiry that answers cardMasked null, refNumber 5, providerRef [] or status "ok" → fails with the field name and not the value
// a missing verifiedAmount fails as before; the mock adapter passes the whole suite
```

- [ ] **Step 2: Run** `$B && $U …/mock-contract.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Compare each secret with every string of the redacted value, keys included, and with its JSON as today. Parse the answers of `verify` and `inquiry` with `VerifyReportSchema`; report only paths and codes of the issues.
- [ ] **Step 4: Run** the same. Expected: PASS. **Step 5: Commit** `fix(payment)!: check secrets, error codes and answer shapes in the adapter suite`

---

### Task 11: Races, old and new versions together, and Bun

**Files:**
- Create: `test/integration/{settle-race,locks}.test.mjs`, `test/integration/old-contract.mjs`, `test/integration/mixed-versions.test.mjs`, `test/process/server.mjs`, `test/unit/server-process.test.mjs`
- Modify `src` only for a defect that these tests find, with the failing test in the same commit

**Interfaces:**
- `old-contract.mjs`: the operations contract of commit `5c0ca41`, copied without a change of meaning. `oldClient(payload, serviceToken)` calls the new CMS through it. `throughOldContract(cms)` wraps a client so that each input and output is parsed by the old schemas.

- [ ] **Step 1: Write the tests.** Each race runs 5 rounds. After each round, for any order: at most one `succeeded` verification per authority, one `onInvoicePaid` or `onInvoicePaidLate` per captured payment, and a provider success always ends as a `paid` attempt.

```js
// settle-race
// callback paid against worker paid (one attempt)          → one verification, one onInvoicePaid
// callback paid against abandoned retryable, aged 26 min   → paid
// each of these also on SQLite with transactions: false
// replayed start against abandoned, aged 26 min            → redirected with a redirect, or expired and no redirect
// beginVerify against abandoned, aged 26 min               → `verifying`, or `expired` and then paid by the verify that follows
// paid against failed; paid against cancelled              → paid
// two attempts of one invoice paid at once                 → one invoice paid, one paid late
// approve against a gateway payment                        → one onInvoicePaid, the other late or refused
// attachAuthority against expiry of a created attempt      → redirected or expired, never a redirect on an expired one
// two retryable reports with other references              → both keys stored (Postgres)

// locks, Postgres only; on SQLite the file has one test that states why it does not apply
// a transaction holds the attempt row for 300 ms: a second paid report waits, then answers paid
// a unique violation on successKey aborts the transaction: the call answers the stored result and the next query on the pool works
// record and approve take the attempt before the invoice: 20 mixed calls end without "deadlock detected"

// mixed-versions
// old client, new CMS: start, attach, begin, record paid; retryable from an old worker is rescheduled; a pending task is polled; a discount
//   makes the old client reject the list, so the test pins the rule "both sides first, then the discount"
// new server and worker with throughOldContract(client): start, callback paid, callback without `late`, retryable, abandoned dropped → the
//   attempt stays open; a pending task report arrives as a retry; every payment is recorded once
```

- [ ] **Step 2: Write the process test.** `test/process/server.mjs` builds `createPaymentServer` from `dist` with a CMS object in memory and an HTTP server of the runtime (`Bun.serve` or `node:http`). It runs a start, a callback over HTTP, a refused large body, a worker with a hung inquiry, `status()`, then `stop({ timeoutMs: 100 })`, and prints JSON. `server-process.test.mjs` runs it with Node and with Bun, skipping Bun only when it is not installed, as `packages/plugin-kit/test/unit/worker-context.test.mjs` does, and asserts:

```js
assert.equal(code, 0); // the process ends by itself, in under 10 s
assert.deepEqual(result, { start: "redirect", callback: "paid", large: "error", state: "stopped", secondPaymentCalls: 0 });
```

- [ ] **Step 3: Run** `$B && $U …/server-process.test.mjs`, `$I` for the four integration files, then `$P` for the same. Expected: PASS. A failure is a defect: fix it with superpowers:systematic-debugging; never loosen a test.
- [ ] **Step 4: Run the whole unit once,** in parts: the unit tests, then the integration files in groups of five on SQLite, then on Postgres. Expected: PASS. Then measure the line coverage of `src` with `node --test --experimental-test-coverage --enable-source-maps` over the unit files and the SQLite files, in the same groups. Expected: at least 90 %, or a list of the lines that a test cannot reach.
- [ ] **Step 5: Commit** `test(payment): prove the races, mixed versions and Bun`

---

### Task 12: Documentation, skills and changesets

**Files:**
- Modify: `packages/payment/README.md`, `docs/packages/payment.md`, `apps/docs/src/content/docs/packages/payment/{index,guides,api,optimization,agents}.mdx`, `apps/docs/examples/payment.ts`, `skills/payment/{adapter,api,cms}/**`; `docs/packages/OVERVIEW.md` and `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` only where they describe payment wrongly
- Create: `.changeset/payment-contract.md`, `.changeset/payment-reconcile.md`, `.changeset/payment-cms-schema.md`, `.changeset/payment-refunds-tasks.md`, `.changeset/payment-worker.md`; each `"@nexload-sdk/payment": minor` and no other package

- [ ] **Step 1: Correct what is now false.** Read each page against `src`. Search for "one summary", "keeps the attempt `verifying`", "beginVerify", "5 tries", "waits 60 s before its next try", "`owner: String(`", "`Nothing recorded; worker asks again later`", "one per pass", "SQLite with transactions off", `basePath: "/api/operations"`. The examples use `baseURL: "https://cms.example/api"` with `basePath: "/operations"`.
- [ ] **Step 2: Add what is new.**
  - Host: the idle timeout of the start and callback routes must be longer than `2 × adapterTimeoutMs + 3 × cmsTimeoutMs`, 60 s by default (Bun: `server.timeout(request, 65)` or `idleTimeout: 65`). Create the payment server at startup, not inside a request. A new idempotency key after `details.status` is `failed`, `cancelled`, `expired` or `rejected`; the same key after a network error, and once more after a refusal without `details.status`. `late=1`: paid, but this invoice did not take the money. A discount.
  - Worker: lanes, `status()` as a degraded signal and not as readiness, `runPass`, the lease rule, and this shutdown:

```ts
// The container is killed 30 s after SIGTERM, so every worker gets the same 20 s, at the same time.
await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 20_000 }), paymentWorker.stop({ timeoutMs: 20_000 })]);
```

  - Adapters: `inquiry` answers `retryable`, not `pending`, while the provider holds money, because `pending` can end an attempt that nobody returned from. `callbackAuthority`; `parseCallback` throws when the provider's id should be there and is not. `ctx.invoice` only for `request`; `ctx.previous`; what the suite checks: each field of a `verify` or `inquiry` answer has the type of `VerifyResult` (a reference number is text, an absent field is left out and not `null`), `redact` leaves no credential value in a string or a key, also one with line breaks, and `expectError` matches the `code` of any `Error`, so a provider code can be asserted.
  - CMS: refunds and card-to-card approval need adapter transactions (`transactionOptions: {}` on SQLite, not `false` on Postgres). Change credentials on a new method while payments are open. Item ids are unique per invoice. The receipt collection comes before `paymentPlugin`. `schedules`, `blockWhileVerifying`, `onSettled`, `logFailures`, the slugs, the event payloads with `cancelQueued` (true on `onInvoicePaidLate` and on `onAttemptFailed` with `AMOUNT_MISMATCH`: the engine cancels, so give no money back, unless `onTaskFailed` with the kind `cancel` comes for that attempt and the check at the provider below shows that the cancel did not take effect), the waits for a handler (3 s for each event in the operation, 30 s in the job, where a longer one counts as a failed try but goes on), `REFUND_IN_PROGRESS` (409, for a new provider refund and for the retry of a failed one; a manual refund is still accepted), the `idempotencyKey` of the refund endpoint (1 to 200 characters, else `INVALID_IDEMPOTENCY_KEY`; the same request answers the first refund as it stands now, also with `status` `failed`; another request is `IDEMPOTENCY_CONFLICT`), a partial provider refund of an invoice that repeats an item id (`REFUND_NOT_SUPPORTED`), the poll and claim limits (a task that the provider accepted never fails by an error, also when the API has lost its adapter or credentials; `payment.task.pending_long` after 3 days; 20 claims without a report fail a task, but one that the provider accepted waits 6 h and logs `payment.task.report_missing`). A cancel of the purchase ends its delivery (`PURCHASE_CANCELLED`), and the right amount withdraws the queued cancel of a wrong one (`PAYMENT_CONFIRMED`), both without `onTaskFailed`; The same tasks also end without `onTaskFailed` when they fail after that. Two error lines ask for a check at the provider whether the paid invoice still has its money: `payment.task.paid_attempt_cancelled` when that cancel succeeded, and `payment.task.cancel_unconfirmed` when it may have been sent and its outcome is unknown. A retry in the panel is a new request to the provider. Always check at the provider before a manual refund after `onTaskFailed`: with `REPORT_MISSING`, `GATEWAY_TIMEOUT`, `GATEWAY_ERROR` or `PENDING` the provider may have done the work, and `error` names only the last try. Then retry the task in the panel or refund by hand, never both. `isAdmin` can use Payload's `defaultAdminPanelUserAccess` when staff have their own collection. An external cron that runs the jobs needs `jobs.access.run` with a secret. Payload limits an upload to 20 MiB per file; set a smaller `upload.limits.fileSize` for receipts.
- [ ] **Step 3: Get the exact schema.** Boot the fixture on Postgres, read `information_schema.columns` and `pg_indexes` for the new columns, and correct the names below if they differ.

| Table | New | Index | Null in old rows means |
| --- | --- | --- | --- |
| `payment_attempts` | `next_reconcile_at timestamp(3) with time zone` | `payment_attempts_next_reconcile_at_idx` | due when `updated_at` is older than `reconcileAfterMs` |
| `payment_attempts` | `reconcile_tries numeric DEFAULT 0`, `redirected_at timestamp(3) with time zone`, `method_snapshot_mode varchar` | – | 0; the window counts from `expires_at`; the current mode of the method |
| `payment_events` | `next_dispatch_at timestamp(3) with time zone` | `payment_events_next_dispatch_at_idx` | due when `updated_at` is older than 60 s |
| `payment_tasks` | `claims numeric DEFAULT 0`, `polls numeric DEFAULT 0` | – | 0 |
| `payment_refunds` | `idempotency_scope varchar` | `payment_refunds_idempotency_scope_idx`, unique | no key |

- [ ] **Step 4: Write the changesets.** Each break has a before and an after. Together they hold:
  - The table above, "no data migration is needed", and the order: run the migration, then start the new CMS; an old CMS works with the new columns.
  - Document locks: the generated migration also drops the columns `payment_{invoices,attempts,verifications,refunds,tasks,events}_id` of `payload_locked_documents_rels`. An old CMS that still runs reads them, so drop them in a second migration after the last old instance has stopped, or stop the old CMS first.
  - Deploy order: any order for payments. Deploy both sides before you save a discount or turn on `blockWhileVerifying`. Abandoned attempts end only when both sides are new. Attempts that an old worker left `verifying` are never ended by the engine; they are asked with a delay that grows to 6 h. A shop that has checked them at the provider can end them by hand, and a later success still settles them:

    ```sql
    UPDATE payment_attempts SET status = 'expired', next_reconcile_at = NULL, updated_at = now()
    WHERE status = 'verifying' AND reconcile_tries >= 10 AND created_at < now() - interval '30 days';
    ```

    State that this is optional, that it stops the asking, and that a payment held at the provider must be settled first.
  - Behaviour, before → after: `failAttempt` on `redirected` (accepted → `INVALID_TRANSITION`); a callback without an authority (verified → `pending`, nothing changed; set `callbackAuthority: "none"`); reconciling (`verifying` → stays `redirected`); an abandoned attempt (open for ever → `expired`, no event); collection hooks of a host on `payment-attempts` (ran for every change → do not run when an attempt moves to `verifying`, `paid`, `failed`, `cancelled` or `expired`, or when its clock or references change; use the events); a mismatch on an ended attempt (a log → `onAttemptFailed` once); an ended attempt with a late callback that got no final answer (forgotten → asked again); a pending task (failed after 5 polls → polled until final, also through errors); an unreported task (for ever → failed after 20 claims, or asked about again every 20 claims once the provider accepted it); a second provider refund (queued → `REFUND_IN_PROGRESS`); a repeated start on a disabled method or card (worked → `METHOD_UNAVAILABLE`); `cancelInvoice` and card-to-card attempts; a missing receipt collection (failed at submit → `TypeError` at build); `leaseMs`, `intervalMs` and timeouts out of range (hot loop or late failure → `RangeError` at creation); no `available` without an adapter; the new checks of the adapter suite.
  - Writes of the engine: hooks that a host adds to `payment-invoices`, `payment-refunds` or `payment-tasks` still run for a move when the adapter has transactions, and do not run without them. Hooks on fields and versions that a host adds there do not see these moves. `createInvoice` takes `owner` as a string or a number, so the guide needs no `String(...)`. A cancelled invoice also ends its card-to-card attempts that were not submitted; a card-to-card start at the same moment checks the invoice again after its insert, so it gives no card.
  - New codes `CMS_TIMEOUT`, `REFUND_IN_PROGRESS` and `VERIFICATION_IN_PROGRESS`: an exhaustive `switch` or `match` over `PaymentErrorCode` needs them.
  - The rows for shutdown, backlog, `tick()`, `intervalMs`, trace id, claims, transactions and failed step from "Handed to other units" in `kit.md`, with the values of payment.
- [ ] **Step 5: Verify.** `pnpm skills:check`, `node scripts/audit-reasoning-skills.mjs`, `$H pnpm test:repo`, `$L`, `$H pnpm --filter docs build`, `pnpm exec changeset status --since=5c0ca41` (this checkout has no `main` branch), then `git checkout -- apps/docs/src/generated apps/docs/public`. Expected: all green, only payment is bumped by the new files, a clean tree.
- [ ] **Step 6: Commit** `docs(payment): describe the next version` and `chore(changeset): describe the breaks and the migration of payment`

---

## For the other units and the consumer

- **Shutdown test of the last wave:** one process with the SMS and the payment worker, both providers hanging, and the `Promise.all` above. This unit proves only its own worker.
- **Migration guide:** the two-step drop of the lock columns, the discount rule, and the three new codes.
- **A consumer of the engine** takes a new key when `details.status` says that the attempt has ended, lets `parseCallback` throw when the provider's id is missing, raises the idle timeout of the two routes, stops its workers in parallel, and can drop its own casts of the owner, its copy of the redispatch slug and its lookup of the mismatch amount.
