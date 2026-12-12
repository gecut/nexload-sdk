# Payment engine (design)

- **Date:** 2026-12-12
- **Status:** proposed, approach approved by the owner in brainstorming
- **Package:** `@nexload-sdk/payment` (one package, three entry points)
- **Supersedes:** [`2026-11-22-payment-module-design.md`](./2026-11-22-payment-module-design.md) (parked draft). Its
  evidence section (Zibal wire contract, the five reimplementations, the IRR/IRT bug surface) still stands and is not
  repeated here.

## 1. Intent

Every Nexload project has rebuilt payments from scratch (five times so far, see
[`SYNTHESIS.md`](../../research/recurring-patterns/SYNTHESIS.md) row 1), each with its own Rial/Toman bugs, race gaps
and ad-hoc admin handling. This package ends that.

What the owner wants, in their words, restated:

- **The site admin**, in the Payload admin panel, manages a list of payment methods: card-to-card, Zibal, Zarinpal,
  the installment (BNPL) providers Digipay and SnappPay, and more later. The admin enables or disables each one and
  enters its keys and connection mode in the panel, not in env files.
- **Each method has its own price adjustment**, a positive or negative percentage (`+5` for SnappPay, `-3` for
  card-to-card).
- **The customer**, at checkout, sees the enabled methods with the final price of each and picks one.

The why: one correct implementation of the money-handling path (units, idempotency, transaction boundaries, secrets)
that every project installs instead of rewriting, plus a site-owner-editable configuration so that turning a gateway
on or off is an admin action, not a deploy.

## 2. Goals, non-goals, anti-goals

### Goals

1. Admin-managed payment methods: enable/disable, per-method percentage adjustment, min/max amount, sandbox/live mode,
   credentials, display name, logo, sort order.
2. Customer-facing method list per invoice, showing only eligible methods and the exact payable amount of each.
3. Providers in v1: card-to-card (manual review), Zibal, Zarinpal, SnappPay, Digipay, Behpardakht Mellat, plus a
   deterministic `mock`. Each provider adapter is written from its reference in
   [`docs/research/payment-gateways/`](../../research/payment-gateways/README.md).
4. A generic **invoice** as the unit of payment. It can be for an order, a subscription, a wallet top-up or anything
   else; line items are optional.
5. Host apps react to typed events (`onInvoicePaid`, `onInvoiceRefunded`, ...). The package never changes host state
   such as order status.
6. Host apps can register their own adapters (for example IDPay) without forking the package.
7. CMS makes **no outbound network calls**. All provider traffic goes through `apps/api`.

### Non-goals (v1)

- Automatic refunds through Zibal or Zarinpal APIs. Refunds for these and card-to-card are recorded manually by the
  admin. The adapter contract still reserves an optional `refund` capability so adding it later breaks nothing.
  Zibal does expose a refund API (`POST /v1/account/refund`, Bearer token, needs corporate banking); it is the first
  candidate for a provider refund after v1.
- Deposits / split payments as a built-in concept. The host creates two invoices (deposit and remainder).
- Wallets, stored cards, recurring billing, multi-currency beyond IRR/IRT.
- Display formatting (owned by `@nexload-sdk/persian` and the host UI).
- Multi-tenant (several stores in one Payload instance). One store per instance.
- Automatic rotation between card-to-card destination cards (the data model supports several cards; rotation is
  later).

### Anti-goals (a failure even if it works)

- A provider secret readable from the CMS database or ever sent to the browser.
- A payment confirmed by the provider but lost or double-counted in our records.
- An amount compared or stored without its unit (bare numbers).
- The package importing or mutating host collections (orders, carts).
- A customer charged an amount different from what the method list showed them.

## 3. Constraints

- **Service boundary** (owner decision): `apps/cms` (Payload) owns state and admin, and has no external network
  access. `apps/api` (Bun BFF) talks to providers and to the browser. `apps/web` renders. API reaches CMS over the
  internal network through `@nexload-sdk/payload-operations`.
- **One package with subpath exports**, following the `@nexload-sdk/seo` precedent (`./payload` subpath, `payload` as
  an optional peer, ESM-only build with `createBundler(..., false)`).
- **Money** reuses `Money` / `money()` / `convertMoney()` from `@nexload-sdk/persian` (`{ amount, unit: 'IRR' |
  'IRT' }`). The package does not define its own money type. Unit conversion to a provider's wire unit happens only
  inside the adapter.
