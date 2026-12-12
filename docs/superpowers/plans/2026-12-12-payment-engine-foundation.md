# Payment engine foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `@nexload-sdk/payment` with its core, Payload plugin, API server, card-to-card flow and a deterministic
`mock` adapter, proven end to end, so each real gateway adapter is a self-contained follow-up plan.

**Architecture:** One package with four entry points (`.`, `./payload`, `./server`, `./server/adapters`) plus
`./payload/client` (admin React components) and `./testing` (adapter contract suite). CMS owns state and admin and
makes no outbound calls. API owns provider traffic and reaches CMS only through a `payload-operations` contract
authenticated by a service token. Every CMS state change is an optimistic conditional update; the single-success
guarantee is a unique `successKey`.

**Tech Stack:** TypeScript, ESM-only, `@nexload-sdk/bundler` (`createBundler(..., false)`, platform neutral), Payload
`>=3.85.0 <4.0.0`, Zod 4, `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-hooks` (`runAfterCommit`),
`@nexload-sdk/persian` (`Money`, `money`, `convertMoney`), `@nexload-sdk/logger`, `@noble/curves`, `@noble/hashes`,
`@noble/ciphers`. Tests: `node:test` against `dist/`, SQLite via `@payloadcms/db-sqlite`.

**Spec:** [`docs/superpowers/specs/2026-12-12-payment-engine-design.md`](../specs/2026-12-12-payment-engine-design.md).
Section numbers below (§N) refer to it.

**Out of this plan (one follow-up plan each, written later from the gateway references in
[`docs/research/payment-gateways/`](../../research/payment-gateways/README.md)):** `zibal`, `zarinpal`, `snapppay`,
`digipay`, `behpardakht` adapters. Each must pass the contract suite from Task 3 with recorded fixtures.

## Global Constraints

- Work on `main`. Edit `src/`, never `dist/`. Commit by path.
- Package `packages/payment`, name `@nexload-sdk/payment`, `"type": "module"`, `engines.node >=20.9.0`, layout and
  build copied from `packages/seo` (`esbuild.config.mjs`, `eslint.config.mjs`, `tsconfig.json`).
- Peers: `payload >=3.85.0 <4.0.0` (optional), `@nexload-sdk/payload-hooks` (optional, needed by `./payload`),
  `zod >=4.1.0 <5.0.0`. Dependencies: `@nexload-sdk/payload-operations`, `@nexload-sdk/persian`,
  `@nexload-sdk/logger`, the three `@noble/*` libraries.
- `.`, `./server`, `./server/adapters`, `./testing` never import `payload`. `./payload` never imports `./server`.
  `./payload` makes no outbound HTTP (no `fetch` in `src/payload/**`).
- Money is always `Money` from `@nexload-sdk/persian`. No bare amounts in stored fields, operation schemas or adapter
  context. Unit conversion to a provider's wire unit happens only inside the adapter.
- Collection slugs are prefixed `payment-`.
- Before writing any log call, catch block, job or outbound call, load the `logger` skill (`skills/logger/SKILL.md`)
  and follow its Decision flow. No `console.*`. Never log credentials, full card numbers, national codes or tokens.
- Attempt TTL default 30 min. Adapter HTTP timeout default 15 s (`AbortSignal.timeout`). Reconcile interval default:
  the smallest `reconcileAfterMs` among registered adapters, floored at 30 s. Overdue-delivery age default 7 days.
- `adjustmentPercent`: two decimals, `-100 < x <= 100`, default `0`. `roundingStep` default `money(1, 'IRT')`.
- `owner` is required on invoices; no guest checkout.
- After each task that changes structure: `enola --generate` then `enola check`. Report unenforced findings to the
  user; never re-pin a baseline you did not pin.

## Review Focus

1. **Concurrent callback and reconciler on one attempt** — two `recordVerification` calls with success for the same
   authority must leave exactly one verification row with `successKey` and one `onInvoicePaid` event (Task 9).
2. **Price changed between list and start** — the admin edits `adjustmentPercent` after the customer saw the list;
   `startAttempt` must refuse with `PRICE_CHANGED` instead of charging a different amount (Task 8).
3. **Forged or replayed callback** — a callback whose parsed `authority` differs from the stored one must not change
   any state and must redirect with `status=error` (Task 13).
4. **IRT invoice, IRR provider** — `verifiedAmount` in IRR equal to an IRT `payableAmount` after conversion must be
   `paid`, and one Rial off must be `AMOUNT_MISMATCH` (Task 9).
5. **Same idempotency key, different method** — a second `startAttempt` with the key of an existing attempt but
   another `methodId` must fail `IDEMPOTENCY_CONFLICT`, not return the first attempt (Task 8).

---

## File structure

```
packages/payment/
  package.json  esbuild.config.mjs  eslint.config.mjs  tsconfig.json  README.md
  src/index.ts                      root entry (re-exports core, adapter, seal, contract)
  src/core/errors.ts                PaymentError + code list
  src/core/status.ts                attempt / invoice transition tables
  src/core/pricing.ts               computePayable
  src/core/refund.ts                refundBreakdown
  src/adapter/types.ts              descriptor, implementation, context, Redirect, VerifyResult
  src/adapter/define.ts             defineAdapterDescriptor, defineAdapter
  src/adapter/redirect-form.ts      buildRedirectForm
  src/adapter/mock-descriptor.ts    mockDescriptor
  src/seal/seal.ts                  generateSealKeyPair, sealCredentials
  src/seal/open.ts                  openCredentials (exported from ./server only)
  src/contract/schemas.ts           shared zod schemas (MoneySchema, RedirectSchema, ...)
  src/contract/index.ts             paymentContract
  src/payload/index.ts              paymentPlugin, createInvoice, cancelInvoice, markDelivered
  src/payload/plugin.ts
  src/payload/options.ts            PaymentPluginOptions + resolution
  src/payload/collections/*.ts      one file per collection (§6.1–6.7)
  src/payload/access.ts             service-token check, owner/admin predicates
  src/payload/transitions.ts        conditional-update helper
  src/payload/operations/*.ts       one file per contract operation handler
  src/payload/events.ts             writeEvent, dispatchEvent
  src/payload/jobs.ts               redispatch, review-overdue tasks
  src/payload/admin-endpoints.ts    approve / reject / refund / retry-task endpoints
  src/payload/client/index.ts       'use client' admin components
  src/server/index.ts               createPaymentServer, openCredentials
  src/server/create-server.ts
  src/server/callback.ts
  src/server/worker.ts
  src/server/credentials-cache.ts
  src/server/adapters/index.ts      mockAdapter (real adapters added by follow-up plans)
  src/server/adapters/mock.ts
  src/testing/index.ts              runAdapterContract
  src/cli/keygen.ts                 bin nexload-payment-keygen
  test/unit/*.test.mjs
  test/integration/fixture.mjs  test/integration/*.test.mjs
docs/packages/payment.md
.changeset/payment-initial.md
```

