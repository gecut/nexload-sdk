# `@nexload-sdk/sms` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Execute tasks in order; do not start a task before the previous task's verification passes. You have no memory of
> the conversation that produced this plan: everything you need is in this file, the spec it links, and the repository.

**Goal:** Ship `@nexload-sdk/sms`, transactional pattern SMS (OTP and notifications) built the same way as
`@nexload-sdk/payment`: typed templates, a Payload plugin that owns state (providers, queue and log) and makes no
outbound calls, an API server with a queue worker and immediate sends, Kavenegar and Melipayamak adapters, sealed
credentials through `@nexload-sdk/seal`.

**Architecture:** CMS/API split. CMS (`./payload`) holds `sms-providers` (one active, sealed credentials) and
`sms-messages` (queue + log), inserts queued rows on the caller's transaction (`enqueueSms`) and exposes four
`smsContract` operations behind a service token. API (`./server`) claims due rows under a lease, opens credentials
with `createOpener`, calls the adapter, and reports results; `sendNow` sends immediately (OTP) and records the result.
Templates are one shared, typed module imported by both sides. Lease primitives come from the private
`@nexload-sdk/payload-db` (bundled, devDependency only).

**Tech Stack:** TypeScript 5.9, ESM only, `@nexload-sdk/bundler` (`createBundler(..., false)`, platform `neutral`),
Payload `>=3.85.0 <4.0.0` (SQL adapters only), `@payloadcms/ui` + React 19 (admin components), Zod 4,
`@nexload-sdk/payload-operations`, `@nexload-sdk/seal`, `@nexload-sdk/logger`, `@nexload-sdk/persian`. Tests:
`node:test` against `dist/`; integration on SQLite (`@payloadcms/db-sqlite`) exactly like payment's suite.

**Spec:** [`docs/superpowers/specs/2026-12-14-sms-design.md`](../specs/2026-12-14-sms-design.md) (revision 2). Read
it fully before Task 1. Its "Mapping to payment" table is binding: wherever this plan says "copy payment's X", open
that payment file and copy it with the renames given.

**Reference code you must read before the task that uses it** (read, never edit):

- `packages/payment/` — the template for everything (paths named per task).
- `packages/payload-db/src/index.ts` — `claimLease`, `endLease`, `transition`, `withTransaction` (signatures below).
- `packages/seal/src/payload/sealed-credentials-field.ts` — `sealedCredentialsField` options.
- `/Users/mm25zamanian/Codes/persianpartshop.ir/apps/cms/src/modules/sms/kavenegar-client.ts` — `sanitizeToken`,
  Kavenegar response handling.

## Global Constraints

- Work directly on `main`. No feature branches. Edit `src/`, never `dist/`.
- Commit after every task **by explicit path** (`git add <paths>`), never `git add -A` / `git add .`. Conventional
  Commits. Every commit message ends with this exact last line:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- The tree holds an untracked `docs/prompts/faralist-nexload-adoption.md` that is not ours. Never stage, edit or
  delete it. No destructive git commands (`reset --hard`, `clean -fd`, `checkout .`, force push).
- Package `packages/sms`, name `@nexload-sdk/sms`, version `0.0.0`, `"type": "module"`, `engines.node >=20.9.0`.
  Build, lint and tsconfig copied from `packages/payment`.
- Entry isolation (same as payment): `.`, `./server`, `./server/adapters`, `./testing` never import `payload`;
  `./payload` never imports `./server` and never calls `fetch`; `./payload/client` imports only `@payloadcms/ui`,
  `react` and `./helpers`.
- `@nexload-sdk/payload-db` is in `devDependencies` only (`workspace:*`). No built `.js` or `.d.ts` may import or name
  it (test copied from payment in Task 1). Never export a payload-db type from a public entry.
- Do **not** modify `packages/payload-db`. This plan needs no new primitive (see "Decisions" D11).
- Do **not** modify `packages/payment`. Payment's tests must still pass unchanged at the end.
- Logging: before writing any log call, `catch` block, job/worker or outbound call, load the `logger` skill
  (`skills/logger/SKILL.md`) and follow its Decision flow. Use `@nexload-sdk/logger` (`logger.child({ module })`).
  Never `console.*` in `src/`. Event names `sms.<entity>.<past_tense>`. Never log tokens, credentials, provider
  payloads or a full phone number; receptors are logged only through `maskReceptor` (`0912***4567`).
- Errors never carry secrets: a seal failure becomes `SmsError` **without** `cause`; a credentials schema failure is
  dropped (issues can quote the value); adapter errors are logged through `adapterErrorFields` only.
- Datetimes in the contract use `z.iso.datetime()` (UTC `Z`).
- If ESLint (perfectionist sorting, unicorn, stylistic) flags code from this plan, run
  `pnpm -C packages/sms exec eslint src --fix`, then fix the rest by hand without changing behavior.
- enola: the SessionStart hook pins the baseline. Never run `enola baseline pin`. Never change `--fail-on`.

## Review Focus

1. **OTP leaking through the log.** A sensitive template's tokens must be unreadable through Payload reads (admin,
   REST, MCP) while queued, set to `null` once the row is `sent` or `failed`, and stored as `"[redacted]"` for
   immediate sends (Task 9 field access test, Task 10 clearing test, Task 12 immediate test).
2. **A report from a stale lease.** A worker whose lease ran out (another worker re-claimed) must not overwrite the row
   (Task 10, "stale lease" test).
3. **Provider switched or deleted mid-lease.** The row must record the provider the worker reported, and a deleted
   provider must not fail the report on a foreign key (Task 10).
4. **Rolled-back write.** `enqueueSms` inside a transaction that is killed must leave no row (Task 9).
5. **Melipayamak position shift.** An absent optional token must still occupy its slot (`""`), and a `;` inside a
   token must not split it (Task 8).

---

## Decisions (ambiguities resolved by this plan; do not re-decide)

- **D1 Templates are typed through a `SmsRegister` interface.** `enqueueSms` cannot infer the templates module from
  its arguments, so the package exports `interface SmsRegister {}`; the host adds
  `declare module "@nexload-sdk/sms" { interface SmsRegister { templates: typeof templates } }`. Unregistered, the
  input is loose (`template: string`, `tokens: Record<string, string>`). `createSmsServer` infers the type from
  `options.templates`, so `sendNow` is typed without the register. `enqueueSms<typeof templates>(…)` also works.
- **D2 `template` on `sms-messages` is a `text` field, not a `select`.** A select becomes a Postgres enum, so every new
  template would need a migration.
- **D3 Tokens are stored complete.** `checkTokens` returns every template token; an absent optional token is `""`.
  Kavenegar leaves out empty tokens; Melipayamak sends `""` in its slot.
- **D4 Descriptor gets an optional `checkTemplate(template, mapping)` hook** (in addition to the spec's fields).
  Kavenegar uses it to restrict token names to `token`, `token2`, `token3`, `token10`, `token20` (and require
  `token`); Melipayamak uses it to check `args` names. `defineSmsTemplates` throws on its message.
- **D5 Melipayamak endpoint:** the official REST "send by base service number"
  `POST https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber`, form fields `username`, `password` (API key),
  `text` (tokens joined by `;`), `to`, `bodyId`. Success: `Value` is a recId (we accept 5+ digits; the docs say "more
  than 15 digits", every error code is at most 4 characters). Known permanent codes map to `failed`; everything else
  throws (transient). The JSON response shape (`{ Value, RetStatus, StrRetStatus }`) is not shown on the official page;
  the adapter also accepts a bare string body. Task 8 has a step to verify against the official docs. The URL is the
  one constant `MELIPAYAMAK_SEND_URL`.
- **D6 Kavenegar endpoint:** `POST https://api.kavenegar.com/v1/{apiKey}/verify/lookup.json`, form-urlencoded (as
  persianpartshop does). Permanent (`failed`): `411` → `INVALID_RECEPTOR`; `424` → `TEMPLATE_UNKNOWN`; `400`, `406`,
  `413`, `422`, `431`, `432` → `INVALID_TOKENS`. Every other non-200 status (`401`, `403`, `418` credit, `409`, `429`,
  `451`, `501`, `5xx`) throws: transient, so after an admin switches provider the retries go out through the new one.
- **D7 Kavenegar spaces:** `token10` keeps at most 5 spaces, `token20` at most 8; extra words are dropped (the
  persianpartshop behavior). `token`, `token2`, `token3` lose all whitespace.
- **D8 Retry endpoint path** is `POST /api/sms-messages/:id/retry` (payment's `/:id/retry` pattern); the module is
  `retry-message.ts` and the client component `MessageRetryAction`. Refused for sensitive messages (409
  `INVALID_TRANSITION`) and for any status other than `failed` (409); unknown id 404 `MESSAGE_NOT_FOUND`; non-admin 403.
- **D9 `claimMessages` returns the provider once**: `{ provider: ActiveProvider | null, messages: [...] }` instead of
  repeating it per message. `provider: null` means no active provider and nothing was claimed.
- **D10 Worker failure classes:** template unknown on API or tokens invalid → `failed`; no adapter for the provider
  type, no mapping, credentials that do not open, adapter throw/timeout → `retry` (an admin can fix them by switching
  provider or re-entering credentials). Retries back off `baseDelayMs × 2^(tries−1)` (30 s, 60 s), max 3 tries,
  stored in `nextAttemptAt`. Lease 60 s, interval 10 s, adapter timeout 5 s, batch `min(20, floor(lease/timeout) − 1)`
  = 11, sequential sends.
- **D11 No payload-db change.** `claimLease` does not re-check `nextAttemptAt`; the candidate query does. The only gap
  is a row that, between the candidate read and `claimLease` in the same request, is claimed, sent, and re-queued by
  another worker: it can be sent one backoff early. Accepted and documented (at-least-once).
- **D12 `sendNow`** throws `SmsError` on failure (`PROVIDER_ERROR`, `PROVIDER_TIMEOUT`, a permanent provider code, or
  `INVALID_RECEPTOR` / `INVALID_TOKENS` / `TEMPLATE_UNKNOWN` / `NO_ACTIVE_PROVIDER`), returns `{ messageId? }` on
  success, and records every provider outcome with `recordImmediate` (a failed record call is logged at `error`, never
  thrown). API redacts sensitive tokens before sending them to `recordImmediate`; CMS redacts again.
- **D13 Activation guard runs in `beforeChange`; deactivating the others runs in `afterChange` on the same `req`**
  (same transaction). Two concurrent activations can leave two active rows; `readActiveProvider` then takes the most
  recently updated one.
- **D14 Plugin options** add `retry?: { maxTries?: number; baseDelayMs?: number }` to the spec's table.
- **D15 `providerData`** (redacted by the adapter's `redact`) is stored on `sms-messages`; adapters' `redact` keep
  only status fields and ids (never message text or receptor).

## File structure

```text
packages/sms/
  package.json  esbuild.config.mjs  eslint.config.mjs  tsconfig.json  README.md
  src/
    index.ts                         # universal entry
    adapter/types.ts                 # descriptor, context, SendResult, SmsAdapter
    adapter/define.ts                # defineSmsAdapterDescriptor, defineSmsAdapter
    adapter/mock-descriptor.ts       # mockSmsDescriptor
    adapter/kavenegar-descriptor.ts  # kavenegarDescriptor
    adapter/melipayamak-descriptor.ts# melipayamakDescriptor
    contract/index.ts  contract/schemas.ts   # smsContract
    core/errors.ts                   # SmsError, codes, smsErrorMessagesFa
    core/receptor.ts                 # normalizeReceptor, maskReceptor
    core/seal.ts                     # SMS_SEAL_PURPOSE
    core/templates.ts                # defineSmsTemplates, checkTokens, redactTokens, types, SmsRegister
    payload/index.ts                 # smsPlugin, enqueueSms, types
    payload/plugin.ts  payload/options.ts  payload/access.ts  payload/runtime.ts  payload/admin-endpoints.ts
    payload/admin/retry-message.ts
    payload/collections/{shared,fields,admin-components,providers,messages}.ts
    payload/messages/{rows,enqueue}.ts
    payload/operations/{index,claim-messages,report-message,get-active-provider,record-immediate}.ts
    payload/client/{index.ts,helpers.ts,actions.tsx,saved-filters.tsx}
    server/index.ts  server/create-server.ts  server/runtime.ts  server/worker.ts
    server/adapters/{index,mock,kavenegar,melipayamak}.ts
    testing/index.ts                 # runSmsAdapterContract
  test/unit/*.test.mjs   test/types/{tsconfig.json,templates.ts}   test/integration/*.mjs
```

## Interfaces used across tasks (exact names)

`@nexload-sdk/payload-db` (already exists):

```ts
claimLease(req, collection: string, id: string | number, now: Date, leaseCutoff: Date): Promise<boolean>
endLease<S extends string, TDoc>(req, collection, id, claimedAt: string, data: { status: S } & Record<string, unknown>): Promise<TDoc | null>
transition<S extends string, TDoc>(req, collection, id, from: S | readonly S[], data: { status: S } & Record<string, unknown>): Promise<TDoc | null>
withTransaction<T>(req, work: () => Promise<T>): Promise<T>
```

Produced by this plan (later tasks rely on these names):

| Name | Task | Entry |
| --- | --- | --- |
| `SMS_SEAL_PURPOSE = "nexload:sms"` | 1 | `.` |
| `SmsError`, `isSmsError`, `isSmsErrorCode`, `SmsErrorCode`, `smsErrorMessagesFa` | 2 | `.` |
| `normalizeReceptor(input: unknown): string \| null`, `maskReceptor(receptor: string): string` | 2 | `.` |
| `SmsAdapterDescriptor`, `AnySmsAdapterDescriptor`, `SmsAdapter`, `SmsAdapterContext`, `SendResult`, `SmsTemplateShape` | 3 | `.` (types) |
| `defineSmsAdapterDescriptor`, `defineSmsAdapter`, `mockSmsDescriptor` | 3 | `.` |
| `defineSmsTemplates`, `checkTokens`, `redactTokens`, `SmsTemplates`, `AnySmsTemplates`, `ResolvedSmsTemplate`, `SmsMessageInput`, `SmsTokens`, `SmsRegister`, `RegisteredSmsTemplates` | 4 | `.` |
| `smsContract`, `ProviderSchema`, `ReportResultSchema`, `ImmediateResultSchema` | 5 | `.` |
| `runSmsAdapterContract`, `SmsAdapterFixture` | 6 | `./testing` |
| `mockSmsAdapter`, `MockSmsAdapterOptions`, `MockSentSms`, `MockSmsScenario` | 6 | `./server/adapters` |
| `kavenegarDescriptor` / `kavenegarAdapter`, `sanitizeKavenegarToken` | 7 | `.` / `./server/adapters` |
| `melipayamakDescriptor` / `melipayamakAdapter`, `sanitizeMelipayamakToken` | 8 | `.` / `./server/adapters` |
| `smsPlugin`, `enqueueSms`, `SmsPluginOptions`, `EnqueueSmsResult` | 9 | `./payload` |
| operation handlers `sms.claimMessages`, `sms.reportMessage`, `sms.getActiveProvider`, `sms.recordImmediate` | 10 | (CMS) |
| `MessageRetryAction`, `SavedFilters`, `SealedCredentialsField` | 11 | `./payload/client` |
| `createSmsServer`, `SmsServer`, `SmsServerOptions`, `SmsWorker`, `SmsWorkerOptions`, `SmsCmsClient`, `SendNowResult` | 12 | `./server` |

---

## Task 0: Preflight

**Files:** none.

- [ ] **Step 1: State of the tree.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git status --short && git log --oneline -3 && enola doctor
```

Expected: only `?? docs/prompts/faralist-nexload-adoption.md` (and this plan, once committed) is untracked; HEAD is on
`main`; `enola doctor` reports a pinned baseline. If it reports none, write that down for the final report and go on.
Do **not** pin.

- [ ] **Step 2: Dependencies build.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/payload-db build && pnpm -C packages/seal build && pnpm -C packages/payload-operations build && pnpm -C packages/logger build && pnpm -C packages/persian build && pnpm -C packages/payment test
```

Expected: every build succeeds; payment unit tests report `fail 0`. Note the pass count for the final report.

---

## Task 1: Scaffold `packages/sms`

**Files:**
- Create: `packages/sms/package.json`, `packages/sms/esbuild.config.mjs`, `packages/sms/eslint.config.mjs`,
  `packages/sms/tsconfig.json`, `packages/sms/src/index.ts`, `packages/sms/src/core/seal.ts`,
  placeholder entries `packages/sms/src/payload/index.ts`, `src/payload/client/index.ts`,
  `src/payload/client/helpers.ts`, `src/server/index.ts`, `src/server/adapters/index.ts`, `src/testing/index.ts`
  (each containing only `export {};`), `packages/sms/test/unit/internal-deps.test.mjs`
- Modify: `pnpm-lock.yaml` (by `pnpm install`)

**Interfaces:** Produces `SMS_SEAL_PURPOSE`.

- [ ] **Step 1: `package.json`.** Copy `packages/payment/package.json` and change:
  - `name` → `@nexload-sdk/sms`; `repository.directory` → `packages/sms`.
  - `description` → `"Transactional SMS: typed templates, Payload plugin (providers, queue and log), API server with worker and immediate sends, Kavenegar and Melipayamak adapters."`
  - `keywords` → `["sms", "otp", "kavenegar", "melipayamak", "payload", "payload-cms", "iran", "nexload", "sdk"]`.
  - `exports`: identical six subpaths plus `./package.json` (same `dist/...` paths).
  - `scripts`: identical to payment's (`build`, `lint`, `test`, `test:integration`).
  - `dependencies`: identical (`@nexload-sdk/logger` `workspace:^`, `@nexload-sdk/payload-operations` `workspace:^`,
    `@nexload-sdk/persian` `workspace:^`, `@nexload-sdk/seal` `workspace:*`).
  - `peerDependencies`: payment's **without** `@nexload-sdk/payload-hooks`; `peerDependenciesMeta` likewise without it.
  - `devDependencies`: payment's **without** `@nexload-sdk/payload-hooks` (keep `@nexload-sdk/payload-db`
    `workspace:*`, `@payloadcms/db-sqlite` `3.86.0`, `payload` `3.86.0`, `@payloadcms/ui` `3.86.0`, `zod` `4.4.3`).

- [ ] **Step 2: Build config.** Copy `packages/payment/esbuild.config.mjs`, `eslint.config.mjs` and `tsconfig.json`
  verbatim (same entry list: `src/index.ts`, `src/payload/index.ts`, `src/payload/client/index.ts`,
  `src/payload/client/helpers.ts`, `src/server/index.ts`, `src/server/adapters/index.ts`, `src/testing/index.ts`).

- [ ] **Step 3: Source.** `src/core/seal.ts`:

```ts
/**
 * Seal purpose of SMS provider credentials. CMS seals and API opens with this same value, so a value
 * sealed for another nexload package (payment) never opens as SMS credentials.
 */
export const SMS_SEAL_PURPOSE = "nexload:sms";
```

  `src/index.ts`: `export { SMS_SEAL_PURPOSE } from "./core/seal.js";`. The six placeholder entry files contain
  `export {};`.

- [ ] **Step 4: Copy the internal-deps test.** Copy `packages/payment/test/unit/internal-deps.test.mjs` to
  `packages/sms/test/unit/internal-deps.test.mjs` unchanged (it reads `../../dist/` and `../../package.json`
  relatively).

- [ ] **Step 5: Install and verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm install && pnpm -C packages/sms build && pnpm -C packages/sms lint && pnpm -C packages/sms test
```

Expected: install links the workspace package; build prints success; lint exit 0; `node --test` shows 2 tests,
`fail 0`.

- [ ] **Step 6: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/package.json packages/sms/esbuild.config.mjs packages/sms/eslint.config.mjs packages/sms/tsconfig.json packages/sms/src packages/sms/test pnpm-lock.yaml && git commit -m "feat(sms): scaffold @nexload-sdk/sms package

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 2: `SmsError` and receptor helpers

**Files:**
- Create: `packages/sms/src/core/errors.ts`, `packages/sms/src/core/receptor.ts`, `packages/sms/test/unit/errors.test.mjs`,
  `packages/sms/test/unit/receptor.test.mjs`
- Modify: `packages/sms/src/index.ts`

**Interfaces:** Produces `SmsError`, `isSmsError`, `isSmsErrorCode`, `SmsErrorCode`, `smsErrorMessagesFa`,
`normalizeReceptor`, `maskReceptor`.

- [ ] **Step 1: Write the failing tests.** `test/unit/errors.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { isSmsError, isSmsErrorCode, SmsError, smsErrorMessagesFa } from "../../dist/index.js";

const CODES = [
  "INVALID_CREDENTIALS", "SEAL_INVALID", "SEAL_KEY_UNKNOWN", "NO_ACTIVE_PROVIDER", "PROVIDER_UNMAPPED", "PROVIDER_ERROR",
  "PROVIDER_TIMEOUT", "INVALID_RECEPTOR", "INVALID_TOKENS", "TEMPLATE_UNKNOWN", "MESSAGE_NOT_FOUND", "INVALID_TRANSITION",
];

test("every code has a Persian message", () => {
  assert.deepEqual(Object.keys(smsErrorMessagesFa).sort(), [...CODES].sort());
  for (const code of CODES) assert.ok(smsErrorMessagesFa[code].length > 0);
});

test("SmsError carries code, Persian message and details", () => {
  const error = new SmsError("PROVIDER_UNMAPPED", { type: "kavenegar", templates: ["otp"] });

  assert.equal(error.name, "SmsError");
  assert.equal(error.code, "PROVIDER_UNMAPPED");
  assert.equal(error.message, "PROVIDER_UNMAPPED");
  assert.equal(error.messageFa, smsErrorMessagesFa.PROVIDER_UNMAPPED);
  assert.deepEqual(error.details, { type: "kavenegar", templates: ["otp"] });
  assert.equal(isSmsError(error), true);
  assert.equal(error instanceof SmsError, true);
});

test("look-alikes are not SmsErrors", () => {
  const fake = Object.assign(new Error("x"), { name: "SmsError", code: "NOT_A_CODE" });

  assert.equal(isSmsError(fake), false);
  assert.equal(fake instanceof SmsError, false);
  assert.equal({ name: "SmsError", code: "PROVIDER_ERROR" } instanceof SmsError, false);
});

test("isSmsErrorCode", () => {
  assert.equal(isSmsErrorCode("INVALID_RECEPTOR"), true);
  assert.equal(isSmsErrorCode("kavenegar-411"), false);
});
```

  `test/unit/receptor.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { maskReceptor, normalizeReceptor } from "../../dist/index.js";

test("normalizeReceptor accepts Iranian mobiles in every common form", () => {
  for (const input of ["09121234567", "+989121234567", "00989121234567", "989121234567", "9121234567", "۰۹۱۲۱۲۳۴۵۶۷", " 0912 123 4567 "]) {
    assert.equal(normalizeReceptor(input), "09121234567", input);
  }
});

test("normalizeReceptor rejects anything else", () => {
  for (const input of ["", "0212345678", "0912123456", "abc", null, undefined, 9121234567, {}]) {
    assert.equal(normalizeReceptor(input), null, String(input));
  }
});

test("maskReceptor keeps the first 4 and last 4 digits", () => {
  assert.equal(maskReceptor("09121234567"), "0912***4567");
  assert.equal(maskReceptor("123"), "***");
});
```

- [ ] **Step 2: Run them to see them fail.**

Run: `pnpm -C packages/sms test`
Expected: FAIL (`SmsError` / `normalizeReceptor` is not exported).

- [ ] **Step 3: Implement `src/core/errors.ts`.** Copy `packages/payment/src/core/errors.ts` and rename
  `PaymentError` → `SmsError`, `PaymentErrorCode` → `SmsErrorCode`, `paymentErrorMessagesFa` → `smsErrorMessagesFa`,
  `looksLikePaymentError` → `looksLikeSmsError`, `isPaymentError` → `isSmsError`. Replace the code union and messages
  with exactly:

```ts
export type SmsErrorCode =
  | "INVALID_CREDENTIALS"
  | "SEAL_INVALID"
  | "SEAL_KEY_UNKNOWN"
  | "NO_ACTIVE_PROVIDER"
  | "PROVIDER_UNMAPPED"
  | "PROVIDER_ERROR"
  | "PROVIDER_TIMEOUT"
  | "INVALID_RECEPTOR"
  | "INVALID_TOKENS"
  | "TEMPLATE_UNKNOWN"
  | "MESSAGE_NOT_FOUND"
  | "INVALID_TRANSITION";

export const smsErrorMessagesFa: Record<SmsErrorCode, string> = {
  INVALID_CREDENTIALS: "اطلاعات اتصال به سرویس پیامک نامعتبر است.",
  SEAL_INVALID: "اطلاعات رمزنگاری‌شده سرویس پیامک معتبر نیست.",
  SEAL_KEY_UNKNOWN: "کلید رمزنگاری اطلاعات سرویس پیامک شناخته نشد.",
  NO_ACTIVE_PROVIDER: "هیچ سرویس پیامک فعالی تنظیم نشده است.",
  PROVIDER_UNMAPPED: "الگوی همه پیامک‌ها برای این سرویس پیامک تعریف نشده است.",
  PROVIDER_ERROR: "سرویس پیامک با خطا مواجه شد.",
  PROVIDER_TIMEOUT: "سرویس پیامک در زمان مقرر پاسخ نداد.",
  INVALID_RECEPTOR: "شماره گیرنده معتبر نیست.",
  INVALID_TOKENS: "مقادیر الگوی پیامک ناقص یا نامعتبر است.",
  TEMPLATE_UNKNOWN: "الگوی پیامک شناخته نشد.",
  MESSAGE_NOT_FOUND: "پیامک پیدا نشد.",
  INVALID_TRANSITION: "تغییر وضعیت درخواستی مجاز نیست.",
};
```

  Add, after `isSmsError`:

```ts
/** True for a string that is one of the package's error codes (a provider's own failure code is not). */
export function isSmsErrorCode(value: unknown): value is SmsErrorCode {
  return typeof value === "string" && Object.hasOwn(smsErrorMessagesFa, value);
}
```

- [ ] **Step 4: Implement `src/core/receptor.ts`.**

```ts
import { normalizeIranMobile } from "@nexload-sdk/persian";

/** The receptor as `09XXXXXXXXX`, or `null` when the input is not an Iranian mobile number. Only strings are accepted. */
export function normalizeReceptor(input: unknown): string | null {
  return typeof input === "string" ? normalizeIranMobile(input) : null;
}

/** The only form of a receptor that may appear in logs: `0912***4567`. */
export function maskReceptor(receptor: string): string {
  return receptor.length < 8 ? "***" : `${receptor.slice(0, 4)}***${receptor.slice(-4)}`;
}
```

  Add to `src/index.ts`:

```ts
export * from "./core/errors.js";
export { maskReceptor, normalizeReceptor } from "./core/receptor.js";
```

- [ ] **Step 5: Run the tests.**

Run: `pnpm -C packages/sms test`
Expected: PASS, `fail 0`.

- [ ] **Step 6: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/core/errors.ts packages/sms/src/core/receptor.ts packages/sms/src/index.ts packages/sms/test/unit/errors.test.mjs packages/sms/test/unit/receptor.test.mjs && git commit -m "feat(sms): add SmsError and receptor helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Adapter descriptor, definition and mock descriptor

**Files:**
- Create: `packages/sms/src/adapter/types.ts`, `packages/sms/src/adapter/define.ts`,
  `packages/sms/src/adapter/mock-descriptor.ts`, `packages/sms/test/unit/adapter.test.mjs`
- Modify: `packages/sms/src/index.ts`

**Interfaces:** Consumes `SmsErrorCode` (Task 2). Produces the types below, `defineSmsAdapterDescriptor`,
`defineSmsAdapter`, `mockSmsDescriptor`.

- [ ] **Step 1: Write the failing test** `test/unit/adapter.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { defineSmsAdapter, defineSmsAdapterDescriptor, mockSmsDescriptor } from "../../dist/index.js";

const base = { credentials: z.object({ apiKey: z.string() }), mapping: z.object({ id: z.string() }) };

test("descriptor type must be kebab-case", () => {
  assert.equal(defineSmsAdapterDescriptor({ type: "my-sms", ...base }).type, "my-sms");
  for (const type of ["", "My", "1sms", "sms_x"]) assert.throws(() => defineSmsAdapterDescriptor({ type, ...base }), /Invalid adapter type/);
});

test("descriptor needs zod credentials and mapping schemas", () => {
  assert.throws(() => defineSmsAdapterDescriptor({ type: "x", credentials: {}, mapping: base.mapping }), /credentials/);
  assert.throws(() => defineSmsAdapterDescriptor({ type: "x", credentials: base.credentials, mapping: {} }), /mapping/);
});

test("descriptor is frozen", () => {
  assert.equal(Object.isFrozen(defineSmsAdapterDescriptor({ type: "x", ...base })), true);
});

test("adapter needs send and redact", () => {
  const descriptor = defineSmsAdapterDescriptor({ type: "x", ...base });

  assert.throws(() => defineSmsAdapter(descriptor, { redact: (raw) => raw }), /send/);
  assert.throws(() => defineSmsAdapter(descriptor, { send: async () => ({ status: "sent" }) }), /redact/);

  const adapter = defineSmsAdapter(descriptor, { send: async () => ({ status: "sent" }), redact: (raw) => raw });

  assert.equal(adapter.descriptor, descriptor);
  assert.equal(Object.isFrozen(adapter), true);
});

test("mockSmsDescriptor", () => {
  assert.equal(mockSmsDescriptor.type, "mock");
  assert.equal(mockSmsDescriptor.testCredentials({ apiKey: "test" }), true);
  assert.equal(mockSmsDescriptor.mapping.safeParse({ template: "otp" }).success, true);
});
```

- [ ] **Step 2: Run it to see it fail.** Run: `pnpm -C packages/sms test` — Expected: FAIL (no export).

- [ ] **Step 3: Implement `src/adapter/types.ts`.**

```ts
import type { z } from "zod";

import type { Logger } from "@nexload-sdk/logger";

import type { SmsErrorCode } from "../core/errors.js";

/** What an adapter and a descriptor see of a template. */
export type SmsTemplateShape = { name: string; tokens: readonly string[]; optional: readonly string[] };

export type SmsAdapterDescriptor<T extends string = string, C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  /** `/^[a-z][a-z0-9-]*$/`, for example `kavenegar`. */
  type: T;
  /** Credentials schema; the admin panel renders and seals it (`SealedCredentialsField`). */
  credentials: C;
  /** Schema of one template's entry for this provider, for example `{ pattern }` or `{ bodyId }`. */
  mapping: M;
  /** Method syntax on purpose: a specific descriptor must stay assignable to `AnySmsAdapterDescriptor`. */
  testCredentials?(c: z.output<C>): boolean;
  /** Extra check of a template against this provider. Returns an error message, or undefined when the template fits. */
  checkTemplate?(template: SmsTemplateShape, mapping: z.output<M>): string | undefined;
};

export type AnySmsAdapterDescriptor = SmsAdapterDescriptor<string, z.ZodObject, z.ZodType>;

/**
 * A provider's answer. `sent` means accepted by the provider. `failed` is a permanent rejection (invalid number,
 * unknown template, invalid token): it is not retried. A thrown error is transient: the worker retries.
 */
export type SendResult =
  | { status: "sent"; messageId?: string; providerData?: unknown }
  | { status: "failed"; failureCode: SmsErrorCode | string; providerData?: unknown };

export type SmsAdapterContext<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  credentials: z.output<C>;
  mapping: z.output<M>;
  template: SmsTemplateShape;
  /** Normalized `09XXXXXXXXX`. */
  receptor: string;
  /** Every template token; an absent optional token is `""`. */
  tokens: Readonly<Record<string, string>>;
  sender?: string;
  fetch: typeof fetch;
  signal: AbortSignal;
  logger: Logger;
};

export type SmsAdapterImplementation<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  send(ctx: SmsAdapterContext<C, M>): Promise<SendResult>;
  /** Returns `raw` without secrets, message text or receptor; stored as `providerData`. */
  redact(raw: unknown): unknown;
};

