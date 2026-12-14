# `@nexload-sdk/sms` — design

Date: 2026-12-14 · Status: draft, awaiting approval

## Intent

Every Gecut / nexload project re-implements transactional SMS. The most complete version lives in
`persianpartshop.ir` (`apps/cms/src/modules/sms/`, `collections/sms-queue/`, `lib/committed-sms.ts`):
a Postgres-only queue with `SKIP LOCKED` claims, retries, a retry endpoint and an admin log, but
Kavenegar-only, with the API key in env and template names hard-coded in an enum.

`@nexload-sdk/sms` extracts that into a reusable package that:

- supports several providers (Kavenegar and Melipayamak first),
- lets an admin pick the active provider and enter its credentials in the Payload admin panel,
  without a deploy,
- keeps a send queue and an auditable log in the panel,
- follows the same architecture as `@nexload-sdk/payment`, so a project that knows one knows both.

Value: queue/retry/log code written and tested once; provider switch without deploy (provider down,
credit exhausted); auditable history; one consistent SDK shape.

## Goals

1. Template-based (pattern) transactional SMS: OTP and system notifications.
2. Templates and their per-provider mapping defined in code, typed end to end.
3. One active provider per project at a time, chosen by an admin in the panel.
4. Queued sending with retries for notifications; immediate sending for OTP.
5. Every message, queued or immediate, appears in an admin log with status, attempts, provider,
   provider message id and last error.
6. Provider credentials unreadable by CMS and its database (sealed, as in payment).
7. Data model that allows automatic failover later without migration pain.

## Non-goals (this release)

- Free-text (non-pattern) SMS, bulk or marketing sends, inbound SMS.
- Delivery reports from the operator. `sent` means "accepted by the provider". The provider message
  id is stored so delivery status can be added later.
- Automatic failover between providers (designed for, not built).
- Running the send worker inside the CMS process (a later second runner may use the same contract).
- Admin-defined templates.

## Anti-goals

- CMS making outbound calls or ever holding plaintext credentials.
- OTP waiting on a queue tick.
- An SMS sent for a write that was rolled back (the order was not saved, the SMS still went out).
- OTP codes or other sensitive tokens readable in the admin panel, MCP output or logs.
- Raw, Postgres-only SQL in the package. Claims reuse payment's drizzle-based lease transitions
  (`packages/payment/src/payload/db/transitions.ts`), so the package supports Payload's SQL
  adapters (Postgres, SQLite) exactly as payment does. MongoDB is not supported.
- Patching Payload's transaction internals (what `committed-sms.ts` does today).

## Constraints

- Monorepo rules (`AGENTS.md`): ESM, `src/` only, bundler from `tools/bundler`, logging only via
  `@nexload-sdk/logger` (load the `logger` skill), never `console.*`.
- Same peer ranges as payment: `payload >=3.85 <4`, `zod >=4.2 <5`, Node `>=20.9`.
- Reuses `@nexload-sdk/payload-operations` for the CMS↔API contract and
  `@nexload-sdk/payload-hooks` where payment does.

## Approaches considered

1. **CMS/API split, like payment (chosen).** CMS owns state (providers, sealed credentials, message
   queue/log) and makes no outbound calls. An API service claims queued messages through contract
   operations, opens credentials and sends. OTP is sent immediately by the API and logged to CMS.
   Same architecture, keys and credentials cache as payment. Cost: the project needs an API service.
2. **Everything in CMS, like persianpartshop.** Plugin plus in-process worker; credentials encrypted
   with a symmetric env key. Simplest, but inconsistent with payment, CMS holds the key and makes
   outbound calls, and the current claim SQL is Postgres-only.
3. **Runtime-agnostic core with a pluggable runner.** Worker runs in CMS or in a separate service.
   Covers small projects too, but doubles the API surface, tests and security models to document.

Chosen: **1**, by the user. Approach 3 can be added later as a second runner on top of 1's contract.

## Decisions taken with the user

- One active provider at a time; admin switches it in the panel. Failover later.
- Templates and token names defined in code. The per-provider mapping (Kavenegar pattern name,
  Melipayamak `bodyId`) is also in code, because the dev team creates templates in the provider
  panels.
- `sent` (accepted by provider) is enough for now; store the provider message id.
- Architecture: approach 1.

## Design

### Package shape

Mirrors payment's entry points:

| Entry | Runtime | Contents |
| --- | --- | --- |
| `@nexload-sdk/sms` | any | `defineSmsTemplates`, `defineSmsAdapter`, adapter/descriptor types, errors, phone normalization, `smsContract` |
| `@nexload-sdk/sms/payload` | CMS | `smsPlugin`, `enqueueSms(req, …)` |
| `@nexload-sdk/sms/payload/client` | CMS admin | credentials field, retry action (if custom components are needed) |
| `@nexload-sdk/sms/server` | API (Node) | `createSmsServer` / worker, `sendSmsNow` |
| `@nexload-sdk/sms/adapters/kavenegar` | API | Kavenegar adapter + descriptor |
| `@nexload-sdk/sms/adapters/melipayamak` | API | Melipayamak adapter + descriptor |

A `mock` adapter ships in the core, like payment's, and replaces persianpartshop's `DISABLE_SMS`
switch. It logs through the injected logger and never calls the network.

### Templates (shared module, imported by CMS and API)

```ts
export const templates = defineSmsTemplates({
  otp: {
    tokens: ["token"],
    sensitive: true,
    providers: {
      kavenegar: { pattern: "otp" },
      melipayamak: { bodyId: 123456 },
    },
  },
  "admin-new-order": {
    tokens: ["token", "token10"],
    providers: {
      kavenegar: { pattern: "admin-new-order" },
      melipayamak: { bodyId: 123457 },
    },
  },
});
```