- **After-commit side effects** use `runAfterCommit` from `@nexload-sdk/payload-hooks` (implemented,
  non-durable), backed by a durable event table (section 7.4).
- **Logging** via `@nexload-sdk/logger` with redaction, following the `logger` skill. Never log credentials, full card
  numbers, national codes or tokens.
- **Config** for operator values (seal keys, service token, URLs) via `@t3-oss/env-core` in the host. Site-owner
  values (methods, keys, percentages) live in Payload.

## 4. Approaches considered

1. **Provider calls inside CMS, API only forwards callbacks.** Secrets never leave CMS; verify and persist in one
   transaction. Rejected: the owner's boundary forbids outbound calls from CMS.
2. **Provider calls in API, state and admin in CMS (chosen).** Matches the boundary. Its two costs, split writes and
   secrets crossing services, are designed out: every CMS step is idempotent and lock-guarded, a reconciler in API
   closes gaps, and secrets are sealed so only API can open them (sections 7 and 8).
3. **Core library only, each project wires its own admin and records.** Most flexible, but repeats the admin panel,
   card-to-card review and records in every project, which is the problem this package exists to solve. Rejected.

Packaging: one package `@nexload-sdk/payment` with subpaths, instead of `payment` + `payload-payment` (owner's call),
matching `@nexload-sdk/seo`.

## 5. Package layout

| Entry point | Runs in | Contents |
|---|---|---|
| `@nexload-sdk/payment` | anywhere | adapter contract `defineAdapter`, `paymentContract` (the `payload-operations` contract shared by API and CMS), pricing (percentage + rounding), status machine, error taxonomy, types |
| `@nexload-sdk/payment/payload` | CMS | `paymentPlugin`, collections, admin views, `createInvoice`, operation handlers, event dispatch. No outbound HTTP. |
| `@nexload-sdk/payment/server` | API | `createPaymentServer` (orchestration, unsealing, callback handling, worker) |
| `@nexload-sdk/payment/server/adapters` | API | `zibal`, `zarinpal`, `snapppay`, `digipay`, `behpardakht`, `mock` |

Card-to-card has no server adapter: it is handled entirely in CMS, with API only proxying the customer's submission.

Peers: `payload` (optional), `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-hooks` (optional, needed by
`./payload`), `@nexload-sdk/persian`, `@nexload-sdk/logger`, `zod`.

## 6. Data model (CMS collections)

Slugs are prefixed `payment-` to avoid clashing with host collections. Field names follow the repo's Payload
collection-design skill.

### 6.1 `payment-methods`

One row per configured method. The admin can create several rows of the same type (for example two Zibal merchants).

- `type`: one of the registered adapter types, or `card-to-card`.
- `title`, `logo`, `sortOrder`, `isEnabled`.
- `adjustmentPercent`: decimal, two places, range `-100 < x <= 100`. Default `0`.
- `minAmount`, `maxAmount`: `Money`, optional.
- `mode`: `sandbox | live`.
- `sealedCredentials`: opaque sealed blob (section 8). Write-only in the admin: the form is generated from the
  adapter's `credentials` zod schema; after save the panel shows "set" with a replace button, never the value.
- `cards` (card-to-card only): array of `{ number, holderName, bankName, isEnabled }`.
- `reviewDeadlineHours` (card-to-card only).

Live mode with sandbox-looking credentials cannot be detected in CMS (it cannot read them); API rejects them at
`start` (section 8).

### 6.2 `payment-invoices`

The payable intent, created by the host.

- `ref`: `{ type: string, id: string }`, the host's own entity (order, subscription, ...).
- `owner`: relationship to the configured owner collection.
- `amount`: `Money`. `items`: optional array `{ id, title, quantity, unitPrice: Money }`. When present,
  `sum(items) === amount` is enforced at creation.
- `status`: `open | awaiting-review | paid | partially-refunded | refunded | cancelled`.
- `paidAttempt`, `paidAt`, `paidAmount: Money` (the adjusted amount actually charged), `refundedAmount: Money`.
- `expiresAt`: optional, set by host. After it, `start` is refused; a late provider success is still recorded (7.5).
- `delivery`: `{ status: not-required | pending | queued | delivered | failed, deliveredAt?, invoiceNumber? }`. Set to
  `pending` when the paid attempt's adapter has the `deliver` capability and the provider requires it for that
  purchase (Digipay credit and BNPL); otherwise `not-required` (7.8).

### 6.3 `payment-attempts`

One per method selection. Several per invoice (retry, change method).

- `invoice`, `method` (relationship), `methodSnapshot` (type, title, adjustmentPercent at selection time).
- `baseAmount`, `adjustmentAmount`, `payableAmount`: `Money`. Frozen at creation; later changes to the method's
  percentage do not affect it.
- `idempotencyKey` (unique per invoice), `authority` (provider track id / token, unique per provider, sparse).
- `redirect`: the provider's redirect, stored as returned by the adapter (`{ method: 'GET', url }` or
  `{ method: 'POST', url, fields }`, section 10), so a repeated `start` with the same `idempotencyKey` can return it.