export type SmsAdapter<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = SmsAdapterImplementation<C, M> & {
  readonly descriptor: SmsAdapterDescriptor<string, C, M>;
};
```

- [ ] **Step 4: Implement `src/adapter/define.ts`.**

```ts
import type { z } from "zod";

import type { SmsAdapter, SmsAdapterDescriptor, SmsAdapterImplementation } from "./types.js";

const TYPE_PATTERN = /^[a-z][a-z0-9-]*$/;

const isSchema = (value: unknown): boolean => typeof (value as { safeParse?: unknown } | null)?.safeParse === "function";

export function defineSmsAdapterDescriptor<const T extends string, C extends z.ZodObject, M extends z.ZodType>(
  d: SmsAdapterDescriptor<T, C, M>,
): Readonly<SmsAdapterDescriptor<T, C, M>> {
  if (!TYPE_PATTERN.test(d.type)) throw new Error(`Invalid adapter type "${d.type}"`);
  if (!isSchema(d.credentials) || !("shape" in d.credentials)) throw new Error(`Adapter "${d.type}": credentials must be a zod object`);
  if (!isSchema(d.mapping)) throw new Error(`Adapter "${d.type}": mapping must be a zod schema`);

  return Object.freeze(d);
}

export function defineSmsAdapter<C extends z.ZodObject, M extends z.ZodType>(
  descriptor: SmsAdapterDescriptor<string, C, M>,
  impl: SmsAdapterImplementation<C, M>,
): SmsAdapter<C, M> {
  if (typeof impl.send !== "function") throw new Error(`Adapter "${descriptor.type}" has no send`);
  if (typeof impl.redact !== "function") throw new Error(`Adapter "${descriptor.type}" has no redact`);

  return Object.freeze({ ...impl, descriptor });
}
```

- [ ] **Step 5: Implement `src/adapter/mock-descriptor.ts`.**

```ts
import { z } from "zod";

import { defineSmsAdapterDescriptor } from "./define.js";

/** Descriptor of the in-memory `mock` adapter: one API key, one template name per mapping. */
export const mockSmsDescriptor = defineSmsAdapterDescriptor({
  type: "mock",
  credentials: z.object({ apiKey: z.string().min(1) }),
  mapping: z.object({ template: z.string().min(1) }),
  testCredentials: (c) => c.apiKey === "test",
});
```

  Add to `src/index.ts`:

```ts
export { defineSmsAdapter, defineSmsAdapterDescriptor } from "./adapter/define.js";
export { mockSmsDescriptor } from "./adapter/mock-descriptor.js";
export type * from "./adapter/types.js";
```

- [ ] **Step 6: Run the tests.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms lint` — Expected: PASS, lint 0.

- [ ] **Step 7: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/adapter packages/sms/src/index.ts packages/sms/test/unit/adapter.test.mjs && git commit -m "feat(sms): add adapter descriptor and mock descriptor

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Typed templates (`defineSmsTemplates`)

**Files:**
- Create: `packages/sms/src/core/templates.ts`, `packages/sms/test/unit/templates.test.mjs`,
  `packages/sms/test/types/tsconfig.json`, `packages/sms/test/types/tsconfig.register.json`,
  `packages/sms/test/types/fixture.ts`, `packages/sms/test/types/templates.ts`, `packages/sms/test/types/register.ts`
- Modify: `packages/sms/src/index.ts`, `packages/sms/package.json` (`test` script)

**Interfaces:**
- Consumes: `AnySmsAdapterDescriptor`, `SmsTemplateShape` (Task 3), `SmsError` (Task 2).
- Produces:

```ts
defineSmsTemplates<const D extends readonly AnySmsAdapterDescriptor[], const Defs extends Record<string, SmsTemplateDefinition<D>>>(descriptors: D, definitions: Defs): SmsTemplates<D, Defs>
checkTokens(template: SmsTemplateShape, input: unknown): Record<string, string>   // throws SmsError("INVALID_TOKENS", { template, missing, unknown })
redactTokens(tokens: Readonly<Record<string, string>>): Record<string, string>    // every value "[redacted]"
type SmsTemplates<D, Defs> = Readonly<{ descriptors: D; definitions: Defs; names: readonly (keyof Defs & string)[];
  get(name: string): ResolvedSmsTemplate | undefined; unmappedFor(type: string): string[] }>
type ResolvedSmsTemplate = SmsTemplateShape & { sensitive: boolean; providers: Readonly<Record<string, unknown>> }
type AnySmsTemplates; interface SmsRegister {}; type RegisteredSmsTemplates; type SmsTokens<Def>;
type SmsMessageInput<T extends AnySmsTemplates = RegisteredSmsTemplates>  // { template; to; tokens } union, loose when unregistered
```

- [ ] **Step 1: Write the failing unit test** `test/unit/templates.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { checkTokens, defineSmsAdapterDescriptor, defineSmsTemplates, isSmsError, mockSmsDescriptor, redactTokens } from "../../dist/index.js";

const other = defineSmsAdapterDescriptor({
  type: "other",
  credentials: z.object({ k: z.string() }),
  mapping: z.object({ id: z.number().int() }),
  checkTemplate: (template) => (template.tokens.includes("bad") ? "token bad is not allowed" : undefined),
});
const templates = defineSmsTemplates([mockSmsDescriptor, other], {
  otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" }, other: { id: 1 } } },
  notice: { tokens: ["token", "token10"], optional: ["token10"], providers: { mock: { template: "notice" } } },
});
const define = (definitions) => () => defineSmsTemplates([mockSmsDescriptor, other], definitions);
const code = (expected) => (error) => isSmsError(error) && error.code === expected;

test("resolves templates", () => {
  assert.deepEqual(templates.names, ["otp", "notice"]);
  assert.deepEqual(templates.get("otp"), { name: "otp", tokens: ["token"], optional: [], sensitive: true, providers: { mock: { template: "otp" }, other: { id: 1 } } });
  assert.equal(templates.get("notice").sensitive, false);
  assert.equal(templates.get("missing"), undefined);
  assert.equal(templates.get("toString"), undefined);
  assert.deepEqual(templates.unmappedFor("other"), ["notice"]);
  assert.deepEqual(templates.unmappedFor("mock"), []);
  assert.deepEqual(templates.unmappedFor("kavenegar"), ["otp", "notice"]);
});

test("rejects invalid definitions at definition time", () => {
  assert.throws(() => defineSmsTemplates([mockSmsDescriptor, mockSmsDescriptor], {}), /duplicate provider type "mock"/);
  assert.throws(define({ "Bad Name": { tokens: ["token"], providers: {} } }), /must be kebab-case/);
  assert.throws(define({ a: { tokens: [], providers: {} } }), /needs at least one token/);
  assert.throws(define({ a: { tokens: ["token", "token"], providers: {} } }), /repeats a token/);
  assert.throws(define({ a: { tokens: ["to ken"], providers: {} } }), /invalid token name/);
  assert.throws(define({ a: { tokens: ["token"], optional: ["x"], providers: {} } }), /optional but does not declare it/);
  assert.throws(define({ a: { tokens: ["token"], providers: { kavenegar: { pattern: "a" } } } }), /unknown provider type "kavenegar"/);
  assert.throws(define({ a: { tokens: ["token"], providers: { mock: { pattern: "a" } } } }), /invalid mock mapping/);
  assert.throws(define({ a: { tokens: ["bad"], providers: { other: { id: 1 } } } }), /does not fit other: token bad is not allowed/);
});

test("checkTokens fills optional tokens and refuses missing or unknown ones", () => {
  const notice = templates.get("notice");

  assert.deepEqual(checkTokens(notice, { token: "A" }), { token: "A", token10: "" });
  assert.deepEqual(checkTokens(notice, { token: 42, token10: null }), { token: "42", token10: "" });
  assert.throws(() => checkTokens(notice, {}), code("INVALID_TOKENS"));
  assert.throws(() => checkTokens(notice, { token: "  " }), code("INVALID_TOKENS"));
  assert.throws(() => checkTokens(notice, "token"), code("INVALID_TOKENS"));

  try {
    checkTokens(notice, { token: "A", extra: "x" });
    assert.fail("expected INVALID_TOKENS");
  } catch (error) {
    assert.deepEqual(error.details, { template: "notice", missing: [], unknown: ["extra"] });
  }
});

test("redactTokens hides every value", () => {
  assert.deepEqual(redactTokens({ token: "4821", token10: "" }), { token: "[redacted]", token10: "[redacted]" });
});
```

- [ ] **Step 2: Write the type tests.** `test/types/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": { "noEmit": true, "emitDeclarationOnly": false, "declaration": false, "rootDir": "../.." },
  "include": ["fixture.ts", "templates.ts"],
  "exclude": []
}
```

  `test/types/tsconfig.register.json`: same, with `"include": ["fixture.ts", "register.ts"]`.

  `test/types/fixture.ts`:

```ts
import { z } from "zod";

import { defineSmsAdapterDescriptor, defineSmsTemplates, mockSmsDescriptor } from "../../src/index.js";

const other = defineSmsAdapterDescriptor({ type: "other", credentials: z.object({ k: z.string() }), mapping: z.object({ id: z.number() }) });

export const templates = defineSmsTemplates([mockSmsDescriptor, other], {
  otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" }, other: { id: 1 } } },
  notice: { tokens: ["token", "token10"], optional: ["token10"], providers: { mock: { template: "notice" } } },
});
```

  `test/types/templates.ts`:

```ts
import { defineSmsTemplates, mockSmsDescriptor, type SmsMessageInput } from "../../src/index.js";

import type { templates } from "./fixture.js";

type Input = SmsMessageInput<typeof templates>;

export const ok: Input[] = [
  { template: "otp", to: "09121234567", tokens: { token: "1234" } },
  { template: "notice", to: "x", tokens: { token: "a" } },
  { template: "notice", to: "x", tokens: { token: "a", token10: "b c" } },
];
// @ts-expect-error a required token is missing
export const missing: Input = { template: "otp", to: "x", tokens: {} };
// @ts-expect-error an unknown token
export const unknownToken: Input = { template: "otp", to: "x", tokens: { token: "1", extra: "2" } };
// @ts-expect-error an unknown template
export const unknownTemplate: Input = { template: "nope", to: "x", tokens: { token: "1" } };
// @ts-expect-error a mapping for a provider type that was not given
defineSmsTemplates([mockSmsDescriptor], { a: { tokens: ["token"], providers: { kavenegar: { pattern: "a" } } } });
// @ts-expect-error a mapping of the wrong shape
defineSmsTemplates([mockSmsDescriptor], { a: { tokens: ["token"], providers: { mock: { pattern: "a" } } } });
/** Without a registered templates module, the input is loose. */
export const loose: SmsMessageInput = { template: "anything", to: "x", tokens: { any: "value" } };
```

  `test/types/register.ts`:

```ts
import type { SmsMessageInput } from "../../src/index.js";

import type { templates } from "./fixture.js";

declare module "../../src/index.js" {
  interface SmsRegister {
    templates: typeof templates;
  }
}

export const registered: SmsMessageInput = { template: "otp", to: "x", tokens: { token: "1" } };
// @ts-expect-error once registered, an unknown template is refused
export const refused: SmsMessageInput = { template: "anything", to: "x", tokens: {} };
```

  (Augmenting a module through its `export *` re-export works; this was checked with TypeScript 5.9 while writing the
  plan.)

- [ ] **Step 3: Wire the type tests into `test`.** In `packages/sms/package.json` set
  `"test": "pnpm build && node --test test/unit/*.test.mjs && tsc -p test/types/tsconfig.json && tsc -p test/types/tsconfig.register.json"`.

- [ ] **Step 4: Run to see failures.** Run: `pnpm -C packages/sms test` — Expected: FAIL (`defineSmsTemplates` not
  exported; tsc errors on the missing export).

- [ ] **Step 5: Implement `src/core/templates.ts`.**

```ts
import type { z } from "zod";

import type { AnySmsAdapterDescriptor, SmsTemplateShape } from "../adapter/types.js";

import { SmsError } from "./errors.js";

/** One template as written in code: token names, which are optional, privacy, and the per-provider mapping. */
export type SmsTemplateDefinition<D extends readonly AnySmsAdapterDescriptor[] = readonly AnySmsAdapterDescriptor[]> = {
  tokens: readonly string[];
  /** Tokens that may be left out. Kavenegar omits them; Melipayamak sends `""` in their slot. */
  optional?: readonly string[];
  /** Tokens hidden from reads and cleared after the send (OTP). */
  sensitive?: boolean;
  /** Mapping per provider type, validated by that descriptor's `mapping` schema. A missing type blocks activating it. */
  providers: { [K in D[number] as K["type"]]?: z.input<K["mapping"]> };
};

export type ResolvedSmsTemplate = SmsTemplateShape & { sensitive: boolean; providers: Readonly<Record<string, unknown>> };

export type SmsTemplates<
  D extends readonly AnySmsAdapterDescriptor[] = readonly AnySmsAdapterDescriptor[],
  Defs extends Record<string, SmsTemplateDefinition<D>> = Record<string, SmsTemplateDefinition<D>>,
> = Readonly<{
  descriptors: D;
  definitions: Defs;
  names: readonly (keyof Defs & string)[];
  get(name: string): ResolvedSmsTemplate | undefined;
  /** Names of templates that have no mapping for provider `type`. */
  unmappedFor(type: string): string[];
}>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any template set, whatever its definitions
export type AnySmsTemplates = SmsTemplates<readonly AnySmsAdapterDescriptor[], any>;

/**
 * Register the project's templates module to type `enqueueSms`:
 * `declare module "@nexload-sdk/sms" { interface SmsRegister { templates: typeof templates } }`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by the host through declaration merging
export interface SmsRegister {}

export type RegisteredSmsTemplates = SmsRegister extends { templates: infer T extends AnySmsTemplates } ? T : AnySmsTemplates;

type DefsOf<T> = T extends { definitions: infer Defs } ? Defs : never;
type TokenNames<Def> = Def extends { tokens: readonly (infer K)[] } ? K & string : never;
type OptionalNames<Def> = Def extends { optional: readonly (infer O)[] } ? O & string : never;

export type SmsTokens<Def> = { [K in Exclude<TokenNames<Def>, OptionalNames<Def>>]: string } & { [K in OptionalNames<Def>]?: string };

type LooseSmsMessageInput = { template: string; to: string; tokens: Readonly<Record<string, string>> };

/** What `enqueueSms` and `sendNow` take: a template name, a receptor and that template's tokens. */
export type SmsMessageInput<T extends AnySmsTemplates = RegisteredSmsTemplates> = string extends keyof DefsOf<T>
  ? LooseSmsMessageInput
  : { [N in keyof DefsOf<T> & string]: { template: N; to: string; tokens: SmsTokens<DefsOf<T>[N]> } }[keyof DefsOf<T> & string];

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
const TOKEN_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

function resolveTemplate(name: string, def: SmsTemplateDefinition, byType: ReadonlyMap<string, AnySmsAdapterDescriptor>): ResolvedSmsTemplate {
  const fail: (reason: string) => never = (reason) => {
    throw new TypeError(`defineSmsTemplates: template "${name}" ${reason}`);
  };

  if (!NAME_PATTERN.test(name)) fail("must be kebab-case");

  const tokens = [...(def.tokens ?? [])];
  const optional = [...(def.optional ?? [])];

  if (tokens.length === 0) fail("needs at least one token");
  if (new Set(tokens).size !== tokens.length) fail("repeats a token");
  for (const token of tokens) if (!TOKEN_PATTERN.test(token)) fail(`has an invalid token name "${token}"`);
  for (const token of optional) if (!tokens.includes(token)) fail(`marks "${token}" optional but does not declare it`);

  const shape: SmsTemplateShape = { name, tokens: Object.freeze(tokens), optional: Object.freeze(optional) };
  const providers: Record<string, unknown> = {};

  for (const [type, entry] of Object.entries(def.providers ?? {})) {
    const descriptor = byType.get(type);

    if (!descriptor) fail(`maps unknown provider type "${type}"`);

    const parsed = descriptor.mapping.safeParse(entry);

    if (!parsed.success) fail(`has an invalid ${type} mapping`);

    const problem = descriptor.checkTemplate?.(shape, parsed.data);

    if (problem !== undefined) fail(`does not fit ${type}: ${problem}`);
    providers[type] = parsed.data;
  }

  return Object.freeze({ ...shape, sensitive: def.sensitive === true, providers: Object.freeze(providers) });
}

/**
 * Defines the project's templates once, in a module both CMS and API import. Every mapping is validated against its
 * descriptor here, so a typo fails at startup. Import descriptors only, never adapter implementations.
 */
export function defineSmsTemplates<const D extends readonly AnySmsAdapterDescriptor[], const Defs extends Record<string, SmsTemplateDefinition<D>>>(
  descriptors: D,
  definitions: Defs,
): SmsTemplates<D, Defs> {
  const byType = new Map<string, AnySmsAdapterDescriptor>();

  for (const descriptor of descriptors) {
    if (byType.has(descriptor.type)) throw new TypeError(`defineSmsTemplates: duplicate provider type "${descriptor.type}"`);
    byType.set(descriptor.type, descriptor);
  }

  const resolved = new Map<string, ResolvedSmsTemplate>();

  for (const [name, def] of Object.entries(definitions)) resolved.set(name, resolveTemplate(name, def as SmsTemplateDefinition, byType));

  return Object.freeze({
    descriptors,
    definitions,
    names: Object.freeze([...resolved.keys()]) as readonly (keyof Defs & string)[],
    get: (name: string) => resolved.get(name),
    unmappedFor: (type: string) => [...resolved.values()].filter((template) => !Object.hasOwn(template.providers, type)).map((template) => template.name),
  });
}

function tokenText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);

  return undefined;
}

/**
 * Checks tokens against a template and returns every template token as a string; an absent optional token is `""`.
 * Throws `SmsError("INVALID_TOKENS", { template, missing, unknown })`. Values are never part of the error.
 */
export function checkTokens(template: SmsTemplateShape, input: unknown): Record<string, string> {
  const source = input !== null && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const unknown = Object.keys(source).filter((key) => !template.tokens.includes(key));
  const missing: string[] = [];
  const tokens: Record<string, string> = {};

  for (const name of template.tokens) {
    const value = source[name];
    const text = tokenText(value);

    if (text !== undefined && text.trim() !== "") tokens[name] = text;
    else if (template.optional.includes(name) && (value === undefined || value === null || text !== undefined)) tokens[name] = "";
    else missing.push(name);
  }

  if (missing.length > 0 || unknown.length > 0) throw new SmsError("INVALID_TOKENS", { template: template.name, missing, unknown });

  return tokens;
}

/** The tokens with every value replaced by `"[redacted]"`, for logs of sensitive templates. */
export function redactTokens(tokens: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.keys(tokens).map((name) => [name, "[redacted]"]));
}
```

  Add to `src/index.ts`: `export * from "./core/templates.js";`

  If an ESLint rule name in the two `eslint-disable` comments does not exist in the shared config (lint reports
  "Definition for rule ... was not found"), replace it with the rule ESLint actually reports, or drop the comment.