---

### Task 1: Package scaffold, errors, status machine

**Files:**
- Create: `packages/payment/{package.json,esbuild.config.mjs,eslint.config.mjs,tsconfig.json}`, `src/index.ts`,
  `src/core/errors.ts`, `src/core/status.ts`
- Test: `packages/payment/test/unit/status.test.mjs`, `test/unit/errors.test.mjs`

**Interfaces:**
- Produces:
  - `type PaymentErrorCode = 'INVOICE_NOT_OPEN' | 'INVOICE_EXPIRED' | 'METHOD_UNAVAILABLE' | 'PRICE_CHANGED' |
    'IDEMPOTENCY_CONFLICT' | 'REVIEW_PENDING' | 'NOT_OWNER' | 'ATTEMPT_NOT_FOUND' | 'INVALID_TRANSITION' |
    'AUTHORITY_MISMATCH' | 'AMOUNT_MISMATCH' | 'GATEWAY_TIMEOUT' | 'GATEWAY_ERROR' | 'VERIFY_WINDOW_MISSED' |
    'INVALID_CREDENTIALS' | 'TEST_CREDENTIALS_IN_LIVE' | 'SEAL_KEY_UNKNOWN' | 'SEAL_INVALID' |
    'REFUND_EXCEEDS_PAID' | 'DELIVERY_NOT_PENDING' | 'ITEMS_SUM_MISMATCH'`
  - `class PaymentError extends Error { code: PaymentErrorCode; messageFa: string; details?: Record<string, unknown> }`
    and `isPaymentError(x): x is PaymentError`.
  - `type AttemptStatus = 'created' | 'redirected' | 'verifying' | 'paid' | 'failed' | 'cancelled' | 'expired' |
    'awaiting-review' | 'rejected'`; `type InvoiceStatus = 'open' | 'awaiting-review' | 'paid' |
    'partially-refunded' | 'refunded' | 'cancelled'`.
  - `canTransitionAttempt(from, to): boolean`, `canTransitionInvoice(from, to): boolean`.

- [ ] **Step 1: Scaffold the package** from `packages/seo`: exports `.`, `./payload`, `./payload/client`, `./server`,
  `./server/adapters`, `./testing`, `./package.json`; `bin: { "nexload-payment-keygen": "./dist/cli/keygen.js" }`;
  scripts `build`, `lint: eslint src`, `test: pnpm build && node --test test/unit/*.test.mjs`,
  `test:integration: pnpm build && node --test --test-force-exit test/integration/*.test.mjs`. Bundler entries: every
  file in the structure ending `index.ts` plus `src/cli/keygen.ts`.

- [ ] **Step 2: Write the failing tests**

```js
test("attempt transitions", () => {
  assert.equal(canTransitionAttempt("created", "redirected"), true);
  assert.equal(canTransitionAttempt("created", "awaiting-review"), true);
  assert.equal(canTransitionAttempt("redirected", "verifying"), true);
  assert.equal(canTransitionAttempt("verifying", "verifying"), true); // pending re-check
  assert.equal(canTransitionAttempt("verifying", "paid"), true);
  assert.equal(canTransitionAttempt("awaiting-review", "rejected"), true);
  assert.equal(canTransitionAttempt("paid", "failed"), false);
  assert.equal(canTransitionAttempt("rejected", "paid"), false);
});
test("invoice transitions", () => {
  assert.equal(canTransitionInvoice("open", "awaiting-review"), true);
  assert.equal(canTransitionInvoice("awaiting-review", "open"), true);
  assert.equal(canTransitionInvoice("paid", "partially-refunded"), true);
  assert.equal(canTransitionInvoice("partially-refunded", "refunded"), true);
  assert.equal(canTransitionInvoice("cancelled", "paid"), false); // late success keeps cancelled (§7.5)
  assert.equal(canTransitionInvoice("refunded", "open"), false);
});
test("PaymentError carries code and Persian message", () => {
  const e = new PaymentError("PRICE_CHANGED");
  assert.equal(e.code, "PRICE_CHANGED");
  assert.ok(e.messageFa.length > 0);
  assert.equal(isPaymentError(e), true);
});
```

- [ ] **Step 3: Run** `pnpm -C packages/payment test` — Expected: FAIL (exports missing).

- [ ] **Step 4: Implement** the two tables. Attempt: `created → redirected | failed | expired | awaiting-review |
  cancelled`; `redirected → verifying | cancelled | expired | failed`; `verifying → verifying | paid | failed |
  cancelled | expired`; `awaiting-review → paid | rejected | cancelled`. Invoice: `open → awaiting-review | paid |
  cancelled`; `awaiting-review → open | paid`; `paid → partially-refunded | refunded`; `partially-refunded →
  partially-refunded | refunded`. Every code gets one Persian message in a single map.

- [ ] **Step 5: Run** `pnpm -C packages/payment test && pnpm -C packages/payment lint` — Expected: PASS.

- [ ] **Step 6: Commit** `feat(payment): scaffold package with errors and status machine`.

### Task 2: Pricing and refund breakdown

**Files:**
- Create: `src/core/pricing.ts`, `src/core/refund.ts`
- Test: `test/unit/pricing.test.mjs`, `test/unit/refund.test.mjs`

**Interfaces:**
- Produces:
  - `computePayable(input: { base: Money; percent: number; roundingStep: Money }): { base: Money; adjustment: Money;
    payable: Money }` — all in `base.unit`. Throws `RangeError` if `percent <= -100`, `percent > 100`, more than two
    decimals, or the result `payable <= 0`.
  - `type AttemptAmounts = { baseAmount: Money; adjustmentAmount: Money; payableAmount: Money }`
  - `refundBreakdown(amounts: AttemptAmounts, refundedSoFar: { base: Money; total: Money }, baseRefund: Money):
    { base: Money; adjustment: Money; total: Money }` — throws `PaymentError('REFUND_EXCEEDS_PAID')` when
    `refundedSoFar.base + baseRefund > baseAmount`.

- [ ] **Step 1: Write the failing tests** (amounts in IRR unless noted)