- `providerRef`: JSON, adapter-owned values later steps need (for example Digipay's callback purchase `type` and
  `trackingCode`, which Delivery and Refund require). Redacted like `providerData`.
- `status`: `created | redirected | verifying | paid | failed | cancelled | expired | awaiting-review | rejected`.
- `failureCode`, `expiresAt` (attempt TTL, default 30 min, configurable).
- Card-to-card fields: `destinationCard` (snapshot), `trackingCode`, `payerCardLast4`, `paidAtClaimed`,
  `receipt` (upload, optional), `reviewedBy`, `reviewedAt`, `rejectReason`.

### 6.4 `payment-verifications`

Append-only. One row per provider verify/inquiry result.

- `attempt`, `provider`, `authority`, `outcome: succeeded | failed`, `verifiedAmount: Money`, `refNumber`,
  `cardMasked`, `receivedAt`, `providerData` (JSON, redacted by the adapter before it leaves API).
- `successKey`: `<provider>:<authority>` on successful rows, null otherwise, unique index. A second success for the
  same authority is rejected by the DB (see "Database and locking").

### 6.5 `payment-refunds`

- `invoice`, `attempt`, `amount: Money`, `reason`, `kind: manual | provider`, `status: recorded | queued | succeeded |
  failed`, `recordedBy`, `providerData`.
- Manual (Zibal, Zarinpal, card-to-card): admin moves money outside the system and records it; status `recorded`.
- Provider (SnappPay, Digipay): admin action queues a provider task (6.6); status follows the task.
- `refundedAmount` on the invoice may never exceed `paidAmount` (the adjusted amount actually charged).
- **The method adjustment is refunded pro rata** (owner decision). Refunding a fraction of the base amount refunds
  the same fraction of the adjustment; the core exposes one function `refundBreakdown(attempt, baseRefund)` that
  returns `{ base, adjustment, total }` with the same rounding as section 9, and the final full refund always
  closes to exactly `paidAmount`. For BNPL `update`, the adapter recomputes the fee line from the remaining items.

### 6.6 `payment-tasks`

Outbound work CMS needs but cannot do itself (provider `settle`, `deliver`, `cancel`, `update`, `refund`). API's
worker claims and executes them.

- `kind`, `attempt`, `payload` (JSON), `status: queued | claimed | succeeded | failed`, `claimedAt`, `tries`,
  `lastError`, `result`.
- Claiming uses a lease (`claimedAt` + timeout) so a crashed worker's task is retried.

### 6.7 `payment-events`

Durable record of every event emitted to the host (7.4): `name`, `invoice`, `payload`, `dispatchedAt`, `tries`,
`lastError`.

### Access

- Methods: admin read/write; credentials never readable by anyone through the API (field `read: () => false`).
- Invoices / attempts: owner reads own, admin all. Writes only through operations or admin review actions.
- Verifications, events: admin read; no updates or deletes.
- Operations used by API are authenticated by the service token, not a user session. *(Builder call.)* API
  authenticates the end user itself and passes `ownerId` on every customer-facing operation (`listMethods`, `start`,
  `submitCardToCard`, `withdrawCardToCard`); CMS rejects the call unless `ownerId` equals the invoice's `owner`.
  `owner` is required in v1: guest checkout is out of scope (a host can create a guest customer record).

### Database and locking *(builder call)*

- Production target: PostgreSQL. Tests: SQLite via Local API.
- Locking is optimistic on every adapter: each state change is a conditional update (`where status = <expected>`);
  zero rows updated means another request won, and the operation re-reads and returns the current state. No
  PostgreSQL-only row locks, so SQLite concurrency tests prove the same guards.