- [ ] **Step 6: Run the tests.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms lint`
  Expected: unit tests `fail 0`; both `tsc` runs exit 0 (every `@ts-expect-error` is used); lint 0.

- [ ] **Step 7: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/core/templates.ts packages/sms/src/index.ts packages/sms/package.json packages/sms/test/unit/templates.test.mjs packages/sms/test/types && git commit -m "feat(sms): add typed templates with per-provider mapping

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 5: `smsContract`

**Files:**
- Create: `packages/sms/src/contract/schemas.ts`, `packages/sms/src/contract/index.ts`,
  `packages/sms/test/unit/contract.test.mjs`
- Modify: `packages/sms/src/index.ts`

**Interfaces:** Consumes `SmsErrorCode`. Produces `smsContract` with operations `sms.claimMessages`,
`sms.reportMessage`, `sms.getActiveProvider`, `sms.recordImmediate`, and the schemas below.

- [ ] **Step 1: Write the failing test** `test/unit/contract.test.mjs` (pattern of payment's `contract.test.mjs`):

```js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { smsContract } from "../../dist/index.js";

const ops = smsContract.sms;
const now = "2026-12-14T10:00:00.000Z";
const report = { messageId: "1", claimedAt: now, providerId: "p", providerType: "mock" };
const immediate = { template: "otp", receptor: "09121234567", tokens: { token: "1" }, providerId: "p", providerType: "mock" };

const cases = {
  claimMessages: [{ limit: 10, leaseMs: 60_000 }, { limit: 51, leaseMs: 60_000 }],
  reportMessage: [{ ...report, result: { outcome: "sent", providerMessageId: "m" } }, { ...report, result: { outcome: "retry" } }],
  getActiveProvider: [{}, null],
  recordImmediate: [{ ...immediate, result: { outcome: "failed", code: "PROVIDER_ERROR" } }, { ...immediate, result: { outcome: "retry", code: "X" } }],
};

for (const [name, [good, bad]] of Object.entries(cases)) {
  test(`${name} input accepts valid and rejects invalid`, () => {
    assert.ok(ops[name], `${name} missing`);
    assert.equal(ops[name].input.safeParse(good).success, true);
    assert.equal(ops[name].input.safeParse(bad).success, false);
  });
}

test("exactly four prefixed operations", () => {
  assert.deepEqual(Object.keys(smsContract), ["sms"]);
  assert.deepEqual(Object.keys(ops).sort(), Object.keys(cases).sort());
});

test("claimMessages output carries the provider once, or null", () => {
  const provider = { providerId: "p", providerType: "mock", sealedCredentials: "x" };
  const message = { messageId: "1", template: "otp", receptor: "09121234567", tokens: { token: "1" }, tries: 0, claimedAt: now };

  assert.equal(ops.claimMessages.output.safeParse({ provider, messages: [message] }).success, true);
  assert.equal(ops.claimMessages.output.safeParse({ provider: null, messages: [] }).success, true);
  assert.equal(ops.claimMessages.output.safeParse({ provider, messages: [{ ...message, claimedAt: undefined }] }).success, false);
});

test("operation errors carry HTTP statuses", () => {
  assert.equal(ops.reportMessage.errors.MESSAGE_NOT_FOUND.status, 404);
  assert.equal(ops.getActiveProvider.errors.NO_ACTIVE_PROVIDER.status, 409);
  assert.equal(ops.recordImmediate.errors.TEMPLATE_UNKNOWN.status, 422);
  assert.equal(ops.recordImmediate.errors.INVALID_RECEPTOR.status, 422);
});