```js
const p = (b, pct, step) => computePayable({ base: money(b, "IRR"), percent: pct, roundingStep: step });
test("percent zero charges base exactly, no rounding", () => {
  assert.equal(p(999_999, 0, money(1000, "IRT")).payable.amount, 999_999);
});
test("positive with IRT step converted to invoice unit", () => {
  const r = p(1_000_000, 5, money(10, "IRT"));
  assert.deepEqual([r.payable.amount, r.adjustment.amount], [1_050_000, 50_000]);
});
test("negative rounds to step, adjustment recomputed", () => {
  const r = p(999_999, -3, money(100, "IRR"));
  assert.deepEqual([r.payable.amount, r.adjustment.amount], [970_000, -29_999]);
});
test("ties away from zero", () => { assert.equal(p(1000, 5, money(100, "IRR")).payable.amount, 1100); });
test("small adjustment may round to zero, never flips sign", () => {
  assert.equal(p(1000, -0.01, money(1000, "IRR")).adjustment.amount, 0);
  assert.equal(p(1000, 0.01, money(1000, "IRR")).adjustment.amount, 0);
});
test("rejects -100, >100, three decimals, non-positive payable", () => {
  assert.throws(() => p(1000, -100, money(1, "IRR")), RangeError);
  assert.throws(() => p(1000, 100.01, money(1, "IRR")), RangeError);
  assert.throws(() => p(1000, 1.234, money(1, "IRR")), RangeError);
  assert.throws(() => p(1000, -99.99, money(1000, "IRR")), RangeError);
});
test("pro-rata refund closes exactly to payable", () => {
  const a = { baseAmount: money(1_000_000, "IRR"), adjustmentAmount: money(50_000, "IRR"),
              payableAmount: money(1_050_000, "IRR") };
  const r1 = refundBreakdown(a, { base: money(0, "IRR"), total: money(0, "IRR") }, money(333_333, "IRR"));
  assert.deepEqual([r1.adjustment.amount, r1.total.amount], [16_667, 350_000]);
  const r3 = refundBreakdown(a, { base: money(666_666, "IRR"), total: money(700_000, "IRR") }, money(333_334, "IRR"));
  assert.deepEqual([r3.adjustment.amount, r3.total.amount], [16_666, 350_000]);
  assert.throws(() => refundBreakdown(a, { base: money(1_000_000, "IRR"), total: money(1_050_000, "IRR") },
    money(1, "IRR")), (e) => e.code === "REFUND_EXCEEDS_PAID");
});
```

- [ ] **Step 2: Run** `pnpm -C packages/payment test` — Expected: FAIL.

- [ ] **Step 3: Implement.** Hold percent as integer basis points (`Math.round(percent * 100)`, reject if
  `percent * 100` is not an integer). Use `BigInt` for `base × bps`. Convert `roundingStep` with `convertMoney` into
  `base.unit`. Round `base + base×bps/10000` to the nearest step multiple, ties away from zero; then
  `adjustment = payable − base`. If rounding moved `adjustment` across zero, clamp it to `0`. Refund adjustment:
  `round_half_away(adjustment × baseRefund / baseAmount)` to 1 unit; on the closing refund (`refundedSoFar.base +
  baseRefund == baseAmount`) `total = payable − refundedSoFar.total`.

- [ ] **Step 4: Run** tests — Expected: PASS.

- [ ] **Step 5: Commit** `feat(payment): add pricing and pro-rata refund breakdown`.

### Task 3: Adapter contract, redirect form, mock adapter, contract suite

**Files:**
- Create: `src/adapter/{types,define,redirect-form,mock-descriptor}.ts`, `src/server/adapters/{index,mock}.ts`,
  `src/testing/index.ts`
- Test: `test/unit/adapter.test.mjs`, `test/unit/redirect-form.test.mjs`, `test/unit/mock-contract.test.mjs`

**Interfaces:**
- Produces (root entry unless noted):
  - `type Redirect = { method: 'GET'; url: string } | { method: 'POST'; url: string; fields: Record<string, string> }`
  - `type VerifyStatus = 'paid' | 'already-verified' | 'pending' | 'failed' | 'cancelled' | 'retryable'`
  - `type VerifyResult = { status: VerifyStatus; verifiedAmount?: Money; refNumber?: string; cardMasked?: string;
    failureCode?: PaymentErrorCode | string; providerData?: unknown; providerRef?: Record<string, unknown> }`
  - `type AdapterCapabilities = { inquiry?: true; eligibility?: true; deliver?: true; cancel?: true; update?: true;
    refund?: true }`
  - `type AdapterDescriptor<C extends z.ZodObject> = { type: string; unit: 'IRR' | 'IRT'; credentials: C;
    capabilities: AdapterCapabilities; timing: { verifyDeadlineMs: number; reconcileAfterMs: number };
    requiresItems: boolean; testCredentials?: (c: z.output<C>) => boolean }`
  - `defineAdapterDescriptor(d)` — validates `type` matches `/^[a-z][a-z0-9-]*$/`, `type !== 'card-to-card'`, timing
    positive; returns `d` frozen.
  - `type AdapterContext<C> = { credentials: z.output<C>; mode: 'sandbox' | 'live'; attempt: { id: string;
    authority?: string; providerRef?: Record<string, unknown> }; amount: Money; items?: InvoiceItem[];
    customer?: { mobile: string; nationalCode?: string }; callbackUrl: string; callback?: ParsedCallback;
    fetch: typeof fetch; signal: AbortSignal; logger: Logger }`
  - `type ParsedCallback = { authority?: string; outcomeHint: 'success' | 'cancelled' | 'failed' | 'unknown';
    providerRef?: Record<string, unknown> }`
  - `defineAdapter(descriptor, impl: { request(ctx): Promise<{ authority: string; redirect: Redirect;
    providerRef?: Record<string, unknown> }>; verify(ctx): Promise<VerifyResult>; inquiry?, eligibility?(ctx):
    Promise<{ eligible: boolean; reason?: string }>, deliver?(ctx & { delivery: DeliveryInput }), cancel?, update?,
    refund?; parseCallback(request: Request): Promise<ParsedCallback>; redact(raw: unknown): unknown }):
    PaymentAdapter` — throws if a capability flag and its function disagree.
  - `buildRedirectForm(redirect: Redirect): string` — HTML string; for GET returns `''`.
  - `mockDescriptor` (`type: 'mock'`, `unit: 'IRR'`, credentials `{ merchant: z.string().min(1) }`, capabilities
    `{ inquiry, refund }`, timing `{ verifyDeadlineMs: 600_000, reconcileAfterMs: 60_000 }`, `requiresItems: false`,
    `testCredentials: c => c.merchant === 'test'`).
  - `./server/adapters`: `mockAdapter(options?: { scenarios?: Record<string, 'paid' | 'failed' | 'cancelled' |
    'pending' | 'timeout' | 'mismatch'> })` — authority `mock-<attemptId>`, redirect `GET
    https://mock.invalid/pay/<authority>`, `verify` returns per scenario (default `paid` with `verifiedAmount =
    ctx.amount`; `mismatch` returns amount − 1; `timeout` throws `PaymentError('GATEWAY_TIMEOUT')`); a second `verify`
    after `paid` returns `already-verified`.
  - `./testing`: `runAdapterContract(t: typeof import('node:test').test, options: { adapter: PaymentAdapter;
    credentials: unknown; fixtures: AdapterFixture[] })`, with `AdapterFixture = { name: string; call: 'request' |
    'verify' | 'inquiry' | 'parseCallback'; ctx: Partial<AdapterContext>; http?: Array<{ method: string; url: string;
    response: { status: number; body: unknown } }>; expect: Record<string, unknown> }`. It injects a `fetch` that
    replays `http` in order and fails on any unexpected request, and always checks: descriptor valid, credentials
    schema accepts `credentials`, `redact` output contains no string value from `credentials`.