- The single-success guarantee uses a dedicated field `successKey` on `payment-verifications`, set to
  `<provider>:<authority>` only on successful rows (null otherwise), with a plain unique index. Payload field config
  cannot express a partial index; this avoids needing one.

## 7. Flows

### 7.1 Listing methods

`web → api.payment.methods(invoiceId) → cms.listMethods`. CMS returns enabled methods where the invoice is open and
not expired, `minAmount <= adjusted amount <= maxAmount`, and, for BNPL types, the invoice has items. For each:
`adjustment { percent, amount }`, `payable`, and display fields. No credentials.

BNPL providers also have their own eligibility check (does this customer / amount qualify). API calls it per BNPL
method when listing, with a short timeout. On timeout or provider error the method is shown as unavailable rather
than failing the whole list.

### 7.2 Gateway payment

1. `web → api.start(invoiceId, methodId)`.
2. `api → cms.startAttempt`: locks the invoice, checks it is open and the method is enabled and eligible, computes and
   freezes amounts, inserts the attempt (`created`), returns `attemptId`, payable amount, method type, mode and sealed
   credentials. Same `idempotencyKey` returns the same attempt.
3. API unseals credentials, calls the adapter's `request` with `callbackUrl = PAYMENT_CALLBACK_URL/<attemptId>`.
4. `api → cms.attachAuthority(attemptId, authority, redirect)` → `redirected`. If this call fails after the
   provider issued a token, the attempt stays `created`; the customer never got a redirect, so no money moved; the
   reconciler expires it.
5. API returns `{ kind: 'redirect', redirect }`. For `GET`, web navigates to `redirect.url`. For `POST` (Behpardakht
   posts `RefId` to its `startpay` page), web renders a hidden form with `redirect.fields` and submits it. The
   package exports a small framework-free helper that builds that form, so hosts do not hand-roll it.
6. Provider returns the browser to `api /payment/callback/:attemptId`, by GET or POST depending on the provider
   (SnappPay, Behpardakht and Digipay success post a form). The callback route accepts both.
7. `api → cms.beginVerify(attemptId)`: locks attempt; if already `paid` returns the stored result (idempotent
   callback); else moves to `verifying` and returns expected payable amount and sealed credentials.
8. API calls adapter `verify` synchronously on the callback, never deferred to the worker: some providers reverse
   the payment if verify is late (Digipay after 3 minutes, Behpardakht after 15 to 20). Provider verify is
   idempotent where documented (Zibal `201`, Zarinpal `101`). Where the provider requires an immediate settle
   after verify (SnappPay `settle`, Behpardakht `bpSettleRequest`), the adapter's `verify` performs it and returns
   `paid` only once settle succeeded. If verify succeeded but settle did not, `verify` returns `pending`; the
   attempt stays `verifying` and the reconciler's `inquiry` drives it to the end (SnappPay status `VERIFY` →
   retry settle). Deferred obligations such as Digipay Delivery are not part of verify (7.8).
9. `api → cms.recordVerification(attemptId, result)`: one transaction inserts the verification, checks
   `verifiedAmount` equals `payableAmount` (after unit conversion), sets attempt and invoice status, writes
   `payment-events`, and registers dispatch via `runAfterCommit`.
10. API redirects the browser (303, `Cache-Control: no-store`) to the host's result URL with `status`.

Amount mismatch: verification recorded as failed with `AMOUNT_MISMATCH`, invoice stays open, high-severity log. For
BNPL, a mismatch also queues a cancel task so the customer's loan is not left active.

### 7.3 Card-to-card

1. `start` returns `{ kind: 'card-to-card', attemptId, card, payable }`. Card chosen from the method's enabled cards
   (first enabled in v1).
2. Customer pays outside the system and submits `trackingCode`, `payerCardLast4`, `paidAt`, optional receipt
   upload, via `api.submitCardToCard → cms.submitCardToCard`. Attempt and invoice go to `awaiting-review`; event
   `onCardToCardSubmitted`.
3. Admin approves or rejects in the panel review queue. Approve = same transaction as 7.2 step 9 (status `paid`,
   events). Reject = attempt `rejected` with reason, invoice back to `open`, event `onCardToCardRejected`.
4. Past `reviewDeadlineHours` without review: event `onCardToCardReviewOverdue` (host decides whom to notify).
5. **One payment path at a time** (owner decision). While an attempt is `awaiting-review`, `startAttempt` refuses
   every other method for that invoice. The customer can withdraw the submission (`withdrawCardToCard`): attempt
   `cancelled`, invoice back to `open`. Approve is refused if the invoice is no longer `awaiting-review` for that
   attempt (for example it was paid by another path), so the admin can never confirm a second payment.