test("root entry does not import payload", async () => {
  const src = await readFile(new URL("../../dist/index.js", import.meta.url), "utf8");

  assert.doesNotMatch(src, /from\s*["']payload["']/);
});
```

- [ ] **Step 2: Run it to see it fail.** Run: `pnpm -C packages/sms test` — Expected: FAIL (`smsContract` missing).

- [ ] **Step 3: Implement `src/contract/schemas.ts`.**

```ts
import { z } from "zod";

export const MessageStatusSchema = z.enum(["queued", "claimed", "sent", "failed"]);

export const TokensSchema = z.record(z.string(), z.string());

/** The active provider as API needs it. `sealedCredentials` is the JWE token, never opened by CMS. */
export const ProviderSchema = z.object({
  providerId: z.string(),
  providerType: z.string(),
  sender: z.string().optional(),
  sealedCredentials: z.string().nullable(),
});

export const ClaimedMessageSchema = z.object({
  messageId: z.string(),
  template: z.string(),
  receptor: z.string(),
  tokens: TokensSchema,
  tries: z.number().int().nonnegative(),
  /** The lease this claim holds; `reportMessage` must send it back. */
  claimedAt: z.iso.datetime(),
});

const failureCode = z.string().min(1).max(100);
const sent = z.object({ outcome: z.literal("sent"), providerMessageId: z.string().max(200).optional(), providerData: z.unknown().optional() });
const failed = z.object({ outcome: z.literal("failed"), code: failureCode });

export const ReportResultSchema = z.discriminatedUnion("outcome", [sent, failed, z.object({ outcome: z.literal("retry"), code: failureCode })]);

export const ImmediateResultSchema = z.discriminatedUnion("outcome", [sent, failed]);
```

- [ ] **Step 4: Implement `src/contract/index.ts`.** Copy the structure of `packages/payment/src/contract/index.ts`
  (`ErrorDefinition`, `errorDefinitions`, `errorsFor`), with `PaymentErrorCode` → `SmsErrorCode` and:

```ts
const errorDefinitions: Record<SmsErrorCode, ErrorDefinition> = {
  INVALID_CREDENTIALS: { message: "SMS provider credentials are invalid.", status: 422 },
  SEAL_INVALID: { message: "Sealed credentials are invalid.", status: 422 },
  SEAL_KEY_UNKNOWN: { message: "Seal key is unknown.", status: 422 },
  NO_ACTIVE_PROVIDER: { message: "No SMS provider is active.", status: 409 },
  PROVIDER_UNMAPPED: { message: "A template has no mapping for this provider type.", status: 409 },
  PROVIDER_ERROR: { message: "SMS provider returned an error.", status: 502 },
  PROVIDER_TIMEOUT: { message: "SMS provider did not answer in time.", status: 504 },
  INVALID_RECEPTOR: { message: "Receptor is not a valid mobile number.", status: 422 },
  INVALID_TOKENS: { message: "Template tokens are missing or unknown.", status: 422 },
  TEMPLATE_UNKNOWN: { message: "SMS template is unknown.", status: 422 },
  MESSAGE_NOT_FOUND: { message: "SMS message not found.", status: 404 },
  INVALID_TRANSITION: { message: "Status transition is not allowed.", status: 409 },
};

export const smsContract = defineCMSOperations({
  sms: {
    claimMessages: operation({
      input: z.object({ limit: z.number().int().min(1).max(50), leaseMs: z.number().int().positive() }),
      output: z.object({ provider: ProviderSchema.nullable(), messages: z.array(ClaimedMessageSchema) }),
    }),
    reportMessage: operation({
      input: z.object({ messageId: z.string(), claimedAt: z.iso.datetime(), providerId: z.string(), providerType: z.string(), result: ReportResultSchema }),
      output: z.object({ status: MessageStatusSchema }),
      errors: errorsFor("MESSAGE_NOT_FOUND"),
    }),
    getActiveProvider: operation({
      input: z.object({}),
      output: ProviderSchema,
      errors: errorsFor("NO_ACTIVE_PROVIDER"),
    }),
    recordImmediate: operation({
      input: z.object({ template: z.string(), receptor: z.string(), tokens: TokensSchema, providerId: z.string(), providerType: z.string(), result: ImmediateResultSchema }),
      output: z.object({ messageId: z.string() }),
      errors: errorsFor("TEMPLATE_UNKNOWN", "INVALID_RECEPTOR"),
    }),
  },
});
```

  Keep `export * from "./schemas.js";` at the top like payment. Add to `src/index.ts`: `export * from "./contract/index.js";`

- [ ] **Step 5: Run the tests.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms lint` — Expected: PASS.

- [ ] **Step 6: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/contract packages/sms/src/index.ts packages/sms/test/unit/contract.test.mjs && git commit -m "feat(sms): add smsContract operations

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Contract runner (`./testing`) and mock adapter

**Files:**
- Create: `packages/sms/src/server/adapters/mock.ts`, `packages/sms/test/unit/mock-contract.test.mjs`
- Modify: `packages/sms/src/testing/index.ts` (replace placeholder), `packages/sms/src/server/adapters/index.ts`
  (replace placeholder)

**Interfaces:**
- Consumes: `defineSmsAdapter`, `defineSmsAdapterDescriptor`, `mockSmsDescriptor`, `SmsAdapter`, `SmsAdapterContext`,
  `isSmsError`, `SmsError`, `maskReceptor`.
- Produces:

```ts
runSmsAdapterContract(t: typeof nodeTest, options: { adapter: SmsAdapter; credentials: unknown; mapping: unknown; fixtures: SmsAdapterFixture[] }): void
type SmsAdapterFixture = { name: string; ctx?: Partial<Omit<SmsAdapterContext, "credentials" | "fetch" | "signal" | "logger">>;
  http?: Array<{ method: string; url: string; body?: string; response: { status: number; body: unknown } }>;
  expect?: Record<string, unknown>; expectError?: { code: string } }
mockSmsAdapter(options?: MockSmsAdapterOptions): SmsAdapter
type MockSmsScenario = "sent" | "failed" | "throw" | "timeout"
type MockSentSms = { receptor: string; template: string; mapping: { template: string }; tokens: Record<string, string>; sender?: string }
type MockSmsAdapterOptions = { outbox?: MockSentSms[]; scenarios?: Record<string, MockSmsScenario> }  // scenarios keyed by receptor
```

- [ ] **Step 1: Write the failing test** `test/unit/mock-contract.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { logger } from "@nexload-sdk/logger";

import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { runSmsAdapterContract } from "../../dist/testing/index.js";

runSmsAdapterContract(test, {
  adapter: mockSmsAdapter({ scenarios: { "09120000001": "failed", "09120000002": "throw" } }),
  credentials: { apiKey: "mock-secret-key" },
  mapping: { template: "otp" },
  fixtures: [
    { name: "sends", expect: { status: "sent", messageId: "mock-1" } },
    { name: "failed scenario is permanent", ctx: { receptor: "09120000001" }, expect: { status: "failed", failureCode: "INVALID_RECEPTOR" } },
    { name: "throw scenario is transient", ctx: { receptor: "09120000002" }, expectError: { code: "PROVIDER_ERROR" } },
  ],
});

const ctx = (overrides = {}) => ({
  credentials: { apiKey: "k" },
  mapping: { template: "notice" },
  template: { name: "notice", tokens: ["token", "token10"], optional: ["token10"] },
  receptor: "09121234567",
  tokens: { token: "A", token10: "" },
  fetch: () => assert.fail("mock must not call the network"),
  signal: AbortSignal.timeout(1000),
  logger,
  ...overrides,
});

test("outbox records what was sent", async () => {
  const outbox = [];
  const adapter = mockSmsAdapter({ outbox });

  await adapter.send(ctx({ sender: "1000" }));
  assert.deepEqual(outbox, [{ receptor: "09121234567", template: "notice", mapping: { template: "notice" }, tokens: { token: "A", token10: "" }, sender: "1000" }]);
});

test("timeout scenario waits for the deadline", async () => {
  const adapter = mockSmsAdapter({ scenarios: { "09121234567": "timeout" } });

  await assert.rejects(adapter.send(ctx({ signal: AbortSignal.timeout(20) })), { name: "TimeoutError" });
});

test("runner rejects an unexpected HTTP call and a fixture that sets both expectations", async () => {
  const { runSmsAdapterContract: run } = await import("../../dist/testing/index.js");
  const results = [];
  const fake = (name, fn) => results.push({ name, fn });

  run(fake, { adapter: mockSmsAdapter(), credentials: { apiKey: "k" }, mapping: { template: "a" }, fixtures: [{ name: "both", expect: {}, expectError: { code: "X" } }] });
  await assert.rejects(results.find((r) => r.name.endsWith(": both")).fn(), /both expect and expectError/);
});
```

- [ ] **Step 2: Run it to see it fail.** Run: `pnpm -C packages/sms test` — Expected: FAIL (missing exports).

- [ ] **Step 3: Implement `src/testing/index.ts`.** Adapt `packages/payment/src/testing/index.ts`: keep `getPath`,
  `collectStrings`; drop `assertVerifiedAmount` and `parseCallback` handling; rename to the sms types. Exact
  behavior:

```ts
import type { test as nodeTest } from "node:test";

import { logger } from "@nexload-sdk/logger";

import type { SmsAdapter, SmsAdapterContext, SmsTemplateShape } from "../adapter/types.js";

import { defineSmsAdapterDescriptor } from "../adapter/define.js";
import { isSmsError } from "../core/errors.js";

export type SmsAdapterFixture = {
  name: string;
  /** Overrides the default context: template `contract` with one token `token`, receptor `09120000000`, tokens `{ token: "1234" }`, the runner's mapping. */
  ctx?: Partial<Omit<SmsAdapterContext, "credentials" | "fetch" | "signal" | "logger">>;
  /** Expected HTTP calls, in order. `body`, when set, must equal the request body string exactly. Every call must be made. */
  http?: Array<{ method: string; url: string; body?: string; response: { status: number; body: unknown } }>;
  /** Dot paths into the `SendResult`. Mutually exclusive with `expectError`. */
  expect?: Record<string, unknown>;
  /** Passes only if `send` rejects with an `SmsError` of this code. */
  expectError?: { code: string };
};

export type RunSmsAdapterContractOptions = { adapter: SmsAdapter; credentials: unknown; mapping: unknown; fixtures: SmsAdapterFixture[] };

const DEFAULT_TEMPLATE: SmsTemplateShape = { name: "contract", tokens: ["token"], optional: [] };
```

  - `createReplayFetch(http)` returns `{ fetch, remaining: () => number }`; it compares method and URL like payment's,
    and when `next.body !== undefined` also requires `typeof init?.body === "string" && init.body === next.body`,
    else throws `Unexpected HTTP body for <METHOD> <url>`.
  - Registered tests, in order: `<type>: descriptor is valid` (`defineSmsAdapterDescriptor(adapter.descriptor)`),
    `<type>: credentials schema accepts fixture credentials`, `<type>: mapping schema accepts fixture mapping`,
    `<type>: redact leaks no credential value` (same as payment's), then one per fixture named `<type>: <fixture.name>`.
  - Per fixture: throw `Fixture sets both expect and expectError` when both are set; build the context:

```ts
const ctx: SmsAdapterContext = {
  credentials: adapter.descriptor.credentials.parse(credentials),
  mapping: adapter.descriptor.mapping.parse(fixture.ctx?.mapping ?? mapping),
  template: DEFAULT_TEMPLATE,
  receptor: "09120000000",
  tokens: { token: "1234" },
  ...fixture.ctx,
  fetch: replay.fetch,
  signal: AbortSignal.timeout(5000),
  logger,
};
```

  - `expectError`: the call must reject with `isSmsError(thrown) && thrown.code === fixture.expectError.code`
    (messages as payment's).
  - Otherwise: the result's `status` must be `sent` or `failed` (`failed` must carry a non-empty string
    `failureCode`), then every `expect` path must match (JSON comparison, payment's message format).
  - In both cases, after the call: `if (replay.remaining() > 0) throw new Error("Expected HTTP request was not made")`.

- [ ] **Step 4: Implement `src/server/adapters/mock.ts`.**

```ts
import { defineSmsAdapter } from "../../adapter/define.js";
import { mockSmsDescriptor } from "../../adapter/mock-descriptor.js";
import { SmsError } from "../../core/errors.js";
import { maskReceptor } from "../../core/receptor.js";

export type MockSmsScenario = "sent" | "failed" | "throw" | "timeout";

export type MockSentSms = { receptor: string; template: string; mapping: { template: string }; tokens: Record<string, string>; sender?: string };

export type MockSmsAdapterOptions = {
  /** Every accepted message is pushed here. */
  outbox?: MockSentSms[];
  /** Outcome per receptor (`09XXXXXXXXX`). Default `sent`. */
  scenarios?: Record<string, MockSmsScenario>;
};

const REDACTED_KEYS = new Set(["apiKey"]);

function redactValue(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(redactValue);
  if (raw === null || typeof raw !== "object") return raw;

  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, REDACTED_KEYS.has(key) ? "[redacted]" : redactValue(value)]));
}

/** Waits until `signal` aborts, then rejects with its reason: a provider that never answers. */
function hang(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

/** In-memory adapter for development and tests: never calls the network. Replaces `DISABLE_SMS`-style switches. */
export function mockSmsAdapter(options: MockSmsAdapterOptions = {}) {
  const scenarios = options.scenarios ?? {};
  let sequence = 0;

  return defineSmsAdapter(mockSmsDescriptor, {
    async send(ctx) {
      const scenario = scenarios[ctx.receptor] ?? "sent";

      if (scenario === "throw") throw new SmsError("PROVIDER_ERROR", { provider: "mock" });
      if (scenario === "timeout") return hang(ctx.signal);
      if (scenario === "failed") return { status: "failed", failureCode: "INVALID_RECEPTOR" };

      sequence += 1;
      options.outbox?.push({
        receptor: ctx.receptor,
        template: ctx.template.name,
        mapping: { template: ctx.mapping.template },
        tokens: { ...ctx.tokens },
        ...(ctx.sender === undefined ? {} : { sender: ctx.sender }),
      });
      ctx.logger.debug({ event: "sms.mock.recorded", template: ctx.template.name, receptor: maskReceptor(ctx.receptor) }, "Mock SMS recorded");

      return { status: "sent", messageId: `mock-${sequence}`, providerData: { accepted: true } };
    },
    redact: redactValue,
  });
}
```

  `src/server/adapters/index.ts`: `export { mockSmsAdapter, type MockSentSms, type MockSmsAdapterOptions, type MockSmsScenario } from "./mock.js";`

- [ ] **Step 5: Run the tests.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms lint` — Expected: PASS.

- [ ] **Step 6: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/testing/index.ts packages/sms/src/server/adapters packages/sms/test/unit/mock-contract.test.mjs && git commit -m "feat(sms): add adapter contract runner and mock adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Kavenegar adapter

**Files:**
- Create: `packages/sms/src/adapter/kavenegar-descriptor.ts`, `packages/sms/src/server/adapters/kavenegar.ts`,
  `packages/sms/test/unit/kavenegar.test.mjs`
- Modify: `packages/sms/src/index.ts`, `packages/sms/src/server/adapters/index.ts`

**Interfaces:** Produces `kavenegarDescriptor` (`.`), `kavenegarAdapter`, `sanitizeKavenegarToken(name: string,
value: string): string`, `KAVENEGAR_LOOKUP_URL(apiKey: string): string` (`./server/adapters`).

- [ ] **Step 1: Read the reference** `/Users/mm25zamanian/Codes/persianpartshop.ir/apps/cms/src/modules/sms/kavenegar-client.ts`
  (`sanitizeToken`, `sendKavenegarPattern`). Behavior to keep: Persian/Arabic digits to ASCII; control and zero-width
  characters (ZWNJ causes error 431) become spaces; `token`/`token2`/`token3` lose all whitespace; `token10` keeps at
  most 5 spaces and `token20` at most 8 (extra words dropped, D7).

- [ ] **Step 2: Write the failing test** `test/unit/kavenegar.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { defineSmsTemplates, kavenegarDescriptor } from "../../dist/index.js";
import { kavenegarAdapter, sanitizeKavenegarToken } from "../../dist/server/adapters/index.js";
import { runSmsAdapterContract } from "../../dist/testing/index.js";

const URL = "https://api.kavenegar.com/v1/kv-secret-key/verify/lookup.json";
const notice = { name: "notice", tokens: ["token", "token10"], optional: ["token10"] };
const ok = { return: { status: 200, message: "تایید شد" }, entries: [{ messageid: 8792343, status: 5, statustext: "در صف ارسال", receptor: "09120000000", message: "code 1234", cost: 120 }] };
const refused = (status) => ({ status, body: { return: { status, message: "x" }, entries: null } });

runSmsAdapterContract(test, {
  adapter: kavenegarAdapter,
  credentials: { apiKey: "kv-secret-key" },
  mapping: { pattern: "otp" },
  fixtures: [
    {
      name: "sent with Persian digits normalized",
      ctx: { tokens: { token: "۱۲۳۴" } },
      http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=1234", response: { status: 200, body: ok } }],
      expect: { status: "sent", messageId: "8792343" },
    },
    {
      name: "empty optional tokens are left out",
      ctx: { template: notice, tokens: { token: "A1", token10: "" } },
      http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=A1", response: { status: 200, body: ok } }],
      expect: { status: "sent" },
    },
    {
      name: "token10 keeps at most 5 spaces",
      ctx: { template: notice, tokens: { token: "x", token10: "a b c d e f g" } },
      http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=x&token10=a+b+c+d+e+f", response: { status: 200, body: ok } }],
      expect: { status: "sent" },
    },
    { name: "411 is INVALID_RECEPTOR", http: [{ method: "POST", url: URL, response: refused(411) }], expect: { status: "failed", failureCode: "INVALID_RECEPTOR" } },
    { name: "424 is TEMPLATE_UNKNOWN", http: [{ method: "POST", url: URL, response: refused(424) }], expect: { status: "failed", failureCode: "TEMPLATE_UNKNOWN" } },
    { name: "431 is INVALID_TOKENS", http: [{ method: "POST", url: URL, response: refused(431) }], expect: { status: "failed", failureCode: "INVALID_TOKENS" } },
    { name: "418 (credit) is transient", http: [{ method: "POST", url: URL, response: refused(418) }], expectError: { code: "PROVIDER_ERROR" } },
    { name: "a non-JSON 500 is transient", http: [{ method: "POST", url: URL, response: { status: 500, body: "oops" } }], expectError: { code: "PROVIDER_ERROR" } },
  ],
});

test("sanitizeKavenegarToken", () => {
  assert.equal(sanitizeKavenegarToken("token", "۱۲ ۳۴‌"), "1234");
  assert.equal(sanitizeKavenegarToken("token2", "a\nb\tc"), "abc");
  assert.equal(sanitizeKavenegarToken("token10", "علی‌رضا   محمدی"), "علی رضا محمدی");
  assert.equal(sanitizeKavenegarToken("token20", "1 2 3 4 5 6 7 8 9 10"), "1 2 3 4 5 6 7 8 9");
});

test("redact keeps only ids and statuses", () => {
  assert.deepEqual(kavenegarAdapter.redact(ok), { return: { status: 200 }, entries: [{ messageid: 8792343, status: 5, statustext: "در صف ارسال", cost: 120 }] });
  assert.equal(kavenegarAdapter.redact("text"), null);
});

test("templates must use Kavenegar token names and a required token", () => {
  const define = (def) => () => defineSmsTemplates([kavenegarDescriptor], { a: { ...def, providers: { kavenegar: { pattern: "a" } } } });

  assert.doesNotThrow(define({ tokens: ["token", "token10"], optional: ["token10"] }));
  assert.throws(define({ tokens: ["code"] }), /does not fit kavenegar/);
  assert.throws(define({ tokens: ["token", "token2"], optional: ["token"] }), /does not fit kavenegar/);
});
```

- [ ] **Step 3: Run it to see it fail.** Run: `pnpm -C packages/sms test` — Expected: FAIL (missing exports).

- [ ] **Step 4: Implement `src/adapter/kavenegar-descriptor.ts`.**

```ts
import { z } from "zod";

import { defineSmsAdapterDescriptor } from "./define.js";

/** Token names Kavenegar's `verify/lookup` accepts. */
export const KAVENEGAR_TOKEN_NAMES = ["token", "token2", "token3", "token10", "token20"] as const;

export const kavenegarDescriptor = defineSmsAdapterDescriptor({
  type: "kavenegar",
  credentials: z.object({ apiKey: z.string().min(1).describe("Kavenegar API key") }),
  mapping: z.object({ pattern: z.string().min(1) }),
  checkTemplate: (template) => {
    const allowed: readonly string[] = KAVENEGAR_TOKEN_NAMES;
    const unknown = template.tokens.filter((name) => !allowed.includes(name));

    if (unknown.length > 0) return `token names must be ${KAVENEGAR_TOKEN_NAMES.join(", ")} (got ${unknown.join(", ")})`;
    if (!template.tokens.includes("token") || template.optional.includes("token")) return "needs a required token named token";

    return undefined;
  },
});
```

- [ ] **Step 5: Implement `src/server/adapters/kavenegar.ts`.**

```ts
import { stripInvisible, toEnglishDigits } from "@nexload-sdk/persian";

import { defineSmsAdapter } from "../../adapter/define.js";
import { KAVENEGAR_TOKEN_NAMES, kavenegarDescriptor } from "../../adapter/kavenegar-descriptor.js";
import { SmsError, type SmsErrorCode } from "../../core/errors.js";

/** Kavenegar `verify/lookup`. The API key is a path segment: never log this URL. */
export const KAVENEGAR_LOOKUP_URL = (apiKey: string): string => `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/verify/lookup.json`;

/** Statuses that reject this message for good. Every other non-200 status is transient (thrown). */
const PERMANENT: Readonly<Record<number, SmsErrorCode>> = {
  400: "INVALID_TOKENS",
  406: "INVALID_TOKENS",
  411: "INVALID_RECEPTOR",
  413: "INVALID_TOKENS",
  422: "INVALID_TOKENS",
  424: "TEMPLATE_UNKNOWN",
  431: "INVALID_TOKENS",
  432: "INVALID_TOKENS",
};

const MAX_SPACES: Readonly<Record<string, number>> = { token10: 5, token20: 8 };
// eslint-disable-next-line no-control-regex -- control characters are exactly what is stripped
const CONTROL_OR_ZERO_WIDTH = /[\u0000-\u001F\u007F​-‏  ﻿]/g;

/** Makes a token acceptable to Kavenegar (error 431 otherwise). */
export function sanitizeKavenegarToken(name: string, value: string): string {
  const normalized = stripInvisible(toEnglishDigits(value)).replace(CONTROL_OR_ZERO_WIDTH, " ");
  const maxSpaces = MAX_SPACES[name];

  if (maxSpaces === undefined) return normalized.replace(/\s+/g, "");

  return normalized.trim().split(/\s+/).filter(Boolean).slice(0, maxSpaces + 1).join(" ");
}

type KavenegarBody = {
  return?: { status?: unknown; message?: unknown };
  entries?: Array<{ messageid?: unknown; status?: unknown; statustext?: unknown; cost?: unknown }> | null;
};

/** Keeps ids and statuses only: entries also hold the receptor and the message text (the OTP). */
function redactKavenegar(raw: unknown): unknown {
  if (raw === null || typeof raw !== "object") return null;

  const data = raw as KavenegarBody;

  return {
    return: { status: data.return?.status },
    entries: Array.isArray(data.entries) ? data.entries.map((entry) => ({ messageid: entry?.messageid, status: entry?.status, statustext: entry?.statustext, cost: entry?.cost })) : [],
  };
}

export const kavenegarAdapter = defineSmsAdapter(kavenegarDescriptor, {
  async send(ctx) {
    const body = new URLSearchParams({ receptor: ctx.receptor, template: ctx.mapping.pattern });

    for (const name of KAVENEGAR_TOKEN_NAMES) {
      const raw = ctx.tokens[name];
      const value = raw === undefined ? "" : sanitizeKavenegarToken(name, raw);

      if (value !== "") body.set(name, value);
    }

    const response = await ctx.fetch(KAVENEGAR_LOOKUP_URL(ctx.credentials.apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: body.toString(),
      signal: ctx.signal,
    });
    // A body that is not JSON (proxy error page) falls back to the HTTP status below.
    const data = (await response.json().catch(() => null)) as KavenegarBody | null;
    const status = typeof data?.return?.status === "number" ? data.return.status : response.status;

    if (status === 200) {
      const id = data?.entries?.[0]?.messageid;

      return { status: "sent", ...(id === undefined || id === null ? {} : { messageId: String(id) }), providerData: data };
    }

    const permanent = PERMANENT[status];

    if (permanent !== undefined) return { status: "failed", failureCode: permanent, providerData: data };

    throw new SmsError("PROVIDER_ERROR", { provider: "kavenegar", status });
  },
  redact: redactKavenegar,
});
```

  Exports: `src/index.ts` add `export { KAVENEGAR_TOKEN_NAMES, kavenegarDescriptor } from "./adapter/kavenegar-descriptor.js";`;
  `src/server/adapters/index.ts` add `export { KAVENEGAR_LOOKUP_URL, kavenegarAdapter, sanitizeKavenegarToken } from "./kavenegar.js";`

- [ ] **Step 6: Run the tests.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms lint` — Expected: PASS.

- [ ] **Step 7: Verify the endpoint against Kavenegar's docs.** Open `https://kavenegar.com/rest.html` (WebFetch or a
  browser) and confirm: URL `https://api.kavenegar.com/v1/{API-KEY}/verify/lookup.json`, parameters `receptor`,
  `template`, `token`, `token2`, `token3`, `token10`, `token20`, response `return.status` / `entries[].messageid`, and the
  status codes in D6. If anything differs, change only `KAVENEGAR_LOOKUP_URL`, `PERMANENT` or the parsing, update the
  fixtures, re-run Step 6, and record the difference for the final report.

- [ ] **Step 8: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/adapter/kavenegar-descriptor.ts packages/sms/src/server/adapters/kavenegar.ts packages/sms/src/server/adapters/index.ts packages/sms/src/index.ts packages/sms/test/unit/kavenegar.test.mjs && git commit -m "feat(sms): add Kavenegar adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Melipayamak adapter

**Files:**
- Create: `packages/sms/src/adapter/melipayamak-descriptor.ts`, `packages/sms/src/server/adapters/melipayamak.ts`,
  `packages/sms/test/unit/melipayamak.test.mjs`
- Modify: `packages/sms/src/index.ts`, `packages/sms/src/server/adapters/index.ts`

**Interfaces:** Produces `melipayamakDescriptor` (`.`), `melipayamakAdapter`, `sanitizeMelipayamakToken(value:
string): string`, `MELIPAYAMAK_SEND_URL` (`./server/adapters`).

- [ ] **Step 1: Verify the endpoint first.** Open `https://www.melipayamak.com/api/sendbybasenumber2/` (WebFetch or a
  browser; the PHP sample shows the REST form). While writing this plan the page documented:
  `POST https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber`, `application/x-www-form-urlencoded`, fields
  `username`, `password`, `text` (variables joined by `;` in template order), `to` (one number), `bodyId` (integer);
  success returns a recId, errors return the codes `-111…-1` and `0…35` listed there. The page did **not** show the REST
  JSON response; the adapter accepts `{ Value, RetStatus, StrRetStatus }` and a bare string. If the current docs
  differ (another URL, a JSON body, a different success rule), adapt only `MELIPAYAMAK_SEND_URL`, `parseBody`, `REC_ID`
  or `PERMANENT` below and the fixtures, and record what changed for the final report.

- [ ] **Step 2: Write the failing test** `test/unit/melipayamak.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { defineSmsTemplates, melipayamakDescriptor } from "../../dist/index.js";
import { melipayamakAdapter, sanitizeMelipayamakToken } from "../../dist/server/adapters/index.js";
import { runSmsAdapterContract } from "../../dist/testing/index.js";

const URL = "https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber";
const form = (text, bodyId = 123456) => `username=user1&password=mp-secret-key&to=09120000000&bodyId=${bodyId}&text=${text}`;
const recId = "2061123456789012345";
const answer = (Value) => ({ status: 200, body: { Value, RetStatus: 1, StrRetStatus: "Ok" } });
const three = { name: "three", tokens: ["token", "token10", "token2"], optional: ["token10"] };

runSmsAdapterContract(test, {
  adapter: melipayamakAdapter,
  credentials: { username: "user1", password: "mp-secret-key" },
  mapping: { bodyId: 123456 },
  fixtures: [
    { name: "sent (JSON body)", ctx: { tokens: { token: "۴۸۲۱" } }, http: [{ method: "POST", url: URL, body: form("4821"), response: answer(recId) }], expect: { status: "sent", messageId: recId } },
    { name: "sent (bare string body)", http: [{ method: "POST", url: URL, body: form("1234"), response: { status: 200, body: recId } }], expect: { status: "sent", messageId: recId } },
    {
      name: "an empty optional token keeps its slot",
      ctx: { template: three, tokens: { token: "a", token10: "", token2: "b" } },
      http: [{ method: "POST", url: URL, body: form("a%3B%3Bb"), response: answer(recId) }],
      expect: { status: "sent" },
    },
    {
      name: "mapping args set the order",
      ctx: { template: { name: "two", tokens: ["token", "token2"], optional: [] }, tokens: { token: "a", token2: "b" }, mapping: { bodyId: 7, args: ["token2", "token"] } },
      http: [{ method: "POST", url: URL, body: form("b%3Ba", 7), response: answer(recId) }],
      expect: { status: "sent" },
    },
    { name: "a semicolon inside a token does not split it", ctx: { tokens: { token: "x;y" } }, http: [{ method: "POST", url: URL, body: form("x%D8%9By"), response: answer(recId) }], expect: { status: "sent" } },
    { name: "-4 is TEMPLATE_UNKNOWN", http: [{ method: "POST", url: URL, response: answer("-4") }], expect: { status: "failed", failureCode: "TEMPLATE_UNKNOWN" } },
    { name: "18 is INVALID_RECEPTOR", http: [{ method: "POST", url: URL, response: answer("18") }], expect: { status: "failed", failureCode: "INVALID_RECEPTOR" } },
    { name: "2 (credit) is transient", http: [{ method: "POST", url: URL, response: answer("2") }], expectError: { code: "PROVIDER_ERROR" } },
    { name: "HTTP 500 is transient", http: [{ method: "POST", url: URL, response: { status: 500, body: "oops" } }], expectError: { code: "PROVIDER_ERROR" } },
  ],
});

test("sanitizeMelipayamakToken", () => {
  assert.equal(sanitizeMelipayamakToken(" ۱۲\n۳ "), "12 3");
  assert.equal(sanitizeMelipayamakToken("a;b"), "a؛b");
  assert.equal(sanitizeMelipayamakToken("می\u200cخواهم"), "می\u200cخواهم");
});

test("redact keeps the status fields only", () => {
  assert.deepEqual(melipayamakAdapter.redact({ Value: recId, RetStatus: 1, StrRetStatus: "Ok", extra: "x" }), { Value: recId, RetStatus: 1, StrRetStatus: "Ok" });
});

test("args must name template tokens", () => {
  const define = (args) => () => defineSmsTemplates([melipayamakDescriptor], { a: { tokens: ["token"], providers: { melipayamak: { bodyId: 1, args } } } });

  assert.doesNotThrow(define(["token"]));
  assert.throws(define(["nope"]), /does not fit melipayamak/);
});
```

- [ ] **Step 3: Run it to see it fail.** Run: `pnpm -C packages/sms test` — Expected: FAIL.

- [ ] **Step 4: Implement `src/adapter/melipayamak-descriptor.ts`.**

```ts
import { z } from "zod";

import { defineSmsAdapterDescriptor } from "./define.js";

export const melipayamakDescriptor = defineSmsAdapterDescriptor({
  type: "melipayamak",
  credentials: z.object({
    username: z.string().min(1).describe("Melipayamak panel username"),
    password: z.string().min(1).describe("Web service API key (accounts that require it refuse the panel password with -110)"),
  }),
  /** `bodyId`: the approved shared-line body. `args`: token order; default the template's `tokens` order. */
  mapping: z.object({ bodyId: z.number().int().positive(), args: z.array(z.string().min(1)).min(1).optional() }),
  checkTemplate: (template, mapping) => {
    const unknown = (mapping.args ?? []).filter((name) => !template.tokens.includes(name));

    return unknown.length > 0 ? `args name unknown tokens (${unknown.join(", ")})` : undefined;
  },
});
```

- [ ] **Step 5: Implement `src/server/adapters/melipayamak.ts`.**

```ts
import { stripInvisible, toEnglishDigits } from "@nexload-sdk/persian";

import { defineSmsAdapter } from "../../adapter/define.js";
import { melipayamakDescriptor } from "../../adapter/melipayamak-descriptor.js";
import { SmsError, type SmsErrorCode } from "../../core/errors.js";

/** Melipayamak REST "send by base service number" (shared line, approved body). Verify against its docs before changing. */
export const MELIPAYAMAK_SEND_URL = "https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber";

/** A recId. Every documented error code is at most 4 characters (`-111`), so 5+ digits is a success. */
const REC_ID = /^\d{5,}$/;

/** Codes that reject this message for good. Every other code (credentials, credit, limits, outages) is transient. */
const PERMANENT: Readonly<Record<number, SmsErrorCode>> = {
  [-10]: "INVALID_TOKENS",
  [-5]: "INVALID_TOKENS",
  [-4]: "TEMPLATE_UNKNOWN",
  [-2]: "INVALID_RECEPTOR",
  7: "INVALID_TOKENS",
  16: "INVALID_RECEPTOR",
  17: "INVALID_TOKENS",
  18: "INVALID_RECEPTOR",
  35: "INVALID_RECEPTOR",
};

// eslint-disable-next-line no-control-regex -- control characters are exactly what is stripped
const CONTROL = /[\u0000-\u001F\u007F]/g;

/** One `text` slot: ASCII digits, no control characters, and no `;` (it separates slots; replaced by the Persian `؛`). */
export function sanitizeMelipayamakToken(value: string): string {
  return stripInvisible(toEnglishDigits(value)).replace(CONTROL, " ").replaceAll(";", "؛").replace(/\s+/g, " ").trim();
}

type MelipayamakBody = { Value?: unknown; RetStatus?: unknown; StrRetStatus?: unknown };

/** The REST answer as `{ Value, ... }`. A bare number is kept as text: a 19-digit recId does not fit a JS number. */
function parseBody(raw: string): MelipayamakBody {
  const text = raw.trim();

  if (/^-?\d+$/.test(text)) return { Value: text };

  try {
    const parsed: unknown = JSON.parse(text);

    return parsed !== null && typeof parsed === "object" ? (parsed as MelipayamakBody) : { Value: parsed };
  } catch {
    // Not JSON: the body is the value itself, possibly quoted.
    return { Value: text.replace(/^"|"$/g, "") };
  }
}

export const melipayamakAdapter = defineSmsAdapter(melipayamakDescriptor, {
  async send(ctx) {
    const text = (ctx.mapping.args ?? ctx.template.tokens).map((name) => sanitizeMelipayamakToken(ctx.tokens[name] ?? "")).join(";");
    const response = await ctx.fetch(MELIPAYAMAK_SEND_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ username: ctx.credentials.username, password: ctx.credentials.password, to: ctx.receptor, bodyId: String(ctx.mapping.bodyId), text }).toString(),
      signal: ctx.signal,
    });
    const data = parseBody(await response.text());

    if (!response.ok) throw new SmsError("PROVIDER_ERROR", { provider: "melipayamak", status: response.status });

    const value = String(data.Value ?? "").trim();

    if (REC_ID.test(value)) return { status: "sent", messageId: value, providerData: data };

    const code = Number(value);
    const permanent = Number.isInteger(code) ? PERMANENT[code] : undefined;

    if (permanent !== undefined) return { status: "failed", failureCode: permanent, providerData: data };

    throw new SmsError("PROVIDER_ERROR", { provider: "melipayamak", ...(Number.isInteger(code) ? { code } : {}) });
  },
  redact: (raw) => {
    if (raw === null || typeof raw !== "object") return null;

    const { Value, RetStatus, StrRetStatus } = raw as MelipayamakBody;

    return { Value, RetStatus, StrRetStatus };
  },
});
```

  Note: the empty-string `Value` case gives `Number("") === 0` → code `0` (wrong credentials) → transient. That is
  intended.

  Exports: `src/index.ts` add `export { melipayamakDescriptor } from "./adapter/melipayamak-descriptor.js";`;
  `src/server/adapters/index.ts` add
  `export { MELIPAYAMAK_SEND_URL, melipayamakAdapter, sanitizeMelipayamakToken } from "./melipayamak.js";`

- [ ] **Step 6: Run the tests.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms lint` — Expected: PASS.

- [ ] **Step 7: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/adapter/melipayamak-descriptor.ts packages/sms/src/server/adapters/melipayamak.ts packages/sms/src/server/adapters/index.ts packages/sms/src/index.ts packages/sms/test/unit/melipayamak.test.mjs && git commit -m "feat(sms): add Melipayamak adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 9: `smsPlugin`, collections and `enqueueSms`

**Files:**
- Create: `packages/sms/src/payload/options.ts`, `src/payload/access.ts`, `src/payload/runtime.ts`,
  `src/payload/plugin.ts`, `src/payload/collections/shared.ts`, `src/payload/collections/fields.ts`,
  `src/payload/collections/admin-components.ts`, `src/payload/collections/providers.ts`,
  `src/payload/collections/messages.ts`, `src/payload/messages/rows.ts`, `src/payload/messages/enqueue.ts`,
  `src/payload/operations/index.ts` (stub handlers, replaced in Task 10), `src/payload/operations/get-active-provider.ts`,
  `test/integration/templates.mjs`, `test/integration/fixture.mjs`, `test/integration/plugin.test.mjs`,
  `test/integration/providers.test.mjs`, `test/integration/enqueue.test.mjs`
- Modify: `packages/sms/src/payload/index.ts` (replace placeholder), `packages/sms/src/payload/client/helpers.ts`
  (add the `SavedFilter` type only; the rest comes in Task 11)

**Interfaces:**
- Consumes: Tasks 2–5 (`SmsError`, `normalizeReceptor`, `checkTokens`, `AnySmsTemplates`, `SmsMessageInput`,
  `RegisteredSmsTemplates`, `smsContract`, `SMS_SEAL_PURPOSE`, `AnySmsAdapterDescriptor`).
- Produces:

```ts
smsPlugin(options: SmsPluginOptions): Plugin
type SmsPluginOptions = { sealPublicKey: string; serviceToken: string; isAdmin: (req: PayloadRequest) => boolean;
  providerTypes: readonly AnySmsAdapterDescriptor[]; templates: AnySmsTemplates;
  retry?: { maxTries?: number; baseDelayMs?: number }; logger?: Logger }
type ResolvedSmsOptions = Readonly<{ sealPublicKey; serviceToken; isAdmin; providerTypes; templates; maxTries: number; baseDelayMs: number; logger: Logger }>
enqueueSms<T extends AnySmsTemplates = RegisteredSmsTemplates>(req: PayloadRequest, input: SmsMessageInput<T>): Promise<EnqueueSmsResult>
type EnqueueSmsResult = { queued: true; id: string } | { queued: false; reason: "invalid-receptor" }
PROVIDERS_SLUG = "sms-providers"; MESSAGES_SLUG = "sms-messages"
type MessageStatus = "queued" | "claimed" | "sent" | "failed"
type StoredMessage (rows.ts); loadMessage(req, id): Promise<StoredMessage | undefined>; providerRef(req, providerId: string): Promise<string | number | null>
type ActiveProvider = { providerId: string; providerType: string; sender?: string; sealedCredentials: string | null }
readActiveProvider(req): Promise<ActiveProvider | undefined>
```

- [ ] **Step 1: Write the integration fixture.** `test/integration/templates.mjs`:

```js
import { z } from "zod";

import { defineSmsAdapterDescriptor, defineSmsTemplates, mockSmsDescriptor } from "../../dist/index.js";

/** A provider type no template maps: activating it is refused. */
export const otherDescriptor = defineSmsAdapterDescriptor({
  type: "other",
  credentials: z.object({ apiKey: z.string().min(1) }),
  mapping: z.object({ id: z.string().min(1) }),
});

export const providerTypes = [mockSmsDescriptor, otherDescriptor];

export const templates = defineSmsTemplates(providerTypes, {
  otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" } } },
  notice: { tokens: ["token", "token10"], optional: ["token10"], providers: { mock: { template: "notice" } } },
});
```

  `test/integration/fixture.mjs`: start from `packages/payment/test/integration/fixture.mjs` plus the helpers of
  `packages/payment/test/integration/verify-helpers.mjs` (`adminPost`, `setColumns`, `destroy`, `operationCode`), and
  shape it as follows (copy `createUser` and `callEndpoint` verbatim):

```js
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, createLocalReq, createPayloadRequest, getPayload } from "payload";

import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import { isSmsError, smsContract } from "../../dist/index.js";
import { enqueueSms, smsPlugin } from "../../dist/payload/index.js";

import { providerTypes, templates } from "./templates.mjs";

const OPERATIONS_BASE_PATH = "/api/operations";

/**
 * Boots Payload on SQLite with the sms plugin, a `users` auth collection (admins carry `roles: ["admin"]`), one admin
 * and one customer. `transactions: false` runs SQLite on one connection so concurrent writes interleave.
 */
export async function setup({ transactions = true, pluginOptions = {} } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "sms-"));
  const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const serviceToken = randomBytes(32).toString("base64url");
  const log = createTestLogger({ level: "debug" });
  const config = await buildConfig({
    secret: "x".repeat(32),
    db: sqliteAdapter({ client: { url: `file:${path.join(dir, "db.sqlite")}` }, ...(transactions ? { transactionOptions: {} } : {}) }),
    collections: [{ slug: "users", auth: true, fields: [{ name: "roles", type: "select", hasMany: true, options: ["admin", "customer"] }] }],
    plugins: [
      smsPlugin({
        sealPublicKey: keys.publicKey,
        serviceToken,
        isAdmin: (req) => Boolean(req.user?.roles?.includes("admin")),
        providerTypes,
        templates,
        logger: log.logger,
        ...pluginOptions,
      }),
    ],
  });
  const payload = await getPayload({ config, key: `sms-${randomBytes(6).toString("hex")}` });
  const admin = await createUser(payload, "admin@example.com", ["admin"]);
  const customer = await createUser(payload, "customer@example.com", ["customer"]);
  let seq = 0;

  const h = {
    payload, keys, serviceToken, admin, customer, logs: log.entries, logger: log.logger,
    client: serviceClient(payload, serviceToken),
    anonymous: createOperationsClient({ baseURL: "http://localhost:3000", basePath: OPERATIONS_BASE_PATH, operations: smsContract, fetch: (url, init) => callEndpoint(payload, url, init) }),
    req: () => createLocalReq({}, payload),
    find: (collection, where = {}) => payload.find({ collection, where, depth: 0, limit: 0, pagination: false }).then((r) => r.docs),
    message: (id) => payload.findByID({ collection: "sms-messages", id, depth: 0 }),
    /** Creates a provider with sealed credentials (Local API: the hook seals the object). */
    async provider({ type = "mock", isActive = true, apiKey = "mock-secret-key", sender } = {}) {
      seq += 1;

      return payload.create({ collection: "sms-providers", data: { type, title: `${type}-${seq}`, isActive, ...(sender ? { sender } : {}), credentialsInput: { apiKey } }, depth: 0 });
    },
    async enqueue(input) {
      return enqueueSms(await h.req(), input);
    },
    claim: (leaseMs = 60_000, limit = 50) => h.client.sms.claimMessages({ limit, leaseMs }),
    // adminPost(collection, action, id, user, body) and setColumns(collection, id, values): copy from payment's verify-helpers.mjs.
    async destroy() {
      await payload.destroy();
      await rm(dir, { recursive: true, force: true });
    },
  };

  return h;
}