- [ ] **Step 1: Write the failing tests**

```js
test("defineAdapter rejects capability without function", () => {
  const d = defineAdapterDescriptor({ ...mockDescriptor, type: "x", capabilities: { refund: true } });
  assert.throws(() => defineAdapter(d, { request, verify, parseCallback, redact }), /refund/);
});
test("descriptor rejects reserved type", () => {
  assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, type: "card-to-card" }));
});
test("POST redirect form escapes and auto-submits", () => {
  const html = buildRedirectForm({ method: "POST", url: "https://bpm.shaparak.ir/pgwchannel/startpay.mellat",
    fields: { RefId: 'A"<b>' } });
  assert.match(html, /method="post"/);
  assert.match(html, /action="https:\/\/bpm\.shaparak\.ir\/pgwchannel\/startpay\.mellat"/);
  assert.match(html, /value="A&quot;&lt;b&gt;"/);
  assert.match(html, /\.submit\(\)/);
  assert.equal(buildRedirectForm({ method: "GET", url: "https://x" }), "");
});
runAdapterContract(test, { adapter: mockAdapter(), credentials: { merchant: "m1" }, fixtures: [
  { name: "request", call: "request", ctx: { attempt: { id: "a1" }, amount: money(1000, "IRR") },
    expect: { authority: "mock-a1", "redirect.method": "GET" } },
  { name: "verify paid", call: "verify", ctx: { attempt: { id: "a1", authority: "mock-a1" },
    amount: money(1000, "IRR") }, expect: { status: "paid", "verifiedAmount.amount": 1000 } },
]});
test("mock scenario mismatch returns amount minus one", async () => { /* status paid, verifiedAmount 999 */ });
```

- [ ] **Step 2: Run** tests — Expected: FAIL.
- [ ] **Step 3: Implement** the files. `buildRedirectForm` HTML-escapes `& < > " '` in action and values, emits
  `<form method="post" action="..." id="nexload-payment-redirect">` with hidden inputs and an inline
  `document.getElementById('nexload-payment-redirect').submit()` script.
- [ ] **Step 4: Run** tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(payment): add adapter contract, mock adapter and contract suite`.

### Task 4: Sealed-box credentials and key CLI

**Files:**
- Create: `src/seal/seal.ts`, `src/seal/open.ts`, `src/cli/keygen.ts`
- Test: `test/unit/seal.test.mjs`

**Interfaces:**
- Produces:
  - root: `generateSealKeyPair(): { keyId: string; publicKey: string; privateKey: string }` (base64url; `keyId` = first
    8 bytes of SHA-256(publicKey), base64url); `sealCredentials(plain: unknown, key: { keyId: string; publicKey:
    string }): string`.
  - `./server`: `openCredentials(blob: string, keys: Array<{ keyId: string; privateKey: string }>): unknown`.
  - Blob format: `v1.<keyId>.<ephemeralPublicKey>.<nonce>.<ciphertext>`, each part base64url.

- [ ] **Step 1: Write the failing tests**

```js
test("round trip", () => {
  const k = generateSealKeyPair();
  const blob = sealCredentials({ merchant: "abc" }, k);
  assert.ok(blob.startsWith(`v1.${k.keyId}.`));
  assert.deepEqual(openCredentials(blob, [k]), { merchant: "abc" });
});
test("two seals of same input differ", () => { /* blobs !== */ });
test("unknown key id", () => {
  const blob = sealCredentials({ a: 1 }, generateSealKeyPair());
  assert.throws(() => openCredentials(blob, [generateSealKeyPair()]), (e) => e.code === "SEAL_KEY_UNKNOWN");
});
test("tampered ciphertext or keyId", () => { /* flip last char → SEAL_INVALID; swap keyId to another listed key → SEAL_INVALID */ });
test("rotation: old blob opens with list of keys", () => { /* [newKey, oldKey] opens oldKey blob */ });
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** X25519 (`@noble/curves/ed25519` `x25519`) between a fresh ephemeral key and the
  recipient public key; HKDF-SHA256 (`@noble/hashes`) with salt `ephemeralPublicKey ‖ recipientPublicKey`, info
  `nexload-payment-seal-v1`, 32 bytes; XChaCha20-Poly1305 (`@noble/ciphers`) with random 24-byte nonce and AAD
  `v1.<keyId>`; plaintext `JSON.stringify(plain)`. `keygen.ts` prints `PAYMENT_SEAL_PUBLIC_KEY`,
  `PAYMENT_SEAL_KEY_ID` and `PAYMENT_SEAL_PRIVATE_KEY` lines to stdout via `process.stdout.write`.
- [ ] **Step 4: Run** — Expected: PASS. Also run `node packages/payment/dist/cli/keygen.js` — Expected: three `KEY=value` lines.
- [ ] **Step 5: Commit** `feat(payment): add sealed-box credentials and keygen CLI`.

### Task 5: Operations contract

**Files:**
- Create: `src/contract/schemas.ts`, `src/contract/index.ts`
- Test: `test/unit/contract.test.mjs`

**Interfaces:**
- Consumes: Task 1 codes, Task 3 `Redirect`, `VerifyStatus`.
- Produces: `paymentContract = defineCMSOperations({ payment: { ... } })` with these operations. All inputs that act
  for a customer carry `ownerId: string`. `MoneySchema = z.object({ amount: z.number().int().nonnegative(), unit:
  z.enum(['IRR','IRT']) })`.