Receipt upload goes from the browser through API to a CMS upload collection configured by the host (option
`receiptUploadCollection`). Receipt access: owner and admin only.

### 7.4 Events to the host

Events are written to `payment-events` inside the same transaction as the state change, then dispatched to the host
handler (in CMS) with `runAfterCommit`. A Payload job (internal, no network) re-dispatches events whose
`dispatchedAt` is empty after a timeout. Delivery is **at least once**: host handlers must be idempotent. A failing
handler never rolls back payment state; the event stays undispatched and visible to the admin.

Events: `onInvoicePaid`, `onInvoicePaidLate`, `onInvoiceRefunded`, `onInvoicePartiallyRefunded`,
`onInvoiceDelivered`, `onAttemptFailed`, `onCardToCardSubmitted`, `onCardToCardRejected`, `onCardToCardReviewOverdue`, `onTaskFailed`.

### 7.5 Late success

A provider success for an attempt whose invoice is `cancelled`, expired, or already `paid` by another attempt is
still recorded (the money exists). The invoice is not re-opened; `onInvoicePaidLate` fires and the admin sees it for
refund. For BNPL, a late success also queues a cancel task.

### 7.6 Reconciler and worker (API)

`payments.startWorker({ intervalMs })` runs two loops:

- **Reconcile:** asks CMS for attempts stuck in `redirected` / `verifying` past their adapter's threshold, calls
  adapter `inquiry` (or `verify` where the provider has no inquiry), records the result as in 7.2 step 9, or
  expires the attempt.
- **Tasks:** claims `payment-tasks`, runs the adapter capability (`settle`, `deliver`, `cancel`, `update`,
  `refund`), reports the result; retries with backoff up to a max, then `failed` + `onTaskFailed`.

Timing is **per adapter**, not global. Each descriptor declares `timing: { verifyDeadlineMs, reconcileAfterMs }`
(section 10): `verifyDeadlineMs` is how long after the customer pays the provider still accepts verify,
`reconcileAfterMs` is how long an attempt may sit in `redirected` / `verifying` before the reconciler inquires.
The reconcile loop runs at `intervalMs` (default: the smallest `reconcileAfterMs` among registered adapters,
floored at 30 s) and selects each attempt by its own adapter's threshold. An attempt past `verifyDeadlineMs` whose
provider has no inquiry is marked `failed` with `VERIFY_WINDOW_MISSED` and logged at high severity, because the
provider has reversed it.

Only one worker instance should run per deployment in v1; task claiming is lease-safe, so a second instance is
wasteful, not harmful.

### 7.7 Refunds

- Manual (Zibal, Zarinpal, card-to-card): admin enters amount and reason → `payment-refunds` `recorded`, invoice
  `refundedAmount` and status updated, event.
- BNPL: admin chooses full cancel or partial (remove or change items) → `payment-tasks` queued → worker calls the
  provider's cancel/update → refund `succeeded` or `failed`. Digipay has no cancel/update endpoint; its adapter
  implements both through its Refund API (asynchronous; the task polls refund inquiry until final).

### 7.8 Delivery (deferred settle)

Some providers settle with the merchant only after the goods or service reach the customer. In v1 this is Digipay
Delivery, mandatory for credit (callback `type=5`) and BNPL (`type=13`), and not part of payment verification.

1. When such an invoice is paid, `delivery.status` is `pending` and stays so until the host acts.
2. The host, at fulfilment, calls `markDelivered(req, invoiceId, { deliveredAt, invoiceNumber, products })` in CMS
   (`products`: delivered item names, in Persian). CMS validates, sets `queued`, and inserts a `deliver` task.
3. The worker runs the adapter's `deliver` with the attempt's `providerRef`. Success: `delivered`, event
   `onInvoiceDelivered`. Final failure: `failed`, `onTaskFailed`; the admin can retry from the panel.

Provider Delivery is idempotent but not editable (Digipay ignores new data on a second call), so CMS refuses
`markDelivered` once the status is `queued` or `delivered`. The provider documents no delivery deadline; the admin
panel lists invoices with `delivery.status = pending` older than a configurable age (default 7 days) so they are
not forgotten.

## 8. Credentials: sealed boxes