/** An operations client that sends the service token on every call, as API holds it. */
export function serviceClient(payload, serviceToken) {
  return createOperationsClient({
    baseURL: "http://localhost:3000",
    basePath: OPERATIONS_BASE_PATH,
    operations: smsContract,
    baseInit: { headers: { Authorization: `Bearer ${serviceToken}` } },
    fetch: (url, init) => callEndpoint(payload, url, init),
  });
}

/** Matches an `SmsError` or a defined operation error by code. */
export const smsCode = (code) => (error) => {
  const actual = error?.code ?? error?.cause?.code;

  assert.equal(actual === code || (isSmsError(error) && error.code === code), true, `expected ${code}, got ${error?.name} ${actual} ${error?.message}`);

  return true;
};
```

- [ ] **Step 2: Write the failing integration tests.**

  `test/integration/plugin.test.mjs`:

```js
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { mockSmsDescriptor } from "../../dist/index.js";
import { smsPlugin } from "../../dist/payload/index.js";

import { setup } from "./fixture.mjs";
import { providerTypes, templates } from "./templates.mjs";

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const valid = { sealPublicKey: keys.publicKey, serviceToken: "s".repeat(32), isAdmin: () => false, providerTypes, templates };

test("plugin options are validated at config time", () => {
  assert.equal(typeof smsPlugin(valid), "function");

  const invalid = [
    { isAdmin: undefined },
    { serviceToken: "short" },
    { sealPublicKey: "not-a-key" },
    { sealPublicKey: keys.privateKey },
    { providerTypes: [] },
    { providerTypes: [mockSmsDescriptor, mockSmsDescriptor] },
    { templates: {} },
    { retry: { maxTries: 0 } },
    { retry: { maxTries: 1.5 } },
    { retry: { baseDelayMs: 0 } },
  ];

  for (const override of invalid) assert.throws(() => smsPlugin({ ...valid, ...override }), TypeError, JSON.stringify(Object.keys(override)));
});

test("plugin adds both collections and the prefixed operations; a call without the token is refused", async () => {
  const h = await setup();

  try {
    assert.ok(h.payload.collections["sms-providers"]);
    assert.ok(h.payload.collections["sms-messages"]);
    assert.ok(h.payload.config.endpoints.some((endpoint) => /claim-?messages/i.test(endpoint.path)));
    await assert.rejects(h.anonymous.sms.claimMessages({ limit: 1, leaseMs: 1000 }));
    assert.ok(h.logs.some((entry) => entry.event === "sms.service_token.rejected"));
  } finally {
    await h.destroy();
  }
});
```

  `test/integration/providers.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { setup, smsCode } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

test("no active provider: getActiveProvider is NO_ACTIVE_PROVIDER", async () => {
  await assert.rejects(h.client.sms.getActiveProvider({}), smsCode("NO_ACTIVE_PROVIDER"));
});

test("credentials are sealed and never readable through Payload", async () => {
  const created = await h.provider({ isActive: false, apiKey: "secret-key-123" });
  const read = await h.payload.findByID({ collection: "sms-providers", id: created.id, depth: 0 });
  const raw = await h.payload.db.find({ collection: "sms-providers", where: { id: { equals: created.id } }, pagination: false });

  assert.equal(read.hasCredentials, true);
  assert.equal(read.sealedCredentials, undefined);
  assert.equal(read.credentialsInput, undefined);
  assert.match(raw.docs[0].sealedCredentials, /^eyJ/);
  assert.doesNotMatch(raw.docs[0].sealedCredentials, /secret-key-123/);
});

test("activating a type some template does not map is PROVIDER_UNMAPPED", async () => {
  await assert.rejects(h.provider({ type: "other" }), (error) => {
    smsCode("PROVIDER_UNMAPPED")(error);
    assert.deepEqual(error.details, { type: "other", templates: ["otp", "notice"] });

    return true;
  });

  const inactive = await h.provider({ type: "other", isActive: false });

  await assert.rejects(h.payload.update({ collection: "sms-providers", id: inactive.id, data: { isActive: true } }), smsCode("PROVIDER_UNMAPPED"));
});

test("exactly one provider is active: activating one deactivates the others", async () => {
  const a = await h.provider();
  const b = await h.provider();
  const active = await h.find("sms-providers", { isActive: { equals: true } });

  assert.deepEqual(active.map((doc) => doc.id), [b.id]);
  assert.equal((await h.payload.findByID({ collection: "sms-providers", id: a.id })).isActive, false);

  const provider = await h.client.sms.getActiveProvider({});

  assert.equal(provider.providerId, String(b.id));
  assert.equal(provider.providerType, "mock");
  assert.match(provider.sealedCredentials, /^eyJ/);
});
```

  `test/integration/enqueue.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { commitTransaction, initTransaction, killTransaction } from "payload";

import { enqueueSms } from "../../dist/payload/index.js";

import { setup, smsCode } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

test("enqueueSms inserts on the request's transaction", async () => {
  const req = await h.req();

  await initTransaction(req);

  const result = await enqueueSms(req, { template: "notice", to: "+989121234567", tokens: { token: "A" } });

  await commitTransaction(req);
  assert.equal(result.queued, true);

  const row = await h.message(result.id);

  assert.equal(row.receptor, "09121234567");
  assert.deepEqual(row.tokens, { token: "A", token10: "" });
  assert.equal(row.status, "queued");
  assert.equal(row.mode, "queued");
  assert.equal(row.tries, 0);
  assert.equal(row.sensitive, false);
  assert.ok(Date.parse(row.nextAttemptAt) <= Date.now());
});

test("a rolled-back write leaves no message", async () => {
  const req = await h.req();

  await initTransaction(req);

  const result = await enqueueSms(req, { template: "notice", to: "09121234567", tokens: { token: "B" } });

  await killTransaction(req);
  assert.equal((await h.find("sms-messages", { id: { equals: result.id } })).length, 0);
});

test("an invalid receptor is reported, not queued", async () => {
  const before = (await h.find("sms-messages")).length;

  assert.deepEqual(await h.enqueue({ template: "notice", to: "021-1234", tokens: { token: "A" } }), { queued: false, reason: "invalid-receptor" });
  assert.equal((await h.find("sms-messages")).length, before);
});

test("unknown template and bad tokens throw", async () => {
  await assert.rejects(h.enqueue({ template: "nope", to: "09121234567", tokens: {} }), smsCode("TEMPLATE_UNKNOWN"));
  await assert.rejects(h.enqueue({ template: "notice", to: "09121234567", tokens: {} }), smsCode("INVALID_TOKENS"));
});

test("tokens of a sensitive template are hidden from access-checked reads", async () => {
  const otp = await h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
  const notice = await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "A" } });
  const asAdmin = (id) => h.payload.findByID({ collection: "sms-messages", id, depth: 0, overrideAccess: false, user: h.admin });

  assert.equal((await asAdmin(otp.id)).tokens, undefined);
  assert.equal((await asAdmin(otp.id)).sensitive, true);
  assert.deepEqual((await asAdmin(notice.id)).tokens, { token: "A", token10: "" });
  await assert.rejects(h.payload.findByID({ collection: "sms-messages", id: notice.id, overrideAccess: false, user: h.customer }));
});
```

- [ ] **Step 3: Run to see them fail.** Run: `pnpm -C packages/sms test:integration` — Expected: FAIL (`smsPlugin`
  is not exported).

- [ ] **Step 4: `src/payload/options.ts`.** Shape of payment's `resolvePaymentOptions`:

```ts
import type { PayloadRequest } from "payload";

import { type Logger, logger as rootLogger } from "@nexload-sdk/logger";
import { createSealer } from "@nexload-sdk/seal";

import type { AnySmsAdapterDescriptor } from "../adapter/types.js";
import type { AnySmsTemplates } from "../core/templates.js";

import { SMS_SEAL_PURPOSE } from "../core/seal.js";

export type SmsPluginOptions = {
  /** SPKI PEM of the API's seal public key (the same `NEXLOAD_SEAL_PUBLIC_KEY` payment uses). */
  sealPublicKey: string;
  /** Shared secret API sends as `Authorization: Bearer <serviceToken>`. At least 32 characters. */
  serviceToken: string;
  /** Decides who is an SMS admin. There is no default. */
  isAdmin: (req: PayloadRequest) => boolean;
  /** Provider descriptors offered in the panel. */
  providerTypes: readonly AnySmsAdapterDescriptor[];
  /** The shared templates module (`defineSmsTemplates`). */
  templates: AnySmsTemplates;
  /** Default 3 tries, 30 s base delay doubling per try. */
  retry?: { maxTries?: number; baseDelayMs?: number };
  logger?: Logger;
};

export type ResolvedSmsOptions = Readonly<{
  sealPublicKey: string;
  serviceToken: string;
  isAdmin: (req: PayloadRequest) => boolean;
  providerTypes: readonly AnySmsAdapterDescriptor[];
  templates: AnySmsTemplates;
  maxTries: number;
  baseDelayMs: number;
  logger: Logger;
}>;

const DEFAULT_MAX_TRIES = 3;
const DEFAULT_BASE_DELAY_MS = 30_000;
const MIN_SERVICE_TOKEN_LENGTH = 32;
```

  `resolveSmsOptions(options): ResolvedSmsOptions` throws `TypeError` with messages prefixed `smsPlugin`:
  `isAdmin` not a function → `"smsPlugin requires isAdmin."`; service token shorter than 32 →
  `` `smsPlugin requires a serviceToken of at least ${MIN_SERVICE_TOKEN_LENGTH} characters.` ``; `createSealer({ publicKey:
  sealPublicKey, purpose: SMS_SEAL_PURPOSE })` throws → `"smsPlugin: sealPublicKey must be an SPKI PEM public key."`
  (drop the seal error, as payment does); `providerTypes` not a non-empty array →
  `"smsPlugin requires at least one provider type."`; duplicate type →
  `` `smsPlugin: duplicate provider type "${type}".` ``; `templates?.get` or `templates?.unmappedFor` not a function →
  `"smsPlugin requires templates from defineSmsTemplates."`; `maxTries` not an integer ≥ 1 →
  `"smsPlugin: retry.maxTries must be a whole number of at least 1."`; `baseDelayMs` not > 0 →
  `"smsPlugin: retry.baseDelayMs must be positive."`. Returns `Object.freeze({ ..., providerTypes: [...providerTypes],
  logger: (options.logger ?? rootLogger).child({ module: "sms.payload" }) })`.

- [ ] **Step 5: `src/payload/access.ts`.** Copy `packages/payment/src/payload/access.ts`; `createAccess` takes
  `ResolvedSmsOptions` and returns only `{ admin, nobody }` (type `CollectionAccess` from `./collections/shared.js`).
  Keep `constantTimeEqual` and `hasServiceToken` verbatim.

- [ ] **Step 6: `src/payload/runtime.ts`.**

```ts
import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import type { AnySmsTemplates } from "../core/templates.js";

/** Key under `config.custom` where the plugin leaves what `enqueueSms` needs. */
export const SMS_RUNTIME_KEY = "nexloadSms";

export type SmsRuntime = { templates: AnySmsTemplates; logger: Logger };

export function smsRuntime(req: PayloadRequest): SmsRuntime {
  const runtime = (req.payload.config.custom as Record<string, unknown> | undefined)?.[SMS_RUNTIME_KEY] as SmsRuntime | undefined;

  if (!runtime) throw new TypeError("enqueueSms: smsPlugin is not installed in this Payload config.");

  return runtime;
}
```

- [ ] **Step 7: Collections.** `src/payload/collections/shared.ts`:

```ts
import type { Access } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import type { AnySmsAdapterDescriptor } from "../../adapter/types.js";
import type { AnySmsTemplates } from "../../core/templates.js";

export const ADMIN_GROUP = "SMS";

export type CollectionAccess = { admin: Access; nobody: Access };

export type CollectionContext = {
  access: CollectionAccess;
  providerTypes: readonly AnySmsAdapterDescriptor[];
  templates: AnySmsTemplates;
  sealPublicKey: string;
  logger: Logger;
};
```

  `src/payload/collections/fields.ts`: copy `readOnlyDate` and `jsonField` from payment's `collections/fields.ts`
  (not `moneyField`, not `ADMIN_GROUP`).

  `src/payload/collections/admin-components.ts`: copy payment's file with `CLIENT_ENTRY = "@nexload-sdk/sms/payload/client"`,
  keep `componentPath`, `actionField`, `savedFiltersComponent`; the only action field is:

```ts
/** Retry, on a failed message that is not sensitive (`POST /:id/retry`). */
export const messageRetryActionField = (): Field =>
  actionField("retryAction", "MessageRetryAction", (data) => data?.status === "failed" && data?.sensitive !== true);
```

  In `src/payload/client/helpers.ts` replace the placeholder with the saved filter type (Task 11 adds the rest of the
  file):

```ts
/**
 * Pure logic behind the admin components: no React, no Payload runtime. Safe in the browser.
 */

export type SavedFilter = { label: string; kind: "status"; status: "failed" | "queued" } | { label: string; kind: "today" };
```

  `src/payload/collections/providers.ts`:

```ts
import type { CollectionAfterChangeHook, CollectionBeforeChangeHook, CollectionConfig } from "payload";

import { sealedCredentialsField } from "@nexload-sdk/seal/payload";

import { SmsError } from "../../core/errors.js";
import { SMS_SEAL_PURPOSE } from "../../core/seal.js";
import { ADMIN_GROUP, type CollectionContext } from "./shared.js";

export const PROVIDERS_SLUG = "sms-providers";

type ProviderData = { type?: string; isActive?: boolean } | undefined;

/** Refuses to activate a provider whose type some template has no mapping for (spec: activation guard). */
function activationGuard({ templates }: CollectionContext): CollectionBeforeChangeHook {
  return ({ data, originalDoc, operation }) => {
    const previous = originalDoc as ProviderData;
    const type = (data as ProviderData)?.type ?? previous?.type;
    const isActive = (data as ProviderData)?.isActive ?? previous?.isActive;
    const activating = isActive === true && (operation === "create" || previous?.isActive !== true || type !== previous?.type);

    if (!activating || type === undefined) return data;

    const unmapped = templates.unmappedFor(type);

    if (unmapped.length > 0) throw new SmsError("PROVIDER_UNMAPPED", { type, templates: unmapped });

    return data;
  };
}

/** One active provider: activating one deactivates the others on the same request (same transaction). */
function deactivateOthers({ logger }: CollectionContext): CollectionAfterChangeHook {
  return async ({ doc, previousDoc, operation, req }) => {
    if (doc.isActive !== true || (operation === "update" && (previousDoc as ProviderData)?.isActive === true)) return doc;

    await req.payload.update({
      collection: PROVIDERS_SLUG as never,
      where: { and: [{ id: { not_equals: doc.id } }, { isActive: { equals: true } }] },
      data: { isActive: false } as never,
      req,
      overrideAccess: true,
      depth: 0,
    });
    logger.info({ event: "sms.provider.activated", providerId: String(doc.id), provider: doc.type }, "SMS provider activated");

    return doc;
  };
}

export function providersCollection(context: CollectionContext): CollectionConfig {
  const { access, providerTypes } = context;
  const credentials = sealedCredentialsField({
    publicKey: context.sealPublicKey,
    purpose: SMS_SEAL_PURPOSE,
    schemas: Object.fromEntries(providerTypes.map((descriptor) => [descriptor.type, descriptor.credentials])),
    discriminatorField: "type",
    clientComponent: "@nexload-sdk/sms/payload/client#SealedCredentialsField",
    rejectInput: (rejection) =>
      new SmsError(
        "INVALID_CREDENTIALS",
        rejection.reason === "unknown-discriminator"
          ? { type: rejection.discriminator }
          : rejection.reason === "malformed-seal"
            ? { type: rejection.discriminator, reason: "malformed-seal" }
            : { type: rejection.discriminator, issues: rejection.issues },
      ),
  });

  return {
    slug: PROVIDERS_SLUG,
    admin: { group: ADMIN_GROUP, useAsTitle: "title", defaultColumns: ["title", "type", "isActive", "updatedAt"] },
    access: { read: access.admin, create: access.admin, update: access.admin, delete: access.admin },
    hooks: {
      beforeChange: [credentials.hooks.beforeChange, activationGuard(context)],
      afterChange: [deactivateOthers(context)],
      afterRead: [credentials.hooks.afterRead],
    },
    fields: [
      { name: "type", type: "select", required: true, index: true, options: providerTypes.map((descriptor) => descriptor.type) },
      { name: "title", type: "text", required: true },
      { name: "sender", type: "text", admin: { description: "Line number, when the provider needs one (Kavenegar lookup and Melipayamak shared lines do not)." } },
      { name: "isActive", type: "checkbox", defaultValue: false, index: true, admin: { description: "Exactly one provider is active. Activating this one deactivates the others." } },
      ...credentials.fields,
    ],
  };
}
```

  `src/payload/collections/messages.ts`:

```ts
import type { CollectionConfig, FieldAccess } from "payload";

import { MessageStatusSchema } from "../../contract/schemas.js";
import { messageRetryActionField, savedFiltersComponent } from "./admin-components.js";
import { jsonField, readOnlyDate } from "./fields.js";
import { PROVIDERS_SLUG } from "./providers.js";
import { ADMIN_GROUP, type CollectionContext } from "./shared.js";

export const MESSAGES_SLUG = "sms-messages";

/** Tokens of a sensitive message (OTP) are never readable through Payload: admin, REST, GraphQL or MCP. */
const tokensReadable: FieldAccess = ({ doc }) => (doc as { sensitive?: unknown } | undefined)?.sensitive !== true;

/** Queue and log of every SMS. Rows are written only by the package; API's worker claims them with a lease on `claimedAt`. */
export function messagesCollection({ access }: CollectionContext): CollectionConfig {
  return {
    slug: MESSAGES_SLUG,
    defaultSort: "-createdAt",
    admin: {
      group: ADMIN_GROUP,
      useAsTitle: "receptor",
      defaultColumns: ["receptor", "template", "status", "tries", "providerType", "createdAt"],
      components: {
        beforeListTable: [
          savedFiltersComponent([
            { label: "Failed", kind: "status", status: "failed" },
            { label: "Queued", kind: "status", status: "queued" },
            { label: "Today", kind: "today" },
          ]),
        ],
      },
    },
    access: { read: access.admin, create: access.nobody, update: access.nobody, delete: access.admin },
    fields: [
      { name: "template", type: "text", required: true, index: true, admin: { readOnly: true } },
      { name: "receptor", type: "text", required: true, index: true, admin: { readOnly: true } },
      { name: "tokens", type: "json", access: { read: tokensReadable }, admin: { readOnly: true, description: "Hidden for sensitive templates; cleared once a sensitive message is sent or failed." } },
      { name: "sensitive", type: "checkbox", defaultValue: false, admin: { readOnly: true } },
      { name: "mode", type: "select", required: true, defaultValue: "queued", options: ["queued", "immediate"], admin: { readOnly: true } },
      { name: "status", type: "select", required: true, defaultValue: "queued", index: true, options: [...MessageStatusSchema.options], admin: { readOnly: true } },
      { name: "tries", type: "number", required: true, defaultValue: 0, min: 0, admin: { readOnly: true } },
      readOnlyDate("nextAttemptAt", { index: true }),
      readOnlyDate("claimedAt", { index: true }),
      { name: "provider", type: "relationship", relationTo: PROVIDERS_SLUG, index: true, admin: { readOnly: true } },
      { name: "providerType", type: "text", admin: { readOnly: true } },
      { name: "providerMessageId", type: "text", admin: { readOnly: true } },
      readOnlyDate("sentAt"),
      { name: "lastError", type: "text", admin: { readOnly: true } },
      jsonField("providerData"),
      messageRetryActionField(),
    ],
  };
}
```

  If Payload's types reject `relationTo: PROVIDERS_SLUG` (generated `CollectionSlug`), cast it `as never`, as payment
  does for slugs.

- [ ] **Step 8: Rows helpers** `src/payload/messages/rows.ts`:

```ts
import type { PayloadRequest } from "payload";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { PROVIDERS_SLUG } from "../collections/providers.js";

export type MessageStatus = "queued" | "claimed" | "sent" | "failed";

/** An `sms-messages` row as Payload returns it at depth 0 with `overrideAccess`. */
export type StoredMessage = {
  id: string | number;
  template: string;
  receptor: string;
  tokens?: unknown;
  sensitive?: boolean | null;
  mode: "queued" | "immediate";
  status: MessageStatus;
  tries: number;
  claimedAt?: string | null;
  nextAttemptAt?: string | null;
};

export type ActiveProvider = { providerId: string; providerType: string; sender?: string; sealedCredentials: string | null };

type StoredProvider = { id: string | number; type: string; sender?: string | null; sealedCredentials?: string | null };

export async function loadMessage(req: PayloadRequest, id: string | number): Promise<StoredMessage | undefined> {
  const found = await req.payload.find({ collection: MESSAGES_SLUG as never, where: { id: { equals: id } }, limit: 1, pagination: false, depth: 0, req, overrideAccess: true });

  return found.docs[0] as unknown as StoredMessage | undefined;
}

/** The provider id to store in a relationship, or `null` when it was deleted (a foreign key would fail). */
export async function providerRef(req: PayloadRequest, providerId: string): Promise<string | number | null> {
  const found = await req.payload.find({ collection: PROVIDERS_SLUG as never, where: { id: { equals: providerId } }, limit: 1, pagination: false, depth: 0, req, overrideAccess: true });
  const doc = found.docs[0] as { id: string | number } | undefined;

  return doc?.id ?? null;
}

/**
 * The active provider with its sealed credentials, read through the database adapter: normal reads strip the token.
 * With two active rows (a concurrent activation race) the most recently updated one wins.
 */
export async function readActiveProvider(req: PayloadRequest): Promise<ActiveProvider | undefined> {
  const raw = (await req.payload.db.find({
    collection: PROVIDERS_SLUG as never,
    where: { isActive: { equals: true } },
    sort: "-updatedAt",
    limit: 1,
    pagination: false,
    req,
  })) as { docs: StoredProvider[] };
  const doc = raw.docs[0];

  if (!doc) return undefined;

  return { providerId: String(doc.id), providerType: doc.type, ...(doc.sender ? { sender: doc.sender } : {}), sealedCredentials: doc.sealedCredentials ?? null };
}
```

- [ ] **Step 9: `src/payload/messages/enqueue.ts`.**

```ts
import type { PayloadRequest } from "payload";

import { SmsError } from "../../core/errors.js";
import { normalizeReceptor } from "../../core/receptor.js";
import { type AnySmsTemplates, checkTokens, type RegisteredSmsTemplates, type SmsMessageInput } from "../../core/templates.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { smsRuntime } from "../runtime.js";

export type EnqueueSmsResult = { queued: true; id: string } | { queued: false; reason: "invalid-receptor" };

/**
 * Queues an SMS on `req`'s transaction, like payment's `queueTask`: when the surrounding write rolls back, the row never
 * exists, so no SMS goes out for it. API's worker sends it. Throws `TEMPLATE_UNKNOWN` / `INVALID_TOKENS`; a receptor
 * that is not an Iranian mobile number is returned as `{ queued: false }`.
 */
export async function enqueueSms<T extends AnySmsTemplates = RegisteredSmsTemplates>(req: PayloadRequest, input: SmsMessageInput<T>): Promise<EnqueueSmsResult> {
  const { templates, logger } = smsRuntime(req);
  const template = templates.get(input.template);

  if (!template) throw new SmsError("TEMPLATE_UNKNOWN", { template: input.template });

  const tokens = checkTokens(template, input.tokens);
  const receptor = normalizeReceptor(input.to);

  if (receptor === null) {
    logger.debug({ event: "sms.message.receptor_rejected", template: template.name }, "SMS not queued: receptor is not a valid mobile number");

    return { queued: false, reason: "invalid-receptor" };
  }

  const doc = (await req.payload.create({
    collection: MESSAGES_SLUG as never,
    data: { template: template.name, receptor, tokens, sensitive: template.sensitive, mode: "queued", status: "queued", tries: 0, nextAttemptAt: new Date().toISOString() } as never,
    req,
    overrideAccess: true,
    depth: 0,
  })) as unknown as { id: string | number };

  logger.debug({ event: "sms.message.queued", messageId: String(doc.id), template: template.name }, "SMS queued");

  return { queued: true, id: String(doc.id) };
}
```

- [ ] **Step 10: Stub operations and the plugin.** `src/payload/operations/index.ts` for now:

```ts
import type { CMSOperationHandlers } from "@nexload-sdk/payload-operations/server";