| Operation | Input | Output |
|---|---|---|
| `listMethods` | `{ invoiceId, ownerId }` | `{ invoice: { id, amount, status, hasItems }, methods: Array<{ methodId, type, title, logoUrl?, adjustment: { percent, amount }, payable, requiresItems, eligibilityCheck: boolean, mode, sealedCredentials: string \| null }> }` |
| `startAttempt` | `{ invoiceId, methodId, ownerId, idempotencyKey, expectedPayable, customer? }` | `{ attemptId, status, payable, methodType, mode, sealedCredentials: string \| null, items?, card?: { number, holderName, bankName }, redirect?: Redirect }` |
| `attachAuthority` | `{ attemptId, authority, redirect, providerRef? }` | `{ status }` |
| `failAttempt` | `{ attemptId, code }` | `{ status }` |
| `beginVerify` | `{ attemptId }` | discriminated on `state`: `{ state: 'verify', payable, methodType, mode, sealedCredentials, authority, providerRef? }` or `{ state: 'final', status, invoiceId }` |
| `recordVerification` | `{ attemptId, result: { status: VerifyStatus, verifiedAmount?, refNumber?, cardMasked?, failureCode?, providerData?, providerRef? } }` | `{ attemptStatus, invoiceStatus, invoiceId }` |
| `submitCardToCard` | `{ attemptId, ownerId, trackingCode, payerCardLast4: /^\d{4}$/, paidAt: iso datetime, receiptId? }` | `{ status }` |
| `withdrawCardToCard` | `{ attemptId, ownerId }` | `{ status }` |
| `listStuckAttempts` | `{ limit: 1..100 }` | `{ attempts: Array<{ attemptId, methodType, status, authority?, providerRef?, payable, mode, sealedCredentials, pastVerifyDeadline: boolean }> }` |
| `claimTasks` | `{ limit: 1..50, leaseMs }` | `{ tasks: Array<{ taskId, kind: 'settle'\|'deliver'\|'cancel'\|'update'\|'refund', attemptId, methodType, mode, sealedCredentials, authority, providerRef?, payload }> }` |
| `reportTask` | `{ taskId, outcome: 'succeeded'\|'failed'\|'retry', result?, error? }` | `{ status }` |

`listMethods` returns `sealedCredentials` only for methods with `eligibilityCheck: true` (API needs them for BNPL
eligibility, §7.1); API strips the field before answering web.

Errors declared on operations use the Task 1 codes.