- API holds an X25519 key pair (`PAYMENT_SEAL_PRIVATE_KEY`); CMS holds only the public key.
- *Revised during implementation.* Two write paths exist:
  - Admin panel: the browser checks the credentials against the adapter's credentials schema (converted with
    `z.toJSONSchema(..., { io: "input" })` and rebuilt with `z.fromJSONSchema`), then seals them with the CMS public key
    (libsodium-style sealed box: anonymous sender, public-key encryption). CMS receives and stores only the blob and
    never sees the plaintext; it checks the blob's structure and key id.
  - Local API with an object value: CMS validates with the real zod schema and seals server-side. The plaintext exists
    in CMS memory only during that request and is never persisted or logged.
  - `.refine` and transforms do not survive JSON Schema, so credential schemas should be flat primitives or enums; a
    schema that cannot be converted makes the plugin config build throw. API parses the opened credentials with the real
    schema at use.
- API unseals on use and caches plaintext in memory for a short TTL.
- Effect: a CMS database or backup leak exposes no provider secret; CMS itself cannot read them.
- Key rotation: the blob carries a key id. API accepts a list of private keys; the admin re-enters credentials after
  CMS's public key is switched. A helper CLI generates a key pair.
- In `live` mode, API refuses known test credentials (Zibal `zibal`, zeroed merchant UUIDs) at `start`.

The service token authenticating API to CMS is a shared operator secret in both envs. It never reaches the browser.

## 9. Pricing

- `adjustmentAmount = baseAmount × percent / 100`, computed in the invoice unit with integer-safe arithmetic.
- Rounding: `payable = baseAmount + adjustmentAmount` is rounded to the nearest multiple of `roundingStep`, ties away
  from zero, and `adjustmentAmount` is recomputed as `payable - baseAmount`. `roundingStep` is a store-wide setting
  (default 1 Toman; the admin can raise it, e.g. 1,000 Toman).
- One function in the core is shared by the method list and `startAttempt`, so what the customer saw is exactly what
  is charged.
- Edge cases *(builder call)*: rounding applies only when `percent !== 0`, so a zero-adjustment method charges the
  invoice amount exactly. Invoices may be in IRR or IRT; `roundingStep` is stored as `Money` and converted to the
  invoice unit. `minAmount` / `maxAmount` are compared against the payable amount after unit conversion. Rounding
  may turn a small negative adjustment into zero; it may not flip its sign.
- Adjustment never makes payable `<= 0`; `-100` is not allowed.
- BNPL items: providers require item prices summing to the paid amount. The adjustment is sent as a separate line
  (e.g. "کارمزد روش پرداخت") or distributed, per provider contract, inside the adapter.

## 10. Adapter contract

```ts
defineAdapter({
  type: string,
  unit: "IRR" | "IRT",                 // provider wire unit
  credentials: ZodObject,              // drives the admin form and validation
  capabilities: { inquiry?, eligibility?, deliver?, cancel?, update?, refund? },
  timing: { verifyDeadlineMs, reconcileAfterMs },  // per provider, see 7.6
  request(ctx): Promise<{ authority, redirect: Redirect, providerRef? }>,
  verify(ctx): Promise<VerifyResult>,  // includes immediate settle where the provider requires it (7.2 step 8)
  inquiry?(ctx), eligibility?(ctx), deliver?(ctx), cancel?(ctx), update?(ctx), refund?(ctx),
  parseCallback(request: Request): Promise<{ authority?, outcomeHint, providerRef? }>,  // GET query or POST body
  redact(raw: unknown): unknown,       // strip secrets/PII before providerData leaves API
});

type Redirect =
  | { method: "GET"; url: string }
  | { method: "POST"; url: string; fields: Record<string, string> };
```

`VerifyResult.status` is one of `paid | already-verified | pending | failed | cancelled | retryable`, the same
vocabulary every gateway reference maps its codes to (section 8 of each reference). `deliver` exists only for
deferred settlement (7.8); immediate settle lives inside `verify`.

Adapters own: unit conversion, timeouts (`AbortSignal.timeout`, default 15 s), provider error-code mapping to the
package's error taxonomy with Persian messages, OAuth token caching for SnappPay / Digipay.

**Descriptor / implementation split** *(builder call)*. Each adapter is two parts:

- A **descriptor**, exported from the root entry: `{ type, unit, credentials, capabilities, timing, requiresItems }`
  (`requiresItems: true` for BNPL). CMS needs it to build the admin form, validate and seal credentials, and filter
  eligible methods. `paymentPlugin({ methodTypes })` takes an array of descriptors.