import type { smsContract } from "../../contract/index.js";
import type { ResolvedSmsOptions } from "../options.js";

import { getActiveProvider } from "./get-active-provider.js";

/** Handlers for `smsContract`. Task 10 adds the other three. */
export function createOperationHandlers(_options: ResolvedSmsOptions): CMSOperationHandlers<typeof smsContract> {
  return {
    sms: {
      getActiveProvider: ({ req }) => getActiveProvider(req),
    },
  } as unknown as CMSOperationHandlers<typeof smsContract>;
}
```

  and `src/payload/operations/get-active-provider.ts`:

```ts
import type { PayloadRequest } from "payload";

import { SmsError } from "../../core/errors.js";
import { type ActiveProvider, readActiveProvider } from "../messages/rows.js";

/** `sms.getActiveProvider`: for immediate sends. */
export async function getActiveProvider(req: PayloadRequest): Promise<ActiveProvider> {
  const provider = await readActiveProvider(req);

  if (!provider) throw new SmsError("NO_ACTIVE_PROVIDER");

  return provider;
}
```

  Copy `withSmsErrors` now (Task 10 Step 6 describes it) and wrap `getActiveProvider` with it, so a defined error
  reaches the client as `NO_ACTIVE_PROVIDER`. Register the other three operations as handlers that throw
  `new Error("not implemented until Task 10")`; Task 10 replaces them.

  `src/payload/plugin.ts`:

```ts
import type { Plugin } from "payload";

import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";

import { smsContract } from "../contract/index.js";
import { createAccess, hasServiceToken } from "./access.js";
import { messagesCollection } from "./collections/messages.js";
import { providersCollection } from "./collections/providers.js";
import { createOperationHandlers } from "./operations/index.js";
import { resolveSmsOptions, type SmsPluginOptions } from "./options.js";
import { SMS_RUNTIME_KEY } from "./runtime.js";

export function smsPlugin(pluginOptions: SmsPluginOptions): Plugin {
  const options = resolveSmsOptions(pluginOptions);
  const access = createAccess(options);
  const log = options.logger;

  return (config) => {
    const context = { access, providerTypes: options.providerTypes, templates: options.templates, sealPublicKey: options.sealPublicKey, logger: log };
    const endpoints = createPayloadEndpoints({
      operations: smsContract,
      access: {
        default: async ({ req, operation }) => {
          if (await hasServiceToken(req, options.serviceToken)) return true;

          log.warn({ event: "sms.service_token.rejected", operation: operation.name }, "SMS operation rejected: missing or wrong service token");

          return false;
        },
      },
      handlers: createOperationHandlers(options),
    });

    return {
      ...config,
      collections: [...(config.collections ?? []), providersCollection(context), messagesCollection(context)],
      endpoints: [...(config.endpoints ?? []), ...endpoints],
      custom: { ...config.custom, [SMS_RUNTIME_KEY]: { templates: options.templates, logger: log } },
    };
  };
}
```

  `src/payload/index.ts`:

```ts
export { type EnqueueSmsResult, enqueueSms } from "./messages/enqueue.js";
export type { SmsPluginOptions } from "./options.js";
export { smsPlugin } from "./plugin.js";
```

- [ ] **Step 11: Run the tests.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/sms test && pnpm -C packages/sms test:integration && pnpm -C packages/sms lint
```

Expected: unit `fail 0`; integration `plugin`, `providers` and `enqueue` files `fail 0`; lint 0.

- [ ] **Step 12: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/payload packages/sms/test/integration && git commit -m "feat(sms): add smsPlugin with providers, messages and enqueueSms

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 10: Operations `claimMessages`, `reportMessage`, `recordImmediate`

**Files:**
- Create: `packages/sms/src/payload/operations/claim-messages.ts`, `.../report-message.ts`, `.../record-immediate.ts`,
  `packages/sms/test/integration/messages.test.mjs`, `packages/sms/test/integration/claim-race.test.mjs`
- Modify: `packages/sms/src/payload/operations/index.ts`

**Interfaces:**
- Consumes: `claimLease`, `endLease`, `withTransaction` (payload-db); `loadMessage`, `providerRef`,
  `readActiveProvider`, `MessageStatus`, `StoredMessage` (Task 9); `ResolvedSmsOptions` (`maxTries`, `baseDelayMs`,
  `templates`, `logger`); `normalizeReceptor`, `redactTokens`, `SmsError`.
- Produces: `claimMessages(req, { limit, leaseMs })`, `reportMessage(req, input, options)`,
  `recordImmediate(req, input, options)`, `backoffMs(tries: number, baseDelayMs: number): number`.

- [ ] **Step 1: Write the failing integration test** `test/integration/messages.test.mjs`:

```js
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { setup, smsCode } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

const notice = (to = "09121234567") => h.enqueue({ template: "notice", to, tokens: { token: "A" } }).then((r) => r.id);
const otp = () => h.enqueue({ template: "otp", to: "09121234567", tokens: { token: "4821" } }).then((r) => r.id);
const claimed = async (id, leaseMs) => (await h.claim(leaseMs)).messages.find((m) => m.messageId === id);
const report = (message, provider, result) =>
  h.client.sms.reportMessage({ messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result });
const due = (id) => h.setColumns("sms-messages", id, { nextAttemptAt: new Date(Date.now() - 1000).toISOString() });

test("without an active provider nothing is claimed", async () => {
  const id = await notice();

  assert.deepEqual(await h.claim(), { provider: null, messages: [] });
  assert.equal((await h.message(id)).status, "queued");
});

test("claim returns the provider once and holds a lease", async () => {
  const created = await h.provider();
  const id = await notice();
  const result = await h.claim();
  const message = result.messages.find((m) => m.messageId === id);

  assert.equal(result.provider.providerId, String(created.id));
  assert.equal(result.provider.providerType, "mock");
  assert.match(result.provider.sealedCredentials, /^eyJ/);
  assert.deepEqual(message.tokens, { token: "A", token10: "" });
  assert.equal(message.receptor, "09121234567");
  assert.equal((await h.message(id)).status, "claimed");
  assert.equal(await claimed(id), undefined);

  await sleep(5);
  assert.ok(await claimed(id, 1), "an expired lease is claimed again");
});

test("a message whose nextAttemptAt is in the future is not claimed", async () => {
  const id = await notice();

  await h.setColumns("sms-messages", id, { nextAttemptAt: new Date(Date.now() + 60_000).toISOString() });
  assert.equal(await claimed(id), undefined);
});

test("sent: provider, provider message id and sentAt are stored; sensitive tokens are cleared", async () => {
  const id = await otp();
  const { provider, messages } = await h.claim();
  const message = messages.find((m) => m.messageId === id);

  assert.deepEqual(await report(message, provider, { outcome: "sent", providerMessageId: "m-1", providerData: { status: 5 } }), { status: "sent" });

  const row = await h.message(id);

  assert.equal(row.status, "sent");
  assert.equal(row.tries, 1);
  assert.equal(row.providerMessageId, "m-1");
  assert.equal(String(row.provider), provider.providerId);
  assert.equal(row.providerType, "mock");
  assert.deepEqual(row.providerData, { status: 5 });
  assert.ok(row.sentAt);
  assert.equal(row.tokens, null);
});

test("retry backs off 30 s then 60 s and fails at the third try", async () => {
  const id = await notice();
  let { provider, messages } = await h.claim();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ERROR" });

  let row = await h.message(id);
  const firstDelay = Date.parse(row.nextAttemptAt) - Date.now();

  assert.equal(row.status, "queued");
  assert.equal(row.tries, 1);
  assert.equal(row.lastError, "PROVIDER_ERROR");
  assert.equal(row.claimedAt, null);
  assert.ok(firstDelay > 25_000 && firstDelay <= 30_000, String(firstDelay));

  await due(id);
  ({ provider, messages } = await h.claim());
  await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_TIMEOUT" });
  row = await h.message(id);

  const secondDelay = Date.parse(row.nextAttemptAt) - Date.now();

  assert.equal(row.tries, 2);
  assert.ok(secondDelay > 55_000 && secondDelay <= 60_000, String(secondDelay));

  await due(id);
  ({ provider, messages } = await h.claim());
  assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "retry", code: "PROVIDER_ERROR" }), { status: "failed" });
  assert.equal((await h.message(id)).tries, 3);
});

test("failed is final and clears sensitive tokens", async () => {
  const id = await otp();
  const { provider, messages } = await h.claim();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "failed", code: "INVALID_RECEPTOR" });

  const row = await h.message(id);

  assert.equal(row.status, "failed");
  assert.equal(row.lastError, "INVALID_RECEPTOR");
  assert.equal(row.tokens, null);
});

test("a report from a lease that ran out is ignored", async () => {
  const id = await notice();
  const first = await claimed(id);

  await sleep(5);

  const { provider, messages } = await h.claim(1);
  const second = messages.find((m) => m.messageId === id);

  assert.notEqual(second.claimedAt, first.claimedAt);
  assert.deepEqual(await report(first, provider, { outcome: "sent" }), { status: "claimed" });
  assert.equal((await h.message(id)).status, "claimed");
  assert.deepEqual(await report(second, provider, { outcome: "sent" }), { status: "sent" });
});

test("the provider the worker reports is stored, even after an admin switched provider", async () => {
  const id = await notice();
  const { provider, messages } = await h.claim();
  const next = await h.provider();

  await report(messages.find((m) => m.messageId === id), provider, { outcome: "sent" });
  assert.equal(String((await h.message(id)).provider), provider.providerId);
  assert.notEqual(String(next.id), provider.providerId);
});

test("a provider deleted mid-lease leaves provider empty and keeps providerType", async () => {
  const id = await notice();
  const { provider, messages } = await h.claim();

  await h.payload.delete({ collection: "sms-providers", id: provider.providerId });
  assert.deepEqual(await report(messages.find((m) => m.messageId === id), provider, { outcome: "sent" }), { status: "sent" });

  const row = await h.message(id);

  assert.equal(row.provider ?? null, null);
  assert.equal(row.providerType, "mock");
  await h.provider();
});

test("an unknown message is MESSAGE_NOT_FOUND", async () => {
  const provider = await h.client.sms.getActiveProvider({});

  await assert.rejects(report({ messageId: "999999", claimedAt: new Date().toISOString() }, provider, { outcome: "sent" }), smsCode("MESSAGE_NOT_FOUND"));
});

test("recordImmediate writes the log row; sensitive tokens are redacted", async () => {
  const provider = await h.client.sms.getActiveProvider({});
  const base = { receptor: "09121234567", providerId: provider.providerId, providerType: provider.providerType };
  const sent = await h.client.sms.recordImmediate({ ...base, template: "otp", tokens: { token: "4821" }, result: { outcome: "sent", providerMessageId: "m-9" } });
  const failed = await h.client.sms.recordImmediate({ ...base, template: "notice", tokens: { token: "A", token10: "" }, result: { outcome: "failed", code: "PROVIDER_TIMEOUT" } });
  const sentRow = await h.message(sent.messageId);
  const failedRow = await h.message(failed.messageId);

  assert.equal(sentRow.mode, "immediate");
  assert.equal(sentRow.status, "sent");
  assert.equal(sentRow.tries, 1);
  assert.equal(sentRow.providerMessageId, "m-9");
  assert.deepEqual(sentRow.tokens, { token: "[redacted]" });
  assert.equal(failedRow.status, "failed");
  assert.equal(failedRow.lastError, "PROVIDER_TIMEOUT");
  assert.deepEqual(failedRow.tokens, { token: "A", token10: "" });
  await assert.rejects(h.client.sms.recordImmediate({ ...base, template: "nope", tokens: {}, result: { outcome: "sent" } }), smsCode("TEMPLATE_UNKNOWN"));
  await assert.rejects(h.client.sms.recordImmediate({ ...base, receptor: "123", template: "otp", tokens: { token: "1" }, result: { outcome: "sent" } }), smsCode("INVALID_RECEPTOR"));
});
```

  `test/integration/claim-race.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

// SQLite without transactions (one connection): concurrent claims interleave instead of failing SQLITE_BUSY.
const h = await setup({ transactions: false });

test.after(() => h.destroy());

test("two workers claiming at once never get the same message", async () => {
  await h.provider();

  const ids = [];

  for (let i = 0; i < 10; i++) ids.push((await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: String(i) } })).id);

  const [a, b] = await Promise.all([h.claim(60_000, 10), h.claim(60_000, 10)]);
  const first = a.messages.map((m) => m.messageId);
  const second = b.messages.map((m) => m.messageId);

  assert.equal(first.filter((id) => second.includes(id)).length, 0);
  assert.deepEqual([...first, ...second].sort(), [...ids].sort());
});
```

- [ ] **Step 2: Run to see failures.** Run: `pnpm -C packages/sms test:integration` — Expected: FAIL (`claimMessages`
  handler missing).

- [ ] **Step 3: `src/payload/operations/claim-messages.ts`.**

```ts
import type { PayloadRequest } from "payload";

import { claimLease } from "@nexload-sdk/payload-db";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { type ActiveProvider, readActiveProvider, type StoredMessage } from "../messages/rows.js";

export type ClaimedMessage = { messageId: string; template: string; receptor: string; tokens: Record<string, string>; tries: number; claimedAt: string };

function readTokens(value: unknown): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/**
 * `sms.claimMessages`: up to `limit` messages that are `queued` and due (`nextAttemptAt` passed), or `claimed` with a
 * lease older than `leaseMs`, oldest first, each claimed with a conditional update so two workers never hold one row.
 * Returns the active provider once; without one nothing is claimed.
 */
export async function claimMessages(req: PayloadRequest, input: { limit: number; leaseMs: number }): Promise<{ provider: ActiveProvider | null; messages: ClaimedMessage[] }> {
  const provider = await readActiveProvider(req);

  if (!provider) return { provider: null, messages: [] };

  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - input.leaseMs);
  const candidates = await req.payload.find({
    collection: MESSAGES_SLUG as never,
    where: {
      or: [
        { and: [{ status: { equals: "queued" } }, { nextAttemptAt: { less_than_equal: now.toISOString() } }] },
        { and: [{ status: { equals: "claimed" } }, { claimedAt: { less_than: leaseCutoff.toISOString() } }] },
      ],
    },
    sort: "createdAt",
    limit: input.limit,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });
  const messages: ClaimedMessage[] = [];

  for (const message of candidates.docs as unknown as StoredMessage[]) {
    // Losing a claim means another worker took the message: skip it.
    if (!(await claimLease(req, MESSAGES_SLUG, message.id, now, leaseCutoff))) continue;
    messages.push({
      messageId: String(message.id),
      template: message.template,
      receptor: message.receptor,
      tokens: readTokens(message.tokens),
      tries: message.tries,
      claimedAt: now.toISOString(),
    });
  }

  return { provider, messages };
}
```

- [ ] **Step 4: `src/payload/operations/report-message.ts`.** Same structure as payment's `report-task.ts`
  (`apply` inside `withTransaction`, `sameInstant`, `endLease`, one log per outcome):

```ts
import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { endLease, withTransaction } from "@nexload-sdk/payload-db";

import { SmsError } from "../../core/errors.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { loadMessage, type MessageStatus, providerRef, type StoredMessage } from "../messages/rows.js";

const MAX_ERROR_LENGTH = 100;

export type ReportResult =
  | { outcome: "sent"; providerMessageId?: string; providerData?: unknown }
  | { outcome: "failed"; code: string }
  | { outcome: "retry"; code: string };

export type ReportMessageInput = { messageId: string; claimedAt: string; providerId: string; providerType: string; result: ReportResult };

export type ReportMessageOptions = { maxTries: number; baseDelayMs: number; logger: Logger };

type Reported = { status: MessageStatus; applied: boolean; message?: StoredMessage };

/** Delay before try `tries + 1`: `baseDelayMs × 2^(tries − 1)` (30 s, 60 s, ... with the defaults). */
export function backoffMs(tries: number, baseDelayMs: number): number {
  return baseDelayMs * 2 ** Math.max(0, tries - 1);
}

function sameInstant(a: string | null | undefined, b: string): boolean {
  return typeof a === "string" && Date.parse(a) === Date.parse(b);
}

async function apply(req: PayloadRequest, input: ReportMessageInput, options: ReportMessageOptions): Promise<Reported> {
  const message = await loadMessage(req, input.messageId);

  if (!message) throw new SmsError("MESSAGE_NOT_FOUND", { messageId: input.messageId });
  // Reported after the lease ran out and the row moved on (another worker's claim, admin retry): keep what is there.
  if (message.status !== "claimed" || !sameInstant(message.claimedAt, input.claimedAt)) return { status: message.status, applied: false };

  const { result } = input;
  const tries = message.tries + 1;
  const now = new Date();
  const provider = { provider: await providerRef(req, input.providerId), providerType: input.providerType };
  const cleared = message.sensitive === true ? { tokens: null } : {};
  let data: { status: MessageStatus } & Record<string, unknown>;

  if (result.outcome === "sent") {
    data = { status: "sent", tries, sentAt: now.toISOString(), lastError: null, providerMessageId: result.providerMessageId ?? null, providerData: result.providerData ?? null, ...provider, ...cleared };
  } else if (result.outcome === "retry" && tries < options.maxTries) {
    data = { status: "queued", tries, claimedAt: null, nextAttemptAt: new Date(now.getTime() + backoffMs(tries, options.baseDelayMs)).toISOString(), lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider };
  } else {
    data = { status: "failed", tries, lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider, ...cleared };
  }

  const moved = await endLease<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, message.id, input.claimedAt, data);

  if (!moved) return { status: (await loadMessage(req, input.messageId))?.status ?? message.status, applied: false };

  return { status: moved.status, applied: true, message: moved };
}

/**
 * `sms.reportMessage`: the worker's result for a claimed message, in one transaction. `sent` and `failed` are final; `retry`
 * re-queues with backoff until `maxTries`, then fails. Only the current lease holder's report counts. The provider stored
 * is the one the worker reports (an admin may have switched or deleted it meanwhile).
 */
export async function reportMessage(req: PayloadRequest, input: ReportMessageInput, options: ReportMessageOptions): Promise<{ status: MessageStatus }> {
  const reported = await withTransaction(req, () => apply(req, input, options));
  const log = options.logger;
  const fields = { messageId: input.messageId, template: reported.message?.template, provider: input.providerType, tries: reported.message?.tries };

  if (!reported.applied) {
    log.debug({ event: "sms.message.report_ignored", messageId: input.messageId, status: reported.status }, "SMS report ignored: message is not claimed under this lease");
  } else if (reported.status === "sent") {
    log.info({ event: "sms.message.sent", ...fields, outcome: "success" }, "SMS sent");
  } else if (reported.status === "failed") {
    log.warn({ event: "sms.message.failed", ...fields, code: input.result.outcome === "sent" ? undefined : input.result.code, outcome: "failure" }, "SMS failed for good");
  } else {
    log.debug({ event: "sms.message.retry_scheduled", ...fields, outcome: "retry" }, "SMS queued for retry");
  }

  return { status: reported.status };
}
```

- [ ] **Step 5: `src/payload/operations/record-immediate.ts`.**

```ts
import type { PayloadRequest } from "payload";

import { SmsError } from "../../core/errors.js";
import { normalizeReceptor } from "../../core/receptor.js";
import { type AnySmsTemplates, redactTokens } from "../../core/templates.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { providerRef } from "../messages/rows.js";

const MAX_ERROR_LENGTH = 100;

export type RecordImmediateInput = {
  template: string;
  receptor: string;
  tokens: Record<string, string>;
  providerId: string;
  providerType: string;
  result: { outcome: "sent"; providerMessageId?: string; providerData?: unknown } | { outcome: "failed"; code: string };
};

/** `sms.recordImmediate`: logs an immediate send (OTP) as `sent` or `failed`. Tokens of a sensitive template are stored redacted. */
export async function recordImmediate(req: PayloadRequest, input: RecordImmediateInput, options: { templates: AnySmsTemplates }): Promise<{ messageId: string }> {
  const template = options.templates.get(input.template);

  if (!template) throw new SmsError("TEMPLATE_UNKNOWN", { template: input.template });

  const receptor = normalizeReceptor(input.receptor);

  if (receptor === null) throw new SmsError("INVALID_RECEPTOR", { template: template.name });

  const { result } = input;
  const outcome =
    result.outcome === "sent"
      ? { status: "sent", sentAt: new Date().toISOString(), providerMessageId: result.providerMessageId ?? null, providerData: result.providerData ?? null }
      : { status: "failed", lastError: result.code.slice(0, MAX_ERROR_LENGTH) };
  const doc = (await req.payload.create({
    collection: MESSAGES_SLUG as never,
    data: {
      template: template.name,
      receptor,
      tokens: template.sensitive ? redactTokens(input.tokens) : input.tokens,
      sensitive: template.sensitive,
      mode: "immediate",
      tries: 1,
      provider: await providerRef(req, input.providerId),
      providerType: input.providerType,
      ...outcome,
    } as never,
    req,
    overrideAccess: true,
    depth: 0,
  })) as unknown as { id: string | number };

  return { messageId: String(doc.id) };
}
```

- [ ] **Step 6: `src/payload/operations/index.ts`.** Copy payment's `operations/index.ts` structure: `withSmsErrors`
  (rename of `withPaymentErrors`, using `isSmsError`) and:

```ts
export function createOperationHandlers(options: ResolvedSmsOptions): CMSOperationHandlers<typeof smsContract> {
  return {
    sms: {
      claimMessages: withSmsErrors(({ req, input }) => claimMessages(req, input as { limit: number; leaseMs: number })),
      reportMessage: withSmsErrors(({ req, input }) => reportMessage(req, input as ReportMessageInput, options)),
      getActiveProvider: withSmsErrors(({ req }) => getActiveProvider(req)),
      recordImmediate: withSmsErrors(({ req, input }) => recordImmediate(req, input as RecordImmediateInput, options)),
    },
  } as unknown as CMSOperationHandlers<typeof smsContract>;
}
```

- [ ] **Step 7: Run the tests.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/sms test:integration && pnpm -C packages/sms lint
```

Expected: every integration file `fail 0`; lint 0.

- [ ] **Step 8: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/payload/operations packages/sms/test/integration/messages.test.mjs packages/sms/test/integration/claim-race.test.mjs && git commit -m "feat(sms): add claim, report and immediate-record operations

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 11: Retry endpoint and admin components

**Files:**
- Create: `packages/sms/src/payload/admin-endpoints.ts`, `packages/sms/src/payload/admin/retry-message.ts`,
  `packages/sms/src/payload/client/actions.tsx`, `packages/sms/src/payload/client/saved-filters.tsx`,
  `packages/sms/test/unit/admin-config.test.mjs`, `packages/sms/test/integration/retry.test.mjs`
- Modify: `packages/sms/src/payload/client/helpers.ts`, `packages/sms/src/payload/client/index.ts`,
  `packages/sms/src/payload/plugin.ts`

**Interfaces:**
- Consumes: `transition`, `withTransaction` (payload-db); `loadMessage`, `MESSAGES_SLUG`, `SmsError`, `isSmsError`.
- Produces: `messageRetryEndpoints(options: { isAdmin; logger }): Endpoint[]` (`POST /:id/retry` on `sms-messages`),
  `retryMessage(req, messageId): Promise<{ status: MessageStatus }>`; client exports `MessageRetryAction`,
  `SavedFilters`, `SealedCredentialsField`; helpers `adminErrorMessage`, `adminActionUrl`, `readErrorCode`,
  `savedFilterHref(filter: SavedFilter, now: number): string`.

- [ ] **Step 1: Write the failing tests.** `test/unit/admin-config.test.mjs`:

```js
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import test from "node:test";

import { defineSmsTemplates, kavenegarDescriptor, mockSmsDescriptor } from "../../dist/index.js";
import { adminActionUrl, adminErrorMessage, readErrorCode, savedFilterHref } from "../../dist/payload/client/helpers.js";
import { smsPlugin } from "../../dist/payload/index.js";