- [ ] **Step 1: Write the failing test** — for each operation, `input.safeParse` rejects one bad value
  (`payerCardLast4: "12a4"`, `expectedPayable: { amount: -1, unit: "IRR" }`, `limit: 0`) and accepts one valid
  value; the module imports no `payload` (assert by reading `dist/index.js` and checking it contains no
  `from "payload"`).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(payment): add payload-operations contract`.

### Task 6: Collections, plugin shell, access, credential sealing

**Files:**
- Create: `src/payload/{index,plugin,options,access,transitions}.ts`, `src/payload/collections/{methods,invoices,
  attempts,verifications,refunds,tasks,events}.ts`
- Test: `test/integration/fixture.mjs`, `test/integration/collections.test.mjs`

**Interfaces:**
- Consumes: Task 3 descriptors, Task 4 `sealCredentials`, Task 5 contract.
- Produces:
  - `paymentPlugin(options: { sealPublicKey: { keyId: string; publicKey: string }; serviceToken: string;
    ownerCollection: string; methodTypes: AdapterDescriptor[]; cardToCard?: { enabled: boolean };
    receiptUploadCollection?: string; roundingStep?: Money; attemptTtlMs?: number; overdueDeliveryMs?: number;
    events?: Partial<PaymentEventHandlers>; logger?: Logger }): Plugin`
  - `type PaymentEventHandlers = Record<PaymentEventName, (event: { name; invoiceId; payload }, req) => Promise<void> | void>`,
    `PaymentEventName` = the ten names in §7.4 (including `onInvoiceDelivered`).
  - `transition(req, collection, id, from: Status | Status[], data): Promise<Doc | null>` — one conditional update
    `where: { id, status: { in: from } }`; returns `null` when zero rows changed.
  - Fixture: `createPaymentTestPayload({ dir, events?, methodTypes? })` → `{ payload, keys, serviceToken, owner,
    client }`, where `client` is `createOperationsClient` wired through the in-process `fetch` harness used in
    `packages/payload-operations/tests/integration/sqlite.test.mjs` (find endpoint, `createPayloadRequest`, call
    `endpoint.handler`).

Fields exactly as §6.1–6.7, plus §6.2 `delivery` and §6.3 `redirect`, `providerRef`. `payment-methods` has a virtual
`credentialsInput` (json, never stored) and a stored `sealedCredentials` with `access.read: () => false`, plus
`hasCredentials` (checkbox, read-only). A `beforeChange` hook validates `credentialsInput` with the selected type's
descriptor schema (`INVALID_CREDENTIALS` on failure), seals it, sets `hasCredentials`, and deletes
`credentialsInput`. An empty `credentialsInput` keeps the existing blob. `payment-methods.type` options are the
registered descriptor types plus `card-to-card` when enabled. `payment-verifications.successKey` has `unique: true`.
`payment-attempts` has a unique compound on `(invoice, idempotencyKey)`; enforce via a `successKey`-style stored field
`idempotencyScope = "<invoiceId>:<idempotencyKey>"` with `unique: true`. Plugin mounts `createPayloadEndpoints` for
`paymentContract` with `access.default` = constant-time compare of `Authorization: Bearer <serviceToken>`.

- [ ] **Step 1: Write the failing integration tests**

```js
test("credentials are sealed and never readable", async () => {
  const m = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock",
    isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "secret-m" } } });
  for (const doc of [m, await payload.findByID({ collection: "payment-methods", id: m.id, overrideAccess: false, user: admin })])
    { assert.equal(doc.sealedCredentials, undefined); assert.equal(doc.credentialsInput, undefined);
      assert.equal(JSON.stringify(doc).includes("secret-m"), false); }
  const raw = await payload.db.findOne({ collection: "payment-methods", where: { id: { equals: m.id } } });
  assert.deepEqual(openCredentials(raw.sealedCredentials, [keys]), { merchant: "secret-m" });
});
test("invalid credentials rejected", async () => { /* credentialsInput: {} → throws INVALID_CREDENTIALS */ });
test("empty credentialsInput keeps existing blob", async () => { /* update title only → same sealedCredentials */ });
test("adjustmentPercent bounds", async () => { /* -100 and 100.5 rejected; -99.99 and 100 accepted */ });
test("operations reject a missing or wrong service token", async () => { /* 401/403 from endpoint */ });
test("transition returns null when status already moved", async () => { /* two transitions from 'created' → second null */ });
```

- [ ] **Step 2: Run** `pnpm -C packages/payment test:integration` — FAIL.
- [ ] **Step 3: Implement** collections, plugin, access, `transition`. Operation handlers are stubs throwing
  `INVALID_TRANSITION` until later tasks.
- [ ] **Step 4: Run** — PASS. Run `enola --generate && enola check`.
- [ ] **Step 5: Commit** `feat(payment): add payload collections, plugin and sealed credentials`.

### Task 7: Invoices and listMethods

**Files:**
- Create: `src/payload/invoice-api.ts`, `src/payload/operations/list-methods.ts`
- Test: `test/integration/invoice.test.mjs`

**Interfaces:**
- Consumes: Task 2 `computePayable`, Task 6 plugin options.
- Produces: `createInvoice(req: PayloadRequest, input: { ref: { type: string; id: string }; owner: string; amount:
  Money; items?: InvoiceItem[]; expiresAt?: Date }): Promise<Invoice>`; `cancelInvoice(req, id): Promise<Invoice>`;
  `type InvoiceItem = { id: string; title: string; quantity: number; unitPrice: Money }`; internal
  `eligibleMethods(req, invoice): Promise<MethodOption[]>` reused by Task 8.

- [ ] **Step 1: Write the failing tests**

```js
test("items must sum to amount", async () => { /* 2×300 + 1×400 ≠ 1500 → ITEMS_SUM_MISMATCH; = 1000 → ok */ });
test("listMethods filters and prices", async () => {
  // methods: mock +5% enabled; mock disabled; mock with maxAmount 1000 IRR; bnpl-like descriptor requiresItems
  // invoice 1_000_000 IRR without items
  const r = await client.payment.listMethods({ invoiceId, ownerId });
  assert.deepEqual(r.methods.map((m) => m.title), ["Mock +5"]);
  assert.equal(r.methods[0].payable.amount, 1_050_000);
  assert.equal(r.methods[0].sealedCredentials, null);
});
test("requiresItems method appears only when invoice has items", async () => {});
test("NOT_OWNER for another owner; INVOICE_NOT_OPEN for cancelled; INVOICE_EXPIRED after expiresAt", async () => {});
test("method whose payable would be <= 0 is omitted", async () => {});
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** Sort by `sortOrder` then `title`. `minAmount`/`maxAmount`
  compared to payable after `convertMoney`. `eligibilityCheck = descriptor.capabilities.eligibility === true`.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat(payment): add invoices and method listing`.

### Task 8: startAttempt, attachAuthority, failAttempt

**Files:**
- Create: `src/payload/operations/{start-attempt,attach-authority,fail-attempt}.ts`
- Test: `test/integration/start.test.mjs`

**Interfaces:**
- Consumes: Task 7 `eligibleMethods`, Task 6 `transition`.
- Produces: handlers for the three operations per Task 5. Attempt `expiresAt = now + attemptTtlMs`.
  `methodSnapshot = { type, title, adjustmentPercent }`. For `card-to-card`, `destinationCard` = first enabled card
  and the response carries `card`.

- [ ] **Step 1: Write the failing tests**

```js
test("same key returns same attempt", async () => { /* two calls → same attemptId; second has redirect once attached */ });
test("same key, different method → IDEMPOTENCY_CONFLICT", async () => {});            // Review Focus 5
test("expectedPayable differs from current price → PRICE_CHANGED", async () => {
  // listMethods shows 1_050_000; admin sets +6%; start with expectedPayable 1_050_000
});                                                                                   // Review Focus 2
test("amounts frozen after method edit", async () => { /* start, then change percent; attempt payable unchanged */ });
test("REVIEW_PENDING while a card-to-card attempt awaits review", async () => {});
test("disabled method → METHOD_UNAVAILABLE", async () => {});
test("attachAuthority moves created → redirected and stores redirect; repeat is idempotent", async () => {});
test("attachAuthority on non-created attempt → INVALID_TRANSITION", async () => {});
test("failAttempt sets failed with failureCode", async () => {});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** inside one transaction per handler (`req.transactionID` via `initTransaction` /
  `commitTransaction`). Idempotency lookup by `idempotencyScope` first; on insert unique violation re-read and
  return. Compare `expectedPayable` with freshly computed payable (both converted to invoice unit).
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat(payment): add attempt start and authority attach`.

### Task 9: beginVerify, recordVerification, events written in the transaction

**Files:**
- Create: `src/payload/operations/{begin-verify,record-verification}.ts`, `src/payload/settle.ts` (shared
  "mark paid" used by Task 11 approve)
- Modify: `src/payload/events.ts` (create with `writeEvent(req, name, invoiceId, payload)`)
- Test: `test/integration/verify.test.mjs`

**Interfaces:**
- Consumes: Task 6 `transition`, Task 2 none.
- Produces: `markPaid(req, attempt, verification): Promise<{ attemptStatus; invoiceStatus }>` — sets attempt `paid`,
  invoice `paid` (or keeps `cancelled`/`paid` and emits `onInvoicePaidLate`, §7.5), `paidAttempt`, `paidAt`,
  `paidAmount`, and `delivery.status = 'pending'` when the descriptor has `deliver` and
  `providerRef.requiresDelivery === true` (adapters set it; Digipay types 5/13), else `'not-required'`.
  `writeEvent` inserts into `payment-events` with `req` (same transaction) and calls `runAfterCommit(req,
  'payment-event:<id>', () => dispatchEvent(...))`; `dispatchEvent` is a no-op stub until Task 10.

Result mapping in `recordVerification`: `paid` / `already-verified` → insert verification with `successKey =
"<type>:<authority>"`, compare `verifiedAmount` to `payableAmount` via `convertMoney`; equal → `markPaid`; different →
verification `failed`, attempt `failed` `AMOUNT_MISMATCH`, high-severity log, and a `cancel` task if
`descriptor.requiresItems`. `pending` / `retryable` → attempt stays `verifying`. `failed` → attempt `failed`.
`cancelled` → attempt `cancelled`. A unique violation on `successKey` means another request already recorded it:
re-read and return the current statuses.

- [ ] **Step 1: Write the failing tests**

```js
test("beginVerify on paid attempt returns final", async () => {});
test("full cycle writes one verification and one onInvoicePaid event", async () => {});
test("two concurrent successes → one successKey row, one event", async () => {           // Review Focus 1
  const [a, b] = await Promise.allSettled([record(success), record(success)]);
  assert.equal(await count("payment-verifications", { successKey: { exists: true } }), 1);
  assert.equal(await count("payment-events", { name: { equals: "onInvoicePaid" } }), 1);
});
test("IRT invoice, IRR verifiedAmount equal after conversion → paid; one Rial off → AMOUNT_MISMATCH", async () => {}); // RF 4
test("late success on cancelled invoice → invoice stays cancelled, onInvoicePaidLate", async () => {});
test("pending keeps verifying", async () => {});
test("requiresItems mismatch queues cancel task", async () => {});
test("delivery pending only when adapter flags requiresDelivery", async () => {});
test("event row rolls back with a failed transaction", async () => {});
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(payment): add verification recording with single-success guarantee`.

### Task 10: Event dispatch and redispatch job

**Files:**
- Modify: `src/payload/events.ts`; Create: `src/payload/jobs.ts`
- Test: `test/integration/events.test.mjs`

**Interfaces:**
- Produces: `dispatchEvent(payload, eventId, handlers)` — calls the host handler, sets `dispatchedAt` on success; on
  throw increments `tries`, stores `lastError` (message only), logs, never rethrows. Job task slug
  `payment-redispatch-events` re-dispatches rows with empty `dispatchedAt` older than 60 s, 50 per run. Plugin adds
  the job tasks to `config.jobs.tasks`; host schedules them (document in README).

- [ ] **Step 1: Write the failing tests**: handler called once after commit; handler throwing leaves invoice `paid`
  and event undispatched with `tries: 1`; running the job task calls the handler again and sets `dispatchedAt`.
- [ ] **Step 2–4: Run FAIL, implement, run PASS.**
- [ ] **Step 5: Commit** `feat(payment): add durable event dispatch and redispatch job`.

### Task 11: Card-to-card

**Files:**
- Create: `src/payload/operations/{submit-card-to-card,withdraw-card-to-card}.ts`, `src/payload/admin-endpoints.ts`
  (approve, reject), job task `payment-card-review-overdue` in `src/payload/jobs.ts`
- Test: `test/integration/card-to-card.test.mjs`

**Interfaces:**
- Consumes: Task 9 `markPaid`, `writeEvent`.
- Produces: collection endpoints on `payment-attempts`: `POST /:id/approve`, `POST /:id/reject` (body `{ reason }`),
  admin user only. Approve calls `markPaid` with a verification `{ provider: 'card-to-card', authority:
  trackingCode, verifiedAmount: payableAmount }`, `successKey = "card-to-card:<attemptId>"`.

- [ ] **Step 1: Write the failing tests**: submit moves attempt and invoice to `awaiting-review` and emits
  `onCardToCardSubmitted`; another owner gets `NOT_OWNER`; withdraw returns invoice to `open`; reject stores reason,
  invoice `open`, `onCardToCardRejected`; approve → `paid`; approve after the invoice left `awaiting-review` →
  `INVALID_TRANSITION`; non-admin approve → 403; overdue job emits `onCardToCardReviewOverdue` once per attempt past
  `reviewDeadlineHours`; when `receiptUploadCollection` is set, the plugin wraps that collection's `read` access so a
  receipt linked to an attempt is readable only by the attempt's owner and admins (test: another user gets 403).
  How API moves the file from the browser into that collection is the builder's call (a dedicated Payload upload
  endpoint guarded by the service token is the expected shape); document the chosen route in the README.
- [ ] **Step 2–4: Run FAIL, implement, run PASS.**
- [ ] **Step 5: Commit** `feat(payment): add card-to-card submit, review and overdue alert`.

### Task 12: Refunds, delivery, task queue

**Files:**
- Create: `src/payload/operations/{claim-tasks,report-task,list-stuck-attempts}.ts`; Modify:
  `src/payload/admin-endpoints.ts` (refund, retry-task), `src/payload/invoice-api.ts` (`markDelivered`)
- Test: `test/integration/refunds.test.mjs`, `test/integration/tasks.test.mjs`

**Interfaces:**
- Consumes: Task 2 `refundBreakdown`.
- Produces:
  - `markDelivered(req, invoiceId, input: { deliveredAt: Date; invoiceNumber: string; products: string[] }):
    Promise<Invoice>` — only from `delivery.status = 'pending'` or `'failed'`, else `DELIVERY_NOT_PENDING`; sets
    `queued` and inserts a `deliver` task.
  - Admin endpoint `POST /api/payment-invoices/:id/refund` body `{ baseAmount: Money; reason: string; mode:
    'manual' | 'provider'; items?: Array<{ id; quantity }> }`. Manual: `payment-refunds` `recorded`, invoice
    `refundedAmount += total`, status `partially-refunded`/`refunded`, event. Provider (descriptor has `cancel` or
    `update`): refund `queued` plus `cancel` task (full) or `update` task (partial, payload carries remaining items
    and the new total).
  - `claimTasks`: selects `queued` or `claimed` with `claimedAt < now − leaseMs`, claims each with a conditional
    update, returns unsealed-free rows (sealed blob only). `reportTask`: `succeeded` → task done and follow-up
    (refund `succeeded` + invoice refund fields + event; delivery `delivered` + `onInvoiceDelivered`); `retry` →
    back to `queued`, `tries += 1`; `failed` or `tries >= 5` → `failed`, refund/delivery `failed`, `onTaskFailed`.
  - `listStuckAttempts`: attempts in `redirected`/`verifying` with `updatedAt < now − descriptor.timing.reconcileAfterMs`,
    plus `created` past `expiresAt` (which it expires directly and does not return). `pastVerifyDeadline` = paid-side
    window elapsed (`updatedAt < now − verifyDeadlineMs`).

- [ ] **Step 1: Write the failing tests**: three manual pro-rata refunds close exactly at `paidAmount`; a fourth →
  `REFUND_EXCEEDS_PAID`; provider partial refund creates an `update` task with remaining items; `markDelivered`
  twice → second `DELIVERY_NOT_PENDING`; claim with lease → second claim inside lease gets nothing, after lease gets
  it; `reportTask` failure five times → `failed` + `onTaskFailed`; `listStuckAttempts` honours per-type
  `reconcileAfterMs` (two descriptors, 60 s and 600 s).
- [ ] **Step 2–4: Run FAIL, implement, run PASS.**
- [ ] **Step 5: Commit** `feat(payment): add refunds, delivery and task queue operations`.

### Task 13: Payment server: listMethods, start, callback, card-to-card proxy

**Files:**
- Create: `src/server/{index,create-server,callback,credentials-cache}.ts`
- Test: `test/integration/server.test.mjs`

**Interfaces:**
- Consumes: Task 5 contract client, Task 3 adapters, Task 4 `openCredentials`.
- Produces: `createPaymentServer(options: { cms: OperationsClient<typeof paymentContract>; sealPrivateKeys:
  Array<{ keyId; privateKey }>; callbackUrl: string; resultUrl: string; adapters: PaymentAdapter[]; logger: Logger;
  fetch?: typeof fetch; credentialsTtlMs?: number /* default 60_000 */ })` returning:
  - `listMethods({ invoiceId, ownerId, customer? })` — runs `eligibility` (timeout 5 s) for methods with
    `eligibilityCheck`, marks failures `available: false`, strips `sealedCredentials`.
  - `start({ invoiceId, methodId, ownerId, idempotencyKey, expectedPayable, customer? })` →
    `{ kind: 'redirect'; attemptId; redirect: Redirect } | { kind: 'card-to-card'; attemptId; card; payable }`.
    Refuses `TEST_CREDENTIALS_IN_LIVE` when `mode === 'live'` and `descriptor.testCredentials(creds)`; on adapter
    timeout/error calls `failAttempt` (`GATEWAY_TIMEOUT` / `GATEWAY_ERROR`).
  - `handleCallback(attemptId: string, request: Request): Promise<Response>` — 303 to
    `resultUrl?attemptId=<id>&status=<paid|failed|cancelled|pending|error>`, header `Cache-Control: no-store`.
  - `submitCardToCard(input)`, `withdrawCardToCard(input)` — pass-through.

Callback order: `beginVerify`; `final` → redirect with its status. Else `adapter.parseCallback(request)`; if it returns
an `authority` that differs from the stored one → log high severity, redirect `status=error`, no CMS write. Else
`verify` (synchronously, §7.2 step 8) and `recordVerification`. Adapter throw → `recordVerification` with
`retryable` and redirect `pending`.

- [ ] **Step 1: Write the failing tests** (Payload fixture + in-process client + `mockAdapter`): start returns GET
  redirect `https://mock.invalid/pay/mock-<id>`; callback after start → 303 `status=paid`, `no-store`; second
  callback → `status=paid`, one verification row; forged authority → `status=error`, attempt still `redirected`
  (Review Focus 3); live mode with `merchant: "test"` → `TEST_CREDENTIALS_IN_LIVE`; scenario `timeout` on verify →
  `status=pending`, attempt `verifying`; card-to-card start returns card; eligibility timeout marks method
  unavailable without failing the list.