- An **implementation** in `./server/adapters` (`request`, `verify`, ...), built from its descriptor. API registers
  implementations in `createPaymentServer({ adapters })`.

A host adapter follows the same split, so CMS never imports server code.

**Customer data for BNPL** *(builder call)*. SnappPay and Digipay need the customer's mobile, sometimes a national
code. API passes `customer: { mobile, nationalCode? }` from its own session to `listMethods` (eligibility) and
`start`. The package does not read host collections. These values are stored on the attempt only as masked
snapshots and are redacted in logs.

## 11. Public API sketch

Illustrative, approved by the owner as the target shape; exact names may change during planning.

- CMS: `paymentPlugin({ sealPublicKey, serviceToken, ownerCollection, methodTypes, cardToCard, receiptUploadCollection,
  events })`, `createInvoice(req, { ref, owner, amount, items?, expiresAt? })`, `cancelInvoice(req, id)`,
  `markDelivered(req, invoiceId, { deliveredAt, invoiceNumber, products })`.
- Web helper (root entry, framework-free): `buildRedirectForm(redirect)` returns the HTML form for a `POST`
  redirect.
- API: `createPaymentServer({ cms, sealPrivateKeys, callbackUrl, resultUrl, adapters, logger })` returning
  `listMethods`, `start`, `submitCardToCard`, `handleCallback`, `startWorker`.
- Web: no package code; uses the host's API routes.

The full walkthrough example from the brainstorming session (env, CMS config, creating an invoice, API routes,
worker, web checkout, custom adapter) belongs in the package README.

## 12. Failure matrix (summary)

| Failure | Result |
|---|---|
| API dies between provider `request` and `attachAuthority` | Attempt `created`, no redirect, reconciler expires it |
| API dies between provider `verify` and `recordVerification` | Attempt `verifying`; reconciler inquires and records |
| Duplicate / concurrent callbacks | Lock + `paid` short-circuit + unique success index; one verification row |
| Amount mismatch | Failed verification, invoice open, alert; BNPL cancel task |
| Provider timeout on `request` | Attempt `failed` (`GATEWAY_TIMEOUT`), customer can retry |
| Customer cancels at provider | Attempt `cancelled`, invoice stays open |
| Host event handler throws | Payment state kept; event re-dispatched by job; visible to admin |
| BNPL task fails repeatedly | Task `failed`, `onTaskFailed`, admin retries manually |
| Method disabled while customer is at provider | Attempt still verified (money moved); disabling affects new attempts only |
| Verify succeeds, immediate settle fails (SnappPay, Behpardakht) | Attempt stays `verifying`; reconciler inquires and retries settle |
| Callback arrives after the provider's verify window | Provider has reversed; attempt `failed` with `VERIFY_WINDOW_MISSED`, high-severity log |
| Host never calls `markDelivered` | `delivery.status` stays `pending`; admin panel lists overdue deliveries |

## 13. Testing

- Core: pricing and rounding property tests; status machine transitions.
- Adapter contract suite run against `mock` and against recorded fixtures for each provider (request, verify,
  already-verified, cancel, timeout, error codes, unit conversion).
- CMS integration on SQLite via Local API: full gateway cycle, concurrent verify, amount mismatch, late success,
  card-to-card approve/reject, manual and BNPL refunds, event redelivery after handler failure, credentials never
  readable through REST/GraphQL/Local API with `overrideAccess: false`.
- API ↔ CMS end-to-end with a mock provider: kill-points between each step to prove the reconciler closes every gap.

## 14. Left to the builder

- Exact operation names and zod schemas in `paymentContract`.
- Admin UI layout of the methods list and card-to-card review queue (Payload custom views).
- Choice of sealed-box library (must run on Node and Bun).
- Endpoint details, token flows, codes and settle/update semantics come from the gateway references in
  [`docs/research/payment-gateways/`](../../research/payment-gateways/README.md). Each reference's section 11 lists
  facts still to confirm against a live sandbox before its adapter ships; Behpardakht has the most (its current
  v1.39 manual was unreadable), so its `timing` values start conservative (verify deadline 15 minutes).
- Worker scheduling mechanics in API (interval loop vs host queue).
- Migration guides for existing projects (choobinooo, faralist) are follow-up docs, not part of v1.
