# Publish Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the code copied between `@nexload-sdk/payment` and `@nexload-sdk/sms` into one private package, unify the two workers, and expire time-bound SMS before the first publish.

**Architecture:** A new private package `@nexload-sdk/plugin-kit` (never published, a devDependency bundled into consumers exactly like `@nexload-sdk/payload-db`) with two entries: `./api` (no `payload` import, runs on the API server) and `./cms` (Payload side). Package-specific errors are injected as factories, so `PaymentError` and `SmsError` and every public API stay as they are, except the decided worker change. SMS gains a per-template `ttlMs`.

**Tech Stack:** TypeScript ESM, esbuild via `@nexload-sdk/bundler`, Payload 3, `node --test`.

**Spec:** user decisions of 2026-12-14 (recorded here): shared package now, named `@nexload-sdk/plugin-kit`; both workers start only on an explicit `start()`; SMS TTL per template, sensitive templates default 10 minutes, expired → `failed` with `EXPIRED`, tokens cleared. Previous plan: `docs/superpowers/plans/2026-12-14-package-audit-fixes.md` (same Global Constraints).

## Global Constraints

- All Global Constraints of `2026-12-14-package-audit-fixes.md` apply (main branch, explicit-path commits, never stage `docs/prompts/faralist-nexload-adoption.md`, logger not console, docs in the same commit, Co-Authored-By trailer, no new changesets, no history rewriting: no reset/checkout/stash/rebase).
- `plugin-kit` copies `packages/payload-db`'s package shape: `"private": true`, `version 0.0.0`, `esbuild.config.mjs`, eslint and tsconfig setup, README marked internal. `payload` is a peerDependency used only by `./cms`.
- `./api` must not import `payload` (test asserts it on the built file). Built payment and sms files must not import `@nexload-sdk/plugin-kit` (extend each package's `test/unit/internal-deps.test.mjs` regex to cover it).
- Logging inside plugin-kit takes the caller's `Logger`; event names are passed in by the caller so existing event names (`payment.worker.started`, `sms.worker.started`, ...) stay byte-for-byte the same.

## Review Focus

- `stop()` called before `start()` and `start()` called after `stop()` must be harmless (no timer left, no pass).
- A pass that throws must not stop the schedule (next pass still runs).
- `tick()` while a scheduled pass runs must queue behind it, never overlap.
- An adapter that ignores the abort signal must still be rejected at the deadline with the package's own timeout error.
- A TTL-expired sensitive message must have its tokens cleared in the same write that fails it.

---

### Task 7: plugin-kit package and migration of payment and sms

**Files:**
- Create: `packages/plugin-kit/{package.json,esbuild.config.mjs,eslint.config.mjs,tsconfig.json,README.md}`, `packages/plugin-kit/src/api/index.ts`, `packages/plugin-kit/src/cms/index.ts`, `packages/plugin-kit/test/unit/{worker-loop,deadline,cms}.test.mjs`
- Modify: `packages/payment/src/server/{runtime,worker,create-server}.ts`, `packages/payment/src/payload/{access,admin-endpoints}.ts`, `packages/payment/src/payload/operations/report-task.ts`, `packages/sms/src/server/{runtime,worker}.ts`, `packages/sms/src/payload/{access,admin-endpoints}.ts`, `packages/sms/src/payload/operations/report-message.ts`, both `package.json` (devDependency `"@nexload-sdk/plugin-kit": "workspace:*"`), both `test/unit/internal-deps.test.mjs`.

**Interfaces (Produces):**
- `@nexload-sdk/plugin-kit/api`:
  - `createWorkerLoop(options: { intervalMs: number; pass: (shouldStop: () => boolean) => Promise<void>; log: Logger; events: { started: string; stopped: string }; startedFields?: Record<string, unknown>; label: string }): { start(): void; tick(): Promise<void>; stop(): Promise<void> }` — the scheduler both workers have today (serialised passes, `setTimeout` reschedule after each pass, `stop()` clears the timer and awaits the running pass, `start()` twice or after `stop()` is a no-op). `pass` is responsible for its own error logging; the loop catches anything left and logs it at error level with `err` so the schedule survives.
  - `withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, onTimeout: (ms: number) => Error): Promise<T>`.
  - `isAbortLike(error: unknown): boolean` (`TimeoutError` / `AbortError` names). Each package keeps its own `isTimeout` that also checks its own code.
  - `adapterErrorFields(error: unknown): { name: string; code?: string }` (moved verbatim).
  - `createCmsCaller(toError: (error: unknown) => unknown): <T>(operation: Promise<T>) => Promise<T>`.
  - `translateDefinedError<C extends string>(error: unknown, known: Readonly<Record<C, unknown>>, make: (code: C, cause: Error) => Error, isOwn: (e: unknown) => boolean): unknown` — the body of today's `toPaymentError` / `toSmsError`.
  - `openCredentials(options: { opener: Pick<Opener, "open">; schema: z.ZodType; sealed: string | null; fail: (code: "INVALID_CREDENTIALS_MISSING" | "INVALID_CREDENTIALS_SCHEMA" | "SEAL_INVALID" | "SEAL_KEY_UNKNOWN") => Error }): Promise<Record<string, unknown>>` — keeps the "no cause, schema issues dropped" rule.
- `@nexload-sdk/plugin-kit/cms`: `constantTimeEqual`, `hasServiceToken`, `adminAction`, `json`, `refusalStatus` (parameterised if the two copies differ: pass the package's status table), `sameInstant` — moved verbatim from the current copies.
- payment public change: `createPaymentServer(...).startWorker` is renamed `worker`, and the returned worker has `start()` and does nothing until it is called (same shape as sms: `{ start, tick, stop }`). README, `docs/packages/payment.md`, apps/docs payment pages, `apps/docs/examples` and `skills/payment*` updated.

- [ ] **Step 1: Write failing plugin-kit tests:** `worker-loop.test.mjs` — `start runs passes on the interval` (fake short interval, count passes), `tick queues behind a running pass` (no overlap: a counter of concurrent passes never exceeds 1), `a throwing pass is logged and the next pass runs`, `stop before start leaves no timer`, `start after stop does nothing`, `shouldStop is true during a pass once stop was called`. `deadline.test.mjs` — `rejects with onTimeout error when run ignores the signal`, `resolves with run's value before the deadline`. `cms.test.mjs` — `constantTimeEqual` true/false, different lengths false; `hasServiceToken` with and without `Bearer `; `sameInstant` equal ISO strings in different formats true. Plus `api entry imports no payload` (read `dist/api/index.js`, assert no `from "payload"` / `import("payload")`).
- [ ] **Step 2: Run** `pnpm -C packages/plugin-kit test` → FAIL (package does not build yet).
- [ ] **Step 3: Implement** plugin-kit by moving the code named above from the current copies. Run `pnpm install` to link the workspace package.
- [ ] **Step 4: Migrate sms then payment** to import from plugin-kit; delete the local copies. Payment's worker: build it on `createWorkerLoop` with a pass running reconcile then tasks; add `start()`; rename `startWorker` → `worker`. Update payment tests that relied on auto-start to call `start()` (or `tick()`). Extend `internal-deps.test.mjs` in both packages.
- [ ] **Step 5: Run** gates: plugin-kit `lint`+`test`; payment and sms `lint`, `test`, `test:integration` → all PASS with the same or higher counts as before (payment 73/183, sms 83/49).
- [ ] **Step 6: Commit** two commits: `feat(plugin-kit): add private shared package for plugin runtimes` (plugin-kit + lockfile), `refactor(payment,sms): use plugin-kit and start workers explicitly` (the migration + docs).

### Task 8: SMS per-template TTL

**Interfaces (Produces):**
- `SmsTemplateDefinition` gains optional `ttlMs?: number` (positive integer). Effective TTL: `ttlMs` if set; else `600_000` when the template is `sensitive`; else none.
- Messages collection gains `expiresAt` (date, nullable, indexed), set by `enqueueSms` from the effective TTL (`now + ttl`), `null` when none.
- New error code `EXPIRED` (Persian message "پیامک منقضی شد و ارسال نشد.", contract status 409, never thrown over the wire, stored as `lastError`).

- [ ] **Step 1: Write failing tests:** unit `defineSmsTemplates rejects a non-positive ttlMs`; integration `enqueue sets expiresAt from ttlMs`, `sensitive template defaults to a 10 minute expiry`, `non-sensitive template without ttlMs has no expiry`, `claim fails an expired message with EXPIRED and clears its tokens` (row `status: failed`, `lastError: EXPIRED`, `tokens` empty, never handed to the worker), `admin retry of an expired message is refused` (same as sensitive: an expired OTP must not be revived; non-sensitive expired messages also refused — the time window is gone).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** In `claimMessages`, before claiming, fail due rows with `expiresAt <= now` (same write clears `tokens` for sensitive rows, as the claim-limit path already does). `reportMessage` held/retry branches: if the next attempt time would be past `expiresAt`, fail with `EXPIRED` instead of rescheduling. Update README, `docs/packages/sms.md`, apps/docs sms pages, `skills/sms/*`; note the Postgres migration for `expiresAt`.
- [ ] **Step 4: Run** the sms gate → PASS.
- [ ] **Step 5: Commit** `feat(sms): expire time-bound messages with per-template ttlMs`.

### Task 9: Adapter fixes from the official provider docs

Sources (checked 2026-12-14): Kavenegar https://kavenegar.com/rest.html (lookup section and the general error table); Melipayamak https://www.melipayamak.com/api/sendbybasenumber2/ and the official SDKs github.com/Melipayamak/melipayamak-php, melipayamak-node. Endpoints, parameters and success detection already match; only error classification and token rules change. Put the source URL in a comment above each code table.

**Files:** `packages/sms/src/server/adapters/{kavenegar,melipayamak}.ts`, `packages/sms/test/unit/{kavenegar,melipayamak}.test.mjs`, the adapter docs in `packages/sms/README.md`, `docs/packages/sms.md`, `skills/sms/adapter/*`.

Classification (`PROVIDER_ACCOUNT` is held, permanent codes fail, everything else is `PROVIDER_ERROR` and spends a try):
- Kavenegar `PROVIDER_ACCOUNT`: 401, 403, 407, 416, 418, 426, 429 (IP restricted, not a rate limit), 501. Permanent: add 420 → `INVALID_TOKENS` (links), 428 → `INVALID_TOKENS`, 607 → `INVALID_TOKENS`; change 432 → `TEMPLATE_UNKNOWN` (template defined without `%token`). Transient: 402, 409, 451 (rate limit), anything unmapped.
- Melipayamak `PROVIDER_ACCOUNT`: 0, 2, -1, -3, -7, -108, -109, -110, -111, 10, 12. Permanent: -10 → `INVALID_TOKENS` (link in variables), keep -2 and 35 permanent with comments fixed (-2 = more than one number, 35 = telecom blacklist). Transient: -6, 6, 11, 19 (hourly limit).

Token rules (Kavenegar): every token value longer than 100 characters after sanitising throws `INVALID_TOKENS` before any HTTP call (never truncate an OTP); `_` is treated like a space (removed in `token`/`token2`/`token3`, counted against the space limit in `token10`/`token20`).

- [ ] **Step 1: Write failing tests:** a table-driven test per adapter asserting each code above maps to the listed class (use the existing fetch stub pattern); rename the kavenegar "429 rate limit" test to "429 IP restricted is an account problem" and add "451 rate limit is a provider error"; `token longer than 100 characters throws INVALID_TOKENS without calling fetch`; `underscore is removed from token`.
- [ ] **Step 2: Run** `pnpm -C packages/sms test` → FAIL.
- [ ] **Step 3: Implement** the tables and token rules.
- [ ] **Step 4: Run** the sms gate (`lint`, `test`, `test:integration`) → PASS.
- [ ] **Step 5: Commit** `fix(sms): classify provider codes from the official docs`.