- [ ] **Step 2–4: Run FAIL, implement, run PASS.**
- [ ] **Step 5: Commit** `feat(payment): add API payment server and callback handling`.

### Task 14: Worker: reconcile and tasks

**Files:**
- Create: `src/server/worker.ts`; Modify: `src/server/create-server.ts` (`startWorker`)
- Test: `test/integration/worker.test.mjs`

**Interfaces:**
- Produces: `startWorker(options?: { intervalMs?: number; leaseMs?: number /* 120_000 */ }): { stop(): Promise<void>;
  tick(): Promise<void> }` — `tick` runs one reconcile pass and one task pass (tests call it directly). Reconcile:
  for each stuck attempt call `inquiry` (or `verify` if absent) and `recordVerification`; if no inquiry and
  `pastVerifyDeadline`, `recordVerification` with `failed` / `VERIFY_WINDOW_MISSED` and log high severity. Tasks: run
  the matching adapter capability, `reportTask` with `succeeded`, `retry` (on `retryable`/timeout) or `failed`.
  Backoff: skip a task whose `tries` > 0 until `2^tries × 30 s` after its last attempt (CMS returns `updatedAt`).

- [ ] **Step 1: Write the failing tests**: attempt left `verifying` (verify then kill before record) is `paid` after
  one `tick`; attempt `redirected` with no inquiry past deadline → `failed` `VERIFY_WINDOW_MISSED`; a `refund` task on
  the mock succeeds and invoice becomes `refunded`; `stop()` resolves and no tick runs after.