- A template may declare `optional: ["token10"]`. A missing optional token is left out for
  Kavenegar and sent as an empty string for Melipayamak (which joins tokens by position, so a gap
  must not shift the rest). *(builder's call)*
- The templates module imports only descriptors (no network code), so CMS can import it for the
  activation guard. Descriptors live apart from adapter implementations, as in payment.
- Token names are typed: `enqueueSms(req, { template: "admin-new-order", to, tokens: { token, token10 } })`
  fails to compile on a missing or unknown token.
- `providers` keys are adapter types. Each adapter's descriptor declares the zod schema of its
  mapping entry (Kavenegar: `pattern`; Melipayamak: `bodyId` and token order).
- `sensitive: true` marks tokens that must never be readable after sending (see Privacy).

### Adapters

Like payment's `AdapterDescriptor` / `AdapterImplementation`, reduced to SMS:

- Descriptor: `type`, `credentials` zod schema (rendered as the admin form, as in payment),
  `mapping` zod schema, optional `testCredentials`.
- Implementation: `send(ctx)` where `ctx` carries opened credentials, the template's mapping entry,
  normalized receptor, tokens, `fetch`, `signal`, `logger`.
- Result: `{ status: "sent", messageId? }` or `{ status: "failed", code, message }` for a permanent
  rejection (invalid number, unknown template, invalid token). A thrown error is transient and is
  retried. Insufficient credit and provider outage are transient, so switching provider in the panel
  lets pending retries go out through the new one.
- Each adapter owns its token sanitizing. Kavenegar: Persian/Arabic digits to ASCII, strip control
  and zero-width characters (ZWNJ causes error 431), no spaces in `token`/`token2`/`token3`, up to 5
  spaces in `token10`, 8 in `token20` (from persianpartshop's `sanitizeToken`). Melipayamak: tokens
  joined in mapping order.
- `redact(raw)` for provider responses before they are stored, as in payment.
- Timeouts via `AbortSignal` (persianpartshop uses 5 s for Kavenegar).

### CMS collections

**`sms-providers`** (like payment's `methods`): `type` (select from registered descriptors),
`title`, `sealedCredentials` (sealed in the browser/admin with the API public key, never opened in
CMS), `sender` (optional line number; Kavenegar lookup does not need one), `active` (checkbox).

- Exactly one provider may be active. Activating one deactivates the others in the same write.
- Activation is refused, with a clear admin error, when the provider's type has no mapping for some
  template in `templates`. The plugin receives `templates` to check this.
- `priority` is not added now; failover will add it.

**`sms-messages`** (queue and log in one collection, like persianpartshop's `sms-queue`):
`template`, `receptor` (normalized), `tokens` (json), `status`, `mode` (`queued` | `immediate`),
`provider` (relation, the provider of the latest attempt), `providerType` (snapshot),
`attempts`, `nextAttemptAt`, `claimedAt` (lease), `sentAt`, `providerMessageId`, `lastError`.

Statuses: `queued` → `claimed` → `sent` | `queued` again with `nextAttemptAt` (transient failure,
attempts left) | `failed` (permanent, or attempts exhausted). Immediate sends are written directly
as `sent` or `failed`.

Access: create via the package only; admins read; admins may only trigger "retry" (failed → queued,
attempts reset) through an endpoint, as in persianpartshop's `_retry-sms.endpoint.ts`; delete per
the project's `isAdmin`. The plugin takes `isAdmin(req)` like payment.

### Enqueue and transactions

`enqueueSms(req, …)` inserts the `sms-messages` row on `req`'s transaction (exactly how payment's
`queueTask` works). If the surrounding write rolls back, the row never exists, so no SMS goes out
for a rolled-back write. This removes the need for `committed-sms.ts`. The worker sees the row only
after commit.

Invalid receptor after normalization: no row is written and `enqueueSms` returns a result saying so
(persianpartshop silently returns; the package should make it visible to the caller).

### Contract operations (CMS, called by API with the service token)

Defined with `payload-operations`, like `paymentContract`:

- `claimMessages({ limit, leaseMs })`: picks `queued` messages whose `nextAttemptAt` is due, and
  `claimed` ones whose lease expired, oldest first, and claims each with a conditional update
  (payment's `claimLease`). Returns each with the active provider's `providerId`, `providerType`,
  sealed credentials and the template name. Delivery is at least once.
- `reportMessage({ id, claimedAt, providerId, providerType, result })`: only the current lease
  holder's report counts. CMS stores the provider it is told, so the log stays right when an admin
  switches or deletes a provider mid-lease (payment snapshots its method on the attempt for the same
  reason). Applies the status transition and backoff.
- Backoff: CMS stores `nextAttemptAt` and the claim filters on it. This differs from payment, whose
  worker skips tasks by `2^tries × 30s` since `updatedAt`; filtering in the claim avoids claiming
  rows only to skip them. *(builder's call)*
- Operations are prefixed (`sms.claimMessages`, …) so they never collide with payment's on one CMS.
- `getActiveProvider()`: type and sealed credentials, for immediate sends.
- `recordImmediate({ template, receptor, tokens, result, providerId })`: logs an immediate send.

No active provider: claims return nothing to send and the messages stay `queued`; `getActiveProvider`
returns a typed "no provider" error that `sendSmsNow` surfaces.

### API side

- `createSmsServer({ contract client, sealPrivateKeys, adapters, templates, logger })` returns a
  worker with `tick()` and a start/stop loop (same shape as payment's worker; projects may drive
  `tick()` from their own scheduler).
- `sendSmsNow({ template, to, tokens })`: fetches the active provider (cached briefly), opens the
  credentials through the credentials cache, sends, then calls `recordImmediate`. A failed record
  call is logged and does not fail the send. Used for OTP.
- Credentials opened through a cache like payment's `createCredentialsCache`.

### Privacy

- For `sensitive` templates, `tokens` is hidden from admin/MCP reads by field access and cleared
  once the message is `sent` or `failed`. Immediate sends store sensitive tokens redacted. The admin
  retry endpoint refuses sensitive messages (their tokens are gone; an expired OTP should not be
  resent anyway).
- Receptor shown masked in logs (`0912***4567`), as persianpartshop's `maskPhone` does.
- Credentials never logged; provider responses passed through `redact` before storage.

### Phone normalization

Reuse `normalizeIranMobile` / `validateIranMobile` from `@nexload-sdk/persian`
(`packages/persian/src/mobile/index.ts`), which already covers what persianpartshop's
`normalizeReceptor` does. A `maskPhone` helper is added in the SMS core.

### OTP ownership

The package only sends. Generating, storing and checking OTP codes stays in the project. For
persianpartshop, the migration note moves the send from the CMS `otps` hook to the API.

### Testing

Like payment (`node:test`): template typing, each adapter's request shape and sanitizing against
recorded provider responses, status machine and backoff, lease claims under two concurrent workers,
activation guard, rollback-means-no-row, sensitive-token clearing.

### Docs

Package `README.md`, `docs/packages/` guide, docs site page, and a skill if payment's skills pattern
applies. A migration note for persianpartshop (OTP moves from the CMS `otps` hook to the API).

## Failover later (not built)

Already in place: the per-message `provider` field, transient vs permanent results, and per-type
mapping for every template. Failover adds a `priority` on providers and lets the worker pick the
next provider after a transient failure.

## Left to the builder

Exact operation, field and option names; backoff numbers and max attempts (persianpartshop: 2
attempts, 30 s); lease length; worker batch size and concurrency; whether custom admin components
are needed or plain Payload fields suffice; Melipayamak endpoint choice (verify against its current
REST docs).