const CLIENT = "@nexload-sdk/sms/payload/client";
const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const templates = defineSmsTemplates([mockSmsDescriptor, kavenegarDescriptor], { otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" }, kavenegar: { pattern: "otp" } } } });
const config = await smsPlugin({ sealPublicKey: keys.publicKey, serviceToken: randomBytes(32).toString("base64url"), isAdmin: () => true, providerTypes: [mockSmsDescriptor, kavenegarDescriptor], templates })({ collections: [{ slug: "users", auth: true, fields: [] }] });
const collection = (slug) => config.collections.find((c) => c.slug === slug);
const field = (slug, name) => collection(slug).fields.find((f) => f.name === name);

test("providers: type options and the sms client entry for sealed credentials", () => {
  assert.deepEqual(field("sms-providers", "type").options, ["mock", "kavenegar"]);
  assert.equal(field("sms-providers", "credentialsInput").admin.components.Field, `${CLIENT}#SealedCredentialsField`);
});

test("messages: tokens hidden for sensitive rows, retry action, saved filters, retry endpoint", () => {
  const tokens = field("sms-messages", "tokens");

  assert.equal(tokens.access.read({ doc: { sensitive: true } }), false);
  assert.equal(tokens.access.read({ doc: { sensitive: false } }), true);

  const retry = field("sms-messages", "retryAction");

  assert.equal(retry.admin.components.Field, `${CLIENT}#MessageRetryAction`);
  assert.equal(retry.admin.condition({ status: "failed" }), true);
  assert.equal(retry.admin.condition({ status: "failed", sensitive: true }), false);
  assert.equal(retry.admin.condition({ status: "sent" }), false);
  assert.equal(collection("sms-messages").admin.components.beforeListTable[0].path, `${CLIENT}#SavedFilters`);
  assert.ok(collection("sms-messages").endpoints.some((e) => e.method === "post" && e.path === "/:id/retry"));
});

test("client helpers", () => {
  assert.equal(adminActionUrl({ serverURL: "https://cms.test/", api: "/api" }, "sms-messages", 7, "retry"), "https://cms.test/api/sms-messages/7/retry");
  assert.equal(readErrorCode(401, {}), "SESSION_EXPIRED");
  assert.equal(readErrorCode(409, { code: "INVALID_TRANSITION" }), "INVALID_TRANSITION");
  assert.match(adminErrorMessage("MESSAGE_NOT_FOUND"), /no longer exists/);
  assert.match(adminErrorMessage("WHATEVER"), /WHATEVER/);
  assert.equal(savedFilterHref({ label: "Failed", kind: "status", status: "failed" }, 0), "?where%5Bstatus%5D%5Bequals%5D=failed");

  const now = new Date(2026, 11, 14, 15, 30).getTime();
  const startOfDay = new Date(2026, 11, 14).toISOString();

  assert.equal(savedFilterHref({ label: "Today", kind: "today" }, now), `?${new URLSearchParams({ "where[createdAt][greater_than_equal]": startOfDay })}`);
});
```

  `test/integration/retry.test.mjs` (uses the fixture's `adminPost` copied from payment):

```js
import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

async function failedMessage(template = "notice") {
  const tokens = template === "otp" ? { token: "4821" } : { token: "A" };
  const { id } = await h.enqueue({ template, to: "09121234567", tokens });
  const { provider, messages } = await h.claim();
  const message = messages.find((m) => m.messageId === id);

  await h.client.sms.reportMessage({ messageId: id, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result: { outcome: "failed", code: "INVALID_TOKENS" } });

  return id;
}

test.before(() => h.provider());

test("an admin queues a failed message again", async () => {
  const id = await failedMessage();
  const response = await h.adminPost("sms-messages", "retry", id, h.admin);
  const row = await h.message(id);

  assert.deepEqual(response, { status: 200, body: { status: "queued" } });
  assert.equal(row.status, "queued");
  assert.equal(row.tries, 0);
  assert.equal(row.lastError, null);
  assert.ok(Date.parse(row.nextAttemptAt) <= Date.now());
});

test("refusals: non-admin 403, unknown 404, not failed 409, sensitive 409", async () => {
  const id = await failedMessage();
  const queued = (await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: "B" } })).id;
  const sensitive = await failedMessage("otp");

  assert.deepEqual(await h.adminPost("sms-messages", "retry", id, h.customer), { status: 403, body: { code: "FORBIDDEN" } });
  assert.deepEqual(await h.adminPost("sms-messages", "retry", "999999", h.admin), { status: 404, body: { code: "MESSAGE_NOT_FOUND" } });
  assert.deepEqual(await h.adminPost("sms-messages", "retry", queued, h.admin), { status: 409, body: { code: "INVALID_TRANSITION" } });
  assert.deepEqual(await h.adminPost("sms-messages", "retry", sensitive, h.admin), { status: 409, body: { code: "INVALID_TRANSITION" } });
  assert.equal((await h.message(sensitive)).status, "failed");
});
```

- [ ] **Step 2: Run to see failures.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms test:integration` —
  Expected: FAIL (no retry endpoint, missing helpers).

- [ ] **Step 3: `src/payload/admin/retry-message.ts`.**

```ts
import type { PayloadRequest } from "payload";

import { transition, withTransaction } from "@nexload-sdk/payload-db";

import { SmsError } from "../../core/errors.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { loadMessage, type MessageStatus, type StoredMessage } from "../messages/rows.js";

/**
 * Admin retry of a message that failed for good: `failed → queued` with `tries` reset and due now. Refused for a sensitive
 * message (its tokens are cleared) and for any other status (`INVALID_TRANSITION`); unknown id is `MESSAGE_NOT_FOUND`.
 */
export function retryMessage(req: PayloadRequest, messageId: string): Promise<{ status: MessageStatus }> {
  return withTransaction(req, async () => {
    const message = await loadMessage(req, messageId);

    if (!message) throw new SmsError("MESSAGE_NOT_FOUND", { messageId });
    if (message.sensitive === true) throw new SmsError("INVALID_TRANSITION", { messageId, reason: "sensitive" });

    const moved = await transition<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, message.id, "failed", {
      status: "queued",
      tries: 0,
      claimedAt: null,
      nextAttemptAt: new Date().toISOString(),
      lastError: null,
    });

    if (!moved) throw new SmsError("INVALID_TRANSITION", { messageId, reason: "not-failed" });

    return { status: moved.status };
  });
}
```

- [ ] **Step 4: `src/payload/admin-endpoints.ts`.** Copy payment's `json`, `ActionScope` and `adminAction` (rename
  `isPaymentError` → `isSmsError`, log text "caller is not an SMS admin"), with:

```ts
/** HTTP status for a refused admin action. */
function refusalStatus(code: string): number {
  return code === "MESSAGE_NOT_FOUND" ? 404 : 409;
}

/** Admin retry endpoint on `sms-messages`: `POST /:id/retry`. SMS admins only; others get 403. */
export function messageRetryEndpoints(options: { isAdmin: (req: PayloadRequest) => boolean; logger: Logger }): Endpoint[] {
  const log = options.logger;

  return [
    adminAction({ action: "retry", event: "sms.message.retry", idField: "messageId", label: "SMS retry" }, options, async (req, messageId) => {
      const result = await retryMessage(req, messageId);

      log.info({ event: "sms.message.retried", messageId }, "SMS queued again by an admin");

      return json(200, result);
    }),
  ];
}
```

  In `plugin.ts`, mount it on the messages collection:

```ts
const messages = messagesCollection(context);
// ...
collections: [
  ...(config.collections ?? []),
  providersCollection(context),
  { ...messages, endpoints: [...(messages.endpoints || []), ...messageRetryEndpoints({ isAdmin: options.isAdmin, logger: log })] },
],
```

- [ ] **Step 5: Client helpers.** Extend `src/payload/client/helpers.ts` (keep the `SavedFilter` type from Task 9).
  Copy `adminErrorMessage`, `adminActionUrl` and `readErrorCode` from payment's `client/helpers.ts` with:

```ts
const ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: "Only SMS admins can do this. If your session expired, log in again.",
  SESSION_EXPIRED: "Your session expired. Log in again, then retry.",
  INVALID_TRANSITION: "Only a failed message that is not sensitive (OTP) can be queued again. Reload the page.",
  MESSAGE_NOT_FOUND: "This message no longer exists.",
  NETWORK_ERROR: "The server could not be reached. Check the connection and try again.",
};

/** Query string of a saved list filter, relative to the list URL. `now` dates the start of today (local time). */
export function savedFilterHref(filter: SavedFilter, now: number): string {
  if (filter.kind === "status") return `?${new URLSearchParams({ "where[status][equals]": filter.status })}`;

  const startOfDay = new Date(now);

  startOfDay.setHours(0, 0, 0, 0);

  return `?${new URLSearchParams({ "where[createdAt][greater_than_equal]": startOfDay.toISOString() })}`;
}
```

- [ ] **Step 6: Components.** `src/payload/client/actions.tsx`: copy payment's `useAdminAction` verbatim (with
  `const MESSAGES = "sms-messages";`) and only this component:

```tsx
/** Queue a failed message again. */
export function MessageRetryAction() {
  const { pending, run } = useAdminAction(MESSAGES);

  const retry = () => {
    if (window.confirm("Queue this SMS again? The worker sends it on its next pass.")) void run("retry", "SMS queued again.");
  };

  return (
    <div className="field-type sms-message-retry">
      <Button buttonStyle="primary" size="small" disabled={pending} onClick={retry}>
        Retry message
      </Button>
    </div>
  );
}
```

  `src/payload/client/saved-filters.tsx`: copy payment's file; use `key={filter.label}` and class
  `sms-saved-filters`. `src/payload/client/index.ts`:

```ts
"use client";

/**
 * Admin components of `@nexload-sdk/sms`, referenced by the plugin's collections as
 * `@nexload-sdk/sms/payload/client#<Name>`. Browser-only: nothing here imports the Payload server runtime.
 */
export { MessageRetryAction } from "./actions.js";
export { SavedFilters } from "./saved-filters.js";
export { SealedCredentialsField, type SealedCredentialsFieldProps } from "@nexload-sdk/seal/payload/client";
```

- [ ] **Step 7: Run the tests.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/sms test && pnpm -C packages/sms test:integration && pnpm -C packages/sms lint
```

Expected: all `fail 0`; lint 0.

- [ ] **Step 8: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/payload packages/sms/test/unit/admin-config.test.mjs packages/sms/test/integration/retry.test.mjs && git commit -m "feat(sms): add message retry endpoint and admin components

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 12: `createSmsServer`: worker and `sendNow`

**Files:**
- Create: `packages/sms/src/server/runtime.ts`, `packages/sms/src/server/worker.ts`,
  `packages/sms/src/server/create-server.ts`, `packages/sms/test/integration/server.test.mjs`,
  `packages/sms/test/unit/server-options.test.mjs`
- Modify: `packages/sms/src/server/index.ts` (replace placeholder)

**Interfaces:**
- Consumes: `smsContract`, `SmsAdapter`, `AnySmsTemplates`, `SmsMessageInput`, `checkTokens`, `redactTokens`,
  `normalizeReceptor`, `maskReceptor`, `SmsError`, `isSmsError`, `isSmsErrorCode`, `SMS_SEAL_PURPOSE`;
  `createOpener`, `isSealError`, `PrivateKeyInput` from `@nexload-sdk/seal/open`.
- Produces:

```ts
createSmsServer<T extends AnySmsTemplates>(options: SmsServerOptions<T>): SmsServer<T>
type SmsServerOptions<T> = { cms: SmsCmsClient; sealPrivateKeys: PrivateKeyInput[]; adapters: SmsAdapter[]; templates: T; logger: Logger;
  fetch?: typeof fetch; credentialsTtlMs?: number /* 60_000 */; adapterTimeoutMs?: number /* 5_000 */; providerCacheMs?: number /* 10_000 */ }
type SmsServer<T> = { worker(options?: SmsWorkerOptions): SmsWorker; sendNow(input: SmsMessageInput<T>): Promise<SendNowResult> }
type SmsWorkerOptions = { intervalMs?: number /* 10_000 */; leaseMs?: number /* 60_000 */ }
type SmsWorker = { start(): void; tick(): Promise<void>; stop(): Promise<void> }
type SendNowResult = { messageId?: string }           // the provider's message id
type SmsCmsClient = InferOperationsClient<typeof smsContract>
type SendOutcome = { kind: "sent"; messageId?: string; providerData?: unknown } | { kind: "failed"; code: string } | { kind: "retry"; code: string }
```

- [ ] **Step 1: Write the failing tests.** `test/unit/server-options.test.mjs`:

```js
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineSmsTemplates, isSmsError, mockSmsDescriptor, SmsError } from "../../dist/index.js";
import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const templates = defineSmsTemplates([mockSmsDescriptor], { otp: { tokens: ["token"], providers: { mock: { template: "otp" } } } });
const valid = { cms: { sms: {} }, sealPrivateKeys: [keys.privateKey], adapters: [mockSmsAdapter()], templates, logger: createTestLogger().logger };

test("options are validated", () => {
  assert.equal(typeof createSmsServer(valid).sendNow, "function");
  assert.throws(() => createSmsServer({ ...valid, cms: undefined }), TypeError);
  assert.throws(() => createSmsServer({ ...valid, adapters: [] }), TypeError);
  assert.throws(() => createSmsServer({ ...valid, adapters: [mockSmsAdapter(), mockSmsAdapter()] }), /duplicate adapter type "mock"/);
  assert.throws(() => createSmsServer({ ...valid, templates: {} }), TypeError);
  assert.throws(() => createSmsServer({ ...valid, adapterTimeoutMs: 0 }), TypeError);
});

test("one SmsError class across entries", async () => {
  const server = await import("../../dist/server/index.js");

  assert.equal(typeof server.createSmsServer, "function");
  assert.equal(isSmsError(new SmsError("PROVIDER_ERROR")), true);
});
```

  `test/integration/server.test.mjs`:

```js
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { melipayamakAdapter, mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

import { setup, smsCode } from "./fixture.mjs";
import { templates } from "./templates.mjs";

const h = await setup();
const outbox = [];
const scenarios = {};
const serverWith = (overrides = {}) =>
  createSmsServer({ cms: h.client, sealPrivateKeys: [h.keys.privateKey], adapters: [mockSmsAdapter({ outbox, scenarios })], templates, logger: h.logger, adapterTimeoutMs: 100, ...overrides });
const sms = serverWith();

test.after(() => h.destroy());

const enqueue = (template, to, tokens) => h.enqueue({ template, to, tokens }).then((r) => r.id);

test("sendNow without an active provider is NO_ACTIVE_PROVIDER", async () => {
  await assert.rejects(sms.sendNow({ template: "otp", to: "09121234567", tokens: { token: "1" } }), smsCode("NO_ACTIVE_PROVIDER"));
});

test("a tick with no active provider claims nothing", async () => {
  const id = await enqueue("notice", "09121234567", { token: "A" });

  await sms.worker().tick();
  assert.equal((await h.message(id)).status, "queued");
  await h.provider();
});

test("worker sends queued messages and clears sensitive tokens", async () => {
  const otp = await enqueue("otp", "09121234500", { token: "otp-secret-4821" });
  const worker = sms.worker();

  await worker.tick();

  const row = await h.message(otp);

  assert.equal(row.status, "sent");
  assert.match(row.providerMessageId, /^mock-\d+$/);
  assert.equal(row.tokens, null);
  assert.ok(outbox.some((sent) => sent.receptor === "09121234500" && sent.tokens.token === "otp-secret-4821"));
  assert.ok(h.logs.some((entry) => entry.event === "sms.messages.completed"));
});

test("permanent, transient and timeout outcomes", async () => {
  Object.assign(scenarios, { "09120000001": "failed", "09120000002": "throw", "09120000003": "timeout" });

  const failed = await enqueue("notice", "09120000001", { token: "A" });
  const thrown = await enqueue("notice", "09120000002", { token: "A" });
  const timedOut = await enqueue("notice", "09120000003", { token: "A" });

  await sms.worker().tick();
  assert.deepEqual([(await h.message(failed)).status, (await h.message(failed)).lastError], ["failed", "INVALID_RECEPTOR"]);
  assert.deepEqual([(await h.message(thrown)).status, (await h.message(thrown)).lastError, (await h.message(thrown)).tries], ["queued", "PROVIDER_ERROR", 1]);
  assert.deepEqual([(await h.message(timedOut)).status, (await h.message(timedOut)).lastError], ["queued", "PROVIDER_TIMEOUT"]);
});

test("no adapter for the active type and an unknown seal key are retried", async () => {
  const noAdapter = await enqueue("notice", "09121234501", { token: "A" });

  await serverWith({ adapters: [melipayamakAdapter] }).worker().tick();
  assert.deepEqual([(await h.message(noAdapter)).status, (await h.message(noAdapter)).lastError], ["queued", "PROVIDER_UNMAPPED"]);

  const wrongKey = await enqueue("notice", "09121234502", { token: "A" });
  const other = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });

  await serverWith({ sealPrivateKeys: [other.privateKey] }).worker().tick();
  assert.deepEqual([(await h.message(wrongKey)).status, (await h.message(wrongKey)).lastError], ["queued", "SEAL_KEY_UNKNOWN"]);
});

test("sendNow sends, records the result and redacts sensitive tokens", async () => {
  const result = await sms.sendNow({ template: "otp", to: "+98 912 123 4567", tokens: { token: "otp-secret-7391" } });
  const [row] = await h.find("sms-messages", { and: [{ mode: { equals: "immediate" } }, { providerMessageId: { equals: result.messageId } }] });

  assert.match(result.messageId, /^mock-\d+$/);
  assert.equal(row.status, "sent");
  assert.equal(row.receptor, "09121234567");
  assert.deepEqual(row.tokens, { token: "[redacted]" });
});

test("sendNow failures throw SmsError and are recorded", async () => {
  await assert.rejects(sms.sendNow({ template: "otp", to: "09120000001", tokens: { token: "1" } }), smsCode("INVALID_RECEPTOR"));
  await assert.rejects(sms.sendNow({ template: "otp", to: "09120000002", tokens: { token: "1" } }), smsCode("PROVIDER_ERROR"));
  await assert.rejects(sms.sendNow({ template: "otp", to: "123", tokens: { token: "1" } }), smsCode("INVALID_RECEPTOR"));
  await assert.rejects(sms.sendNow({ template: "nope", to: "09121234567", tokens: {} }), smsCode("TEMPLATE_UNKNOWN"));
  await assert.rejects(sms.sendNow({ template: "otp", to: "09121234567", tokens: {} }), smsCode("INVALID_TOKENS"));

  const failed = await h.find("sms-messages", { and: [{ mode: { equals: "immediate" } }, { status: { equals: "failed" } }] });

  assert.deepEqual(failed.map((row) => row.lastError).sort(), ["INVALID_RECEPTOR", "PROVIDER_ERROR"]);
});

test("start and stop log; logs never hold an OTP or a full receptor", async () => {
  const worker = sms.worker({ intervalMs: 60_000 });

  worker.start();
  await worker.stop();
  assert.ok(h.logs.some((entry) => entry.event === "sms.worker.started"));
  assert.ok(h.logs.some((entry) => entry.event === "sms.worker.stopped"));

  const text = JSON.stringify(h.logs);

  for (const secret of ["otp-secret-4821", "otp-secret-7391", "09121234567", "09121234500", "mock-secret-key"]) assert.doesNotMatch(text, new RegExp(secret));
});
```

  (`h.logger` is the fixture's test logger, so the server logs into the same entries the plugin does.)

- [ ] **Step 2: Run to see failures.** Run: `pnpm -C packages/sms test && pnpm -C packages/sms test:integration` —
  Expected: FAIL (`createSmsServer` missing).

- [ ] **Step 3: `src/server/runtime.ts`.** Copy payment's `src/server/runtime.ts` and keep `adapterErrorFields`,
  `callCms`, `withDeadline`, `isTimeout`, `credentialsFor` with these renames: `PaymentError` → `SmsError`,
  `isPaymentError` → `isSmsError`, `PaymentErrorCode` → `SmsErrorCode`, `paymentErrorMessagesFa` →
  `smsErrorMessagesFa` (the map exported by Task 2), `GATEWAY_TIMEOUT` → `PROVIDER_TIMEOUT`, `toPaymentError` →
  `toSmsError`, `PaymentCmsClient` → `SmsCmsClient`. Drop `callbackUrlFor`, `ContextInput`, `contextFor`,
  `lacksVerifiedAmount`, `toReport`. `credentialsFor` keeps its exact error handling (seal error mapped **without**
  `cause`, schema error dropped). The runtime type and `deliver`:

```ts
export type SmsRuntime = {
  cms: SmsCmsClient["sms"];
  adapters: ReadonlyMap<string, SmsAdapter>;
  templates: AnySmsTemplates;
  credentials: Pick<Opener, "open">;
  log: Logger;
  fetch: typeof fetch;
  adapterTimeoutMs: number;
};

export type DeliveryProvider = { providerId: string; providerType: string; sender?: string | undefined; sealedCredentials: string | null };

export type SendOutcome = { kind: "sent"; messageId?: string; providerData?: unknown } | { kind: "failed"; code: string } | { kind: "retry"; code: string };

/**
 * Sends one message through the provider and classifies the result (decision D10). Never throws.
 * Logs carry the template, provider and masked receptor only: never tokens or credentials.
 */
export async function deliver(runtime: SmsRuntime, provider: DeliveryProvider, message: { template: string; receptor: string; tokens: Record<string, string> }): Promise<SendOutcome>
```

  `deliver` body, in order:
  1. `template = runtime.templates.get(message.template)`; missing → `{ kind: "failed", code: "TEMPLATE_UNKNOWN" }`.
  2. `tokens = checkTokens(template, message.tokens)`; an `SmsError` → `{ kind: "failed", code: "INVALID_TOKENS" }`.
  3. `adapter = runtime.adapters.get(provider.providerType)` and `mapping = template.providers[provider.providerType]`;
     either missing → `{ kind: "retry", code: "PROVIDER_UNMAPPED" }`.
  4. `credentials = await credentialsFor(runtime, adapter, provider.sealedCredentials)`; an `SmsError` →
     `{ kind: "retry", code: error.code }`.
  5. `result = await withDeadline(runtime.adapterTimeoutMs, (signal) => adapter.send({ credentials, mapping, template,
     receptor: message.receptor, tokens, ...(provider.sender ? { sender: provider.sender } : {}), fetch: runtime.fetch,
     signal, logger: runtime.log.child({ provider: provider.providerType }) }))`.
  6. `sent` → log debug `sms.provider.sent` (`template`, `provider`, `receptor: maskReceptor(...)`, `durationMs`) and
     return `{ kind: "sent", messageId, providerData: result.providerData === undefined ? undefined :
     adapter.redact(result.providerData) }` (omit undefined keys). `failed` → log warn `sms.provider.refused` (plus
     `code: result.failureCode`) and return `{ kind: "failed", code: result.failureCode }`.
  7. A throw from step 5 → `code = isTimeout(error) ? "PROVIDER_TIMEOUT" : "PROVIDER_ERROR"`; log warn
     `sms.provider.send_failed` with `...adapterErrorFields(error)` (never the error itself); return
     `{ kind: "retry", code }`.
  Any other unexpected throw in steps 1–4 is caught by one outer `try` and becomes `{ kind: "retry", code:
  "PROVIDER_ERROR" }` with an `error`-level log `sms.delivery.crashed` carrying `adapterErrorFields(error)`.

- [ ] **Step 4: `src/server/worker.ts`.** Shape of payment's `createWorker` (`tick` serializes passes on one
  promise chain; `stop` waits for the running pass), but not started on creation:

```ts
export type SmsWorkerOptions = { intervalMs?: number; leaseMs?: number };

export type SmsWorker = {
  /** Schedules a pass every `intervalMs`. Calling it twice does nothing. */
  start(): void;
  /** Runs one pass now (after any running pass). For tests and cron-style hosts. */
  tick(): Promise<void>;
  /** Stops scheduling and waits for the running pass. */
  stop(): Promise<void>;
};

const DEFAULT_INTERVAL_MS = 10_000;
const DEFAULT_LEASE_MS = 60_000;
const MAX_BATCH = 20;

/** Messages per pass: the whole batch must finish inside one lease, even if every send hits the timeout. */
export function batchSize(leaseMs: number, adapterTimeoutMs: number): number {
  return Math.max(1, Math.min(MAX_BATCH, Math.floor(leaseMs / adapterTimeoutMs) - 1));
}
```

  One pass: `callCms(cms.claimMessages({ limit: batchSize(leaseMs, adapterTimeoutMs), leaseMs }))`; for each message,
  sequentially, `outcome = await deliver(runtime, provider, message)`, then `callCms(cms.reportMessage({ messageId,
  claimedAt, providerId, providerType, result }))` where `result` is `{ outcome: "sent", providerMessageId?,
  providerData? }`, `{ outcome: "failed", code }` or `{ outcome: "retry", code }`. A report that throws is logged
  `error` `sms.message.report_failed` (`messageId`, `...adapterErrorFields(error)`) and the pass continues; the lease
  expires and the message is claimed again. Count `sent`, `failed`, `retry`. After the pass log `info`
  `sms.messages.completed` with the counts and `durationMs` when `claimed > 0`, `debug` when idle. A pass that throws
  (CMS down) logs `error` `sms.messages.failed` with `adapterErrorFields(error)`; the timer keeps running. `start`
  logs `sms.worker.started` (`intervalMs`, `leaseMs`); `stop` logs `sms.worker.stopped`. Validate options with
  `TypeError` (`intervalMs` and `leaseMs` positive integers; `leaseMs` greater than `adapterTimeoutMs`).