- [ ] **Step 2–4: Run FAIL, implement, run PASS.**
- [ ] **Step 5: Commit** `feat(payment): add reconciler and task worker`.

### Task 15: Admin UI

**Files:**
- Create: `src/payload/client/index.ts` (`'use client'`) with `CredentialsField`, `CardReviewActions`,
  `RefundAction`, `TaskRetryAction`; Modify: collections to reference them by path
  `@nexload-sdk/payment/payload/client#<Name>`; add saved list filters "Awaiting review" (attempts) and "Delivery
  overdue" (invoices, `delivery.status = pending` and `paidAt < now − overdueDeliveryMs`).
- Test: `test/unit/admin-config.test.mjs`

**Interfaces:**
- Consumes: Task 11/12 admin endpoints. `CredentialsField` renders the descriptor's schema keys as password inputs,
  shows "set" with a Replace button when `hasCredentials`, and writes only `credentialsInput`.

- [ ] **Step 1: Write the failing test**: built plugin config references each component path; `./payload/client`
  bundle contains `"use client"` and no `payload` server import.
- [ ] **Step 2–4: Run FAIL, implement, run PASS.** Manually load the fixture admin in a Payload dev app if one is
  available; otherwise state it was not exercised in a browser.
- [ ] **Step 5: Commit** `feat(payment): add admin components for credentials, review and refunds`.

### Task 16: End-to-end kill-point suite

**Files:**
- Test: `test/integration/e2e.test.mjs`

- [ ] **Step 1: Write the tests.** With the fixture and `mockAdapter`, inject a failure (throwing `fetch` wrapper on
  the CMS client) at each boundary of §12 and assert the end state after one worker `tick`:
  1. after provider `request`, before `attachAuthority` → attempt `created`, then `expired` once past TTL;
  2. after `verify`, before `recordVerification` → `paid` after tick;
  3. duplicate callbacks in parallel → one verification;
  4. mock `mismatch` → invoice `open`, attempt `failed` `AMOUNT_MISMATCH`;
  5. customer cancel scenario → attempt `cancelled`, invoice `open`;
  6. host handler throws → payment `paid`, event redispatched by job;
  7. method disabled after start → callback still `paid`.
- [ ] **Step 2: Run** `pnpm -C packages/payment test:integration` — Expected: PASS (fix code, not tests, on failure).
- [ ] **Step 3: Commit** `test(payment): add end-to-end kill-point suite`.

### Task 17: Docs and changeset

**Files:**
- Create: `packages/payment/README.md`, `docs/packages/payment.md`, `.changeset/payment-initial.md` (minor,
  `@nexload-sdk/payment`)
- Modify: `docs/README.md` (index), `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` (payment row),
  `docs/research/recurring-patterns/SYNTHESIS.md` line about the parked payment draft

- [ ] **Step 1: Write the README** following the repo package README shape (see `packages/payload-operations/README.md`
  sections): install with peers, env (`PAYMENT_SEAL_PUBLIC_KEY`, `PAYMENT_SEAL_KEY_ID`, `PAYMENT_SEAL_PRIVATE_KEY`,
  `PAYMENT_SERVICE_TOKEN`, `PAYMENT_CALLBACK_URL`, `PAYMENT_RESULT_URL`), keygen, CMS config, `createInvoice`,
  API routes (list, start, callback GET and POST, card-to-card), worker, web checkout including POST redirect via
  `buildRedirectForm`, `markDelivered`, job scheduling, custom adapter with the descriptor/implementation split,
  runtime constraints (CMS no outbound; `./payload/client` admin-only), caveats (at-least-once events; one worker
  per deployment). Document only what is implemented.
- [ ] **Step 2: Verify** `pnpm build && pnpm lint && pnpm test` at repo root, then `pnpm -C packages/payment
  test:integration`, then `enola --generate && enola check`. Expected: all green; report any unenforced enola finding.
- [ ] **Step 3: Commit** `docs(payment): add package README, guide and changeset`.

---

## Follow-up plans (not in this plan)

One plan per adapter, each: descriptor (with `timing` from the reference's verify deadline), implementation,
recorded fixtures from the reference's examples, `runAdapterContract`, README section. Order: `zibal`, `zarinpal`
(simplest IPGs, no settle), `behpardakht` (POST redirect, immediate settle, needs v1.39 confirmation), `snapppay`
(eligibility, immediate settle, cancel/update), `digipay` (deferred `deliver`, refund-backed cancel/update,
`providerRef.requiresDelivery` for types 5 and 13).