- [ ] **Step 5: `src/server/create-server.ts`.**

```ts
export type SmsServerOptions<T extends AnySmsTemplates = AnySmsTemplates> = {
  /** Operations client for `smsContract`, sending the service token on every call. */
  cms: SmsCmsClient;
  sealPrivateKeys: PrivateKeyInput[];
  adapters: SmsAdapter[];
  /** The shared templates module; it types `sendNow`. */
  templates: T;
  logger: Logger;
  fetch?: typeof fetch;
  /** How long opened credentials stay in memory. Default 60 s. */
  credentialsTtlMs?: number;
  /** Deadline for one provider send. Default 5 s. */
  adapterTimeoutMs?: number;
  /** How long `sendNow` reuses the active provider it read. Default 10 s; switching provider takes effect after it. */
  providerCacheMs?: number;
};

export type SendNowResult = { messageId?: string };

export type SmsServer<T extends AnySmsTemplates = AnySmsTemplates> = {
  worker(options?: SmsWorkerOptions): SmsWorker;
  /** Sends now (OTP) and records the result. Throws `SmsError` when the message was not sent (D12). */
  sendNow(input: SmsMessageInput<T>): Promise<SendNowResult>;
};
```

  `createSmsServer` validates with `TypeError`: `cms?.sms` missing → `"createSmsServer requires cms."`; no adapters →
  `"createSmsServer requires at least one adapter."`; duplicate type →
  `` `createSmsServer: duplicate adapter type "${type}".` ``; `templates?.get` not a function →
  `"createSmsServer requires templates from defineSmsTemplates."`; `adapterTimeoutMs`, `credentialsTtlMs`,
  `providerCacheMs` not positive → `` `createSmsServer: ${name} must be positive.` ``. Credentials:
  `createOpener({ privateKeys: sealPrivateKeys, purpose: SMS_SEAL_PURPOSE, cacheTtlMs: credentialsTtlMs })`. Logger:
  `logger.child({ module: "sms.server" })`.

  `sendNow(input)`, in order:
  1. `template = templates.get(input.template)` or throw `SmsError("TEMPLATE_UNKNOWN", { template })`;
     `tokens = checkTokens(template, input.tokens)` (throws `INVALID_TOKENS`);
     `receptor = normalizeReceptor(input.to)` or throw `SmsError("INVALID_RECEPTOR", { template: template.name })`.
  2. `provider = await activeProvider()`: a cached `callCms(cms.getActiveProvider({}))` for `providerCacheMs`
     (cache successes only; `NO_ACTIVE_PROVIDER` arrives as `SmsError` through `toSmsError`).
  3. `outcome = await deliver(runtime, provider, { template: template.name, receptor, tokens })`.
  4. Record: `cms.recordImmediate({ template, receptor, tokens: template.sensitive ? redactTokens(tokens) : tokens,
     providerId, providerType, result })`, `result` = `{ outcome: "sent", providerMessageId?, providerData? }` or
     `{ outcome: "failed", code }` (a `retry` outcome is recorded as `failed`: an immediate send is not retried). A
     throwing record is logged `error` `sms.immediate.record_failed` (`template`, `...adapterErrorFields(error)`) and
     never thrown.
  5. `sent` → return `{ messageId }` (omit when undefined). Otherwise throw
     `new SmsError(isSmsErrorCode(code) ? code : "PROVIDER_ERROR", { template: template.name, ...(isSmsErrorCode(code) ? {} : { providerCode: code }) })`.

  `src/server/index.ts`:

```ts
export { createSmsServer, type SendNowResult, type SmsServer, type SmsServerOptions } from "./create-server.js";
export type { SmsCmsClient } from "./runtime.js";
export type { SmsWorker, SmsWorkerOptions } from "./worker.js";
export type { PrivateKeyInput } from "@nexload-sdk/seal/open";
```

- [ ] **Step 6: Run the tests.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/sms test && pnpm -C packages/sms test:integration && pnpm -C packages/sms lint
```

Expected: all `fail 0`; lint 0.

- [ ] **Step 7: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/src/server packages/sms/test/unit/server-options.test.mjs packages/sms/test/integration/server.test.mjs packages/sms/test/integration/fixture.mjs && git commit -m "feat(sms): add createSmsServer with worker and sendNow

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 13: README, package guide and repo docs

**Files:**
- Create: `packages/sms/README.md`, `docs/packages/sms.md`
- Modify: `docs/README.md`, `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`

- [ ] **Step 1: `packages/sms/README.md`.** Follow `packages/payment/README.md` section by section (title and
  one-line summary, Install, Entry points table, Quick start, Templates, CMS setup, API setup, Providers, Logging,
  Security, Testing adapters, Caveats). Facts to state, all implemented in Tasks 1–12:
  - Entry points: `.` (descriptors, `defineSmsTemplates`, `smsContract`, `SmsError`, receptor helpers; no Payload,
    no network), `./payload` (`smsPlugin`, `enqueueSms`; CMS only), `./payload/client` (admin components, browser),
    `./server` (`createSmsServer`; API only, Node), `./server/adapters` (`mockSmsAdapter`, `kavenegarAdapter`,
    `melipayamakAdapter`), `./testing` (`runSmsAdapterContract`).
  - One templates module imported by both CMS and API; import descriptors there, never adapters.
  - `SmsRegister` augmentation example (`declare module "@nexload-sdk/sms" { interface SmsRegister { templates: typeof templates } }`).
  - CMS: `smsPlugin({ sealPublicKey, serviceToken, isAdmin, providerTypes, templates, retry? })` options table with
    defaults (`retry.maxTries` 3, `retry.baseDelayMs` 30 000, doubling).
  - `enqueueSms(req, { template, to, tokens })` joins `req`'s transaction; returns `{ queued: false, reason:
    "invalid-receptor" }` for a non-mobile receptor; throws `TEMPLATE_UNKNOWN` / `INVALID_TOKENS`.
  - API: `createSmsServer({ cms, sealPrivateKeys, adapters, templates, logger, ... })` options table with defaults;
    `sms.worker({ intervalMs }).start()`; `sms.sendNow(...)` and its errors (D12).
  - Exactly one active provider; activation is refused with `PROVIDER_UNMAPPED` when a template lacks that type's
    mapping.
  - Sensitive templates: tokens hidden from every Payload read, cleared after a final outcome, redacted in the
    immediate log; such messages cannot be retried from the admin.
  - Delivery is at-least-once (lease expiry, the D11 gap): providers may receive a duplicate.
  - Error code table (12 codes, HTTP status from Task 5).
  - Melipayamak: shared-line `bodyId`, `password` is the web-service API key, a `;` inside a token becomes `؛`.
  - Kavenegar: token names `token`, `token2`, `token3`, `token10`, `token20`; spaces rule (D7).
  - Runtime: SQL adapters only (payload-db); Node `>=20.9.0` for `./server`.

- [ ] **Step 2: `docs/packages/sms.md`.** Use the section list of `docs/packages/payment.md`: Problem and
  ownership, Boundaries (CMS holds sealed tokens only; API holds private keys and calls providers), Invariants
  (one active provider; only the lease holder reports; sensitive tokens never readable; a template mapped for every
  active type), Jobs and worker (claim, deliver, report; backoff; batch formula), Change checklist, Verification
  (commands of Task 17). End with **Migrating persianpartshop**:
  - OTP sends move from the CMS `otps` collection hook to the API: call `sms.sendNow({ template: "otp", to, tokens:
    { token: code } })` where the OTP is created.
  - Replace `lib/committed-sms.ts` calls with `enqueueSms(req, ...)` on the same `req`.
  - Remove the `sms-queue` collection and `modules/sms/queue-worker.ts`; the `sms-messages` collection and
    `sms.worker().start()` replace them. Move Kavenegar pattern names into the templates module.
  - Remove `DISABLE_SMS`; register `mockSmsAdapter()` and activate a `mock` provider in development.
  - Re-enter the Kavenegar API key in the `sms-providers` admin (it is sealed with purpose `nexload:sms`).

- [ ] **Step 3: Repo docs.**
  - `docs/README.md`: in the status table, replace the row
    `| SMS transport + delivery queue | Parked | docs/superpowers/specs/2026-11-22-sms-module-design.md |` with
    `| \`@nexload-sdk/sms\` (templates, Payload plugin, API server, Kavenegar and Melipayamak adapters) | Done | \`docs/packages/sms.md\`, \`docs/superpowers/specs/2026-12-14-sms-design.md\` |`;
    in the tree after the `seal.md` line add
    `│   ├── sms.md                             # Transactional SMS (@nexload-sdk/sms): templates, queue, worker, adapters`;
    in the reading path after the `seal.md` item add `   - [\`docs/packages/sms.md\`](./packages/sms.md)`.
  - `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`: after the **Seal** row add
    `| **SMS** | Transactional SMS: typed templates shared by CMS and API, Payload plugin (sealed provider credentials, queue and log), API worker and immediate sends, Kavenegar and Melipayamak adapters. Details: \`docs/packages/sms.md\`. | \`packages/sms\` | \`@nexload-sdk/sms\` |`;
    in the tree after the `seal/` line add
    `├── sms/              -> @nexload-sdk/sms                 (Transactional SMS: templates, Payload plugin, API worker, adapters)`.

- [ ] **Step 4: Verify.** Run:

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && grep -c "sms" docs/README.md docs/architecture/PROJECT-KNOWLEDGE-BASE.md && ! grep -n "console\." packages/sms/README.md docs/packages/sms.md && echo ok
```

  Expected: non-zero counts, then `ok`. Then check every code identifier the README names exists:
  `pnpm -C packages/sms build` and grep `packages/sms/dist/**/*.d.ts` for each exported name used in the README.

- [ ] **Step 5: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/sms/README.md docs/packages/sms.md docs/README.md docs/architecture/PROJECT-KNOWLEDGE-BASE.md && git commit -m "docs(sms): add README, package guide and persianpartshop migration

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 14: Docs site pages (`apps/docs`)

Mirror commits `7e528a9` (payment) and `668bcd2` (seal): run `git show --stat 668bcd2` and read
`git show 668bcd2 -- apps/docs/src apps/docs/scripts apps/docs/tests apps/docs/astro.config.mjs apps/docs/examples`
first. Family `payload`; sidebar right after Seal.

**Files:**
- Create: `apps/docs/src/content/docs/packages/sms/index.mdx`, `.../guides.mdx`, `.../api.mdx`, `.../optimization.mdx`,
  `.../agents.mdx`, `apps/docs/examples/sms.ts`
- Modify: `apps/docs/astro.config.mjs`, `apps/docs/src/content.config.ts`, `apps/docs/src/lib/package-catalog.ts`,
  `apps/docs/scripts/api-packages.mjs`, `apps/docs/scripts/generate-markdown.mjs`, `apps/docs/tests/bundles.test.mjs`,
  `apps/docs/tests/contracts.test.mjs`, `apps/docs/examples/tsconfig.json`,
  `apps/docs/src/content/docs/start/choose-a-package.mdx`, `apps/docs/src/content/docs/start/payload-packages.mdx`,
  `apps/docs/src/content/docs/agents/domain-skills.mdx`
- Regenerated (commit them): `apps/docs/.astro/collections/docs.schema.json`, `apps/docs/.astro/content-modules.mjs`,
  `apps/docs/public/**`, `apps/docs/src/generated/api-catalog.json`

- [ ] **Step 1: Wiring edits.**
  - `astro.config.mjs`: after `packageSidebar("Seal", "packages/seal"),` add `packageSidebar("SMS", "packages/sms"),`.
  - `src/content.config.ts`: after `"seal",` add `"sms",`.
  - `src/lib/package-catalog.ts`: `import sms from "../../../../packages/sms/package.json";` after the `seal` import;
    after the seal entry:

```ts
  {
    id: "sms",
    label: "SMS",
    manifest: sms,
    family: "payload",
    sourcePath: "packages/sms",
    docsPath: "/packages/sms/",
    runtimes: ["Payload CMS", "Node.js", "Payload Admin UI", "ESM"],
    skills: ["sms-cms", "sms-api", "sms-adapter"],
    maturity: "stable",
    releaseStatus: "upcoming",
  },
```

  - `scripts/api-packages.mjs`: after the seal entry add the `sms` entry with the six export paths
    (`@nexload-sdk/sms`, `/payload`, `/payload/client`, `/server`, `/server/adapters`, `/testing`), same shape as
    payment's entry with `packages/sms` paths.
  - `scripts/generate-markdown.mjs` `familyOf` and `tests/bundles.test.mjs` `family`: change
    `id === "payment" || id === "seal"` to `id === "payment" || id === "seal" || id === "sms"`.
  - `tests/contracts.test.mjs` `packageRoutes`: after `seal: "seal",` add `sms: "sms",`.
  - `examples/tsconfig.json`: add paths for `@nexload-sdk/sms`, `@nexload-sdk/sms/payload`,
    `@nexload-sdk/sms/server`, `@nexload-sdk/sms/server/adapters` → `../../packages/sms/src/...index.ts`.
  - `start/choose-a-package.mdx`: after the seal row add
    `| Send transactional SMS and OTP through Kavenegar or Melipayamak, queued from Payload | [\`@nexload-sdk/sms\`](/nexload-sdk/packages/sms/) |`
  - `start/payload-packages.mdx`: after the Seal row add
    `| [SMS](/nexload-sdk/packages/sms/) | Transactional SMS: typed templates, sealed provider credentials, a queue and log in Payload, an API worker and immediate sends. |`
  - `agents/domain-skills.mdx`: after the seal block add an `### SMS (\`@nexload-sdk/sms\`)` block listing
    `sms-cms`, `sms-api`, `sms-adapter`, each with `--skill <name>` and its description copied from the SKILL.md files
    of Task 15 (write Task 15's descriptions first if needed; they must match exactly).

- [ ] **Step 2: `examples/sms.ts`.** A type-checked example (no top-level side effects beyond definitions): a
  templates module with `kavenegarDescriptor` and `melipayamakDescriptor` (`otp` sensitive with `token`; `order-shipped`
  with `token` and optional `token10`), the `SmsRegister` augmentation, an `smsPlugin({...})` call reading env values
  through `process.env`, an `enqueueSms` call inside an exported `afterChange`-style function taking `req`, and
  `createSmsServer({...})` with `kavenegarAdapter`, `melipayamakAdapter`, an exported `startSms()` that calls
  `sms.worker().start()` and an exported `sendOtp(to, code)` that calls `sms.sendNow`. Copy the env and client setup
  style from `apps/docs/examples/payment.ts`.

- [ ] **Step 3: Pages.** Copy the structure (frontmatter keys, headings, components) of
  `apps/docs/src/content/docs/packages/payment/*.mdx`, with content from `packages/sms/README.md` and
  `docs/packages/sms.md`:
  - `index.mdx`: what it is, entry points, the CMS/API split diagram in text, install, quick start.
  - `guides.mdx`: templates and register; CMS setup; API setup; providers (Kavenegar, Melipayamak, mock); sensitive
    templates; retries and admin retry; writing an adapter with `runSmsAdapterContract`; migrating persianpartshop.
  - `api.mdx`: same as payment's (it renders the generated catalog for `sms`).
  - `optimization.mdx`: batch and lease formula, `providerCacheMs`, `credentialsTtlMs`, one worker per deployment.
  - `agents.mdx`: the three skills with `npx skills add gecut/nexload-sdk --skill sms-cms` (and the others), a
    Project AGENTS.md snippet ("For @nexload-sdk/sms, load sms-cms in CMS code, sms-api in API code and sms-adapter
    for provider adapters. CMS code never imports @nexload-sdk/sms/server."), the scoped bundle link
    `/nexload-sdk/packages/sms/llms.txt`, and two prompts.

- [ ] **Step 4: Regenerate and build.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/sms build && pnpm -C apps/docs content:api:write && pnpm -C apps/docs content:llms:write && pnpm -C apps/docs content:examples && pnpm -C apps/docs build
```

  Expected: every command exits 0; `astro check` reports 0 errors.

- [ ] **Step 5: Tests and freshness.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C apps/docs test && pnpm -C apps/docs content:api && pnpm -C apps/docs content:llms
```

  Expected: docs tests `fail 0`; both `--check` scripts exit 0.

- [ ] **Step 6: Review the diff.** `git status --short apps/docs` must list only the files above plus regenerated
  `public/**` (new `packages/sms/*`, updated `llms*.txt`, `markdown-manifest.json`, `agents/domain-skills.md`,
  `start/*.md`), `.astro/collections/docs.schema.json`, `.astro/content-modules.mjs` and
  `src/generated/api-catalog.json`. Never stage `apps/docs/dist`.

- [ ] **Step 7: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add apps/docs/src apps/docs/scripts apps/docs/tests apps/docs/examples apps/docs/astro.config.mjs apps/docs/public apps/docs/.astro/collections/docs.schema.json apps/docs/.astro/content-modules.mjs && git commit -m "docs(site): add @nexload-sdk/sms package pages

Overview, guides, API reference, optimization and agent pages, a
type-checked example, and the catalog, sidebar, content schema, API
generator and test wiring for the new package. Regenerated API catalog
and Markdown bundles.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 15: Skills `sms-cms`, `sms-api`, `sms-adapter`

Mirror `skills/payment/{cms,api,adapter}` and the limits fixed in commit `d97e77a` (`git show d97e77a` first).

**Files:**
- Create: `skills/sms/cms/SKILL.md`, `skills/sms/cms/references/plugin-api.md`, `skills/sms/cms/evals/evals.json`,
  `skills/sms/cms/evals/trigger-evals.json`; the same four for `skills/sms/api` (`references/server-api.md`) and
  `skills/sms/adapter` (`references/adapter-contract.md`)
- Modify: `skills/nexload-sdk/SKILL.md` (router table)

- [ ] **Step 1: Write the skills.** Frontmatter `name: sms-cms` / `sms-api` / `sms-adapter`; `description` at most
  350 characters, saying when to use it and naming the entry point. Bodies follow the payment skill of the same role:
  - `sms-cms`: `smsPlugin` options, templates module and `SmsRegister`, `enqueueSms` on `req`, providers and activation
    guard, sensitive templates, admin retry, never import `./server` in CMS.
  - `sms-api`: `createSmsServer` options, `worker().start()` / `stop()` on shutdown, `sendNow` errors (D12), service
    token in `baseInit`, logging rules (masked receptor, no tokens).
  - `sms-adapter`: `defineSmsAdapterDescriptor` (root, no network) vs `defineSmsAdapter` (`./server/adapters`), the
    `SendResult` rule (`failed` permanent, throw transient), `redact`, token sanitizing, `runSmsAdapterContract`
    fixtures.
  Every import a skill shows must exist in the built `.d.ts` (`pnpm -C packages/sms build` first). If a body cites a
  `packages/sms/...` path, also say the same file is under `node_modules/@nexload-sdk/sms/` in a consumer project.
  Links stay inside the skill folder.

- [ ] **Step 2: Evals.** `evals/evals.json`: at least 3 cases, each with a `prompt` (copy the field set of
  `skills/payment/cms/evals/evals.json`). `evals/trigger-evals.json`: at least 10 entries, at least 3 that should
  trigger and 3 that should not (same shape as payment's).

- [ ] **Step 3: Router.** In `skills/nexload-sdk/SKILL.md`, after the `@nexload-sdk/seal` row add:

```markdown
| `@nexload-sdk/sms` | `sms-cms` | Payload plugin, templates, enqueueSms, providers, sensitive templates |
| | `sms-api` | SMS server, worker, sendNow |
| | `sms-adapter` | Provider adapters, contract suite, mock adapter |
```

- [ ] **Step 4: Check.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/sms build && pnpm skills:check
```

  Expected: exit 0, no errors for `sms-*`. Fix exactly what it reports (length, missing eval fields, unknown import,
  router row).

- [ ] **Step 5: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add skills/sms skills/nexload-sdk/SKILL.md && git commit -m "docs(skills): add sms-cms, sms-api and sms-adapter skills

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

  If Task 14's `domain-skills.mdx` descriptions were written before these, make them equal now, re-run Task 14
  Steps 4–5, and commit the docs change with `docs(site): sync sms skill descriptions`.

---

## Task 16: Changeset

**Files:** Create `.changeset/sms-initial.md`.

- [ ] **Step 1: Create the file.**

```markdown
---
"@nexload-sdk/sms": minor
---

Add `@nexload-sdk/sms`: transactional SMS for Payload projects with a separate API service. Typed templates shared by CMS and API (`defineSmsTemplates`, per-provider mapping checked at startup), a Payload plugin with sealed provider credentials, one active provider, a queue and log (`sms-messages`) and `enqueueSms` on the request's transaction, and an API server (`createSmsServer`) with a leased worker, backoff retries and `sendNow` for OTP. Adapters: Kavenegar (`verify/lookup`), Melipayamak (shared-line `BaseServiceNumber`) and a mock. Entry points: `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters`, `./testing`.

Requires Payload `>=3.85.0 <4.0.0` with a SQL adapter, and Node `>=20.9.0` for `./server`.
```

- [ ] **Step 2: Verify.** Run: `cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm changeset status 2>&1 | grep -n "sms"`
  — Expected: a line naming `@nexload-sdk/sms` with a minor bump.

- [ ] **Step 3: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add .changeset/sms-initial.md && git commit -m "chore(changeset): add @nexload-sdk/sms initial release

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 17: Final verification

**Files:** none, unless a check fails (then fix in the owning task's files and commit with `fix(sms): ...`).

- [ ] **Step 1: Package checks.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/sms build && pnpm -C packages/sms lint && pnpm -C packages/sms test && pnpm -C packages/sms test:integration
```

  Expected: `Build successful!`, lint exit 0, unit and integration `fail 0`, both `tsc` type tests exit 0.

- [ ] **Step 2: Payment is unchanged.** Run: `pnpm -C packages/payment test` — Expected: `fail 0`.

- [ ] **Step 3: Hygiene.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && ! grep -rn "console\." packages/sms/src && ! grep -rln "payload-db" packages/sms/dist --include=*.d.ts && ! grep -rn "from \"payload\"\|server/" packages/sms/dist/index.js && echo clean
```

  Expected: `clean` (no console; no public type names payload-db; the root entry imports neither Payload nor the
  server code). `test/unit/internal-deps.test.mjs` checks the same for payload-db.

- [ ] **Step 4: Docs site and skills.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C apps/docs build && pnpm -C apps/docs test && pnpm -C apps/docs content:api && pnpm -C apps/docs content:llms && pnpm -C apps/docs content:examples && pnpm skills:check
```

  Expected: all exit 0. `git status --short` must show no change after the docs build; if it does, regenerate and
  commit with `docs(site): refresh generated sms content`.

- [ ] **Step 5: Workspace build.** Run: `pnpm build` — Expected: turbo reports all tasks successful.

- [ ] **Step 6: enola.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && enola --generate && enola check; echo "enola check exit: $?"
```

  Exit codes: `0` clean, `1` regression under the repo policy, `2` error, `3` baseline not comparable. On `1`, fix
  layer, cycle or coupling regressions this plan introduced (for example `src/index.ts` or `src/adapter/**` importing
  `src/server/**` or `src/payload/**`, or `src/payload/**` importing `src/server/**`) and re-run. Findings nothing
  enforced are reports: list them in the final report, say nothing enforced them, and let the user decide. Do not
  revert work over them. Never change `--fail-on`. Never run `enola baseline pin`. On `3`, report it and stop there.

- [ ] **Step 7: Final report.** Report: commits (`git log --oneline -20`), unit and integration test counts, the
  `enola check` exit code and any unenforced findings, the result of the Kavenegar and Melipayamak endpoint checks
  (Task 7 Step 7, Task 8 Step 1), and anything adapted from this plan (for example a Payload type that needed a cast,
  or an ESLint rule name). Confirm `docs/prompts/faralist-nexload-adoption.md` was never staged.
