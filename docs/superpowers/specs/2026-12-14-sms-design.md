# `@nexload-sdk/sms` — design

Date: 2026-12-14 · Revision 2 (modeled on `@nexload-sdk/payment`, uses `@nexload-sdk/seal`)
Status: draft, awaiting approval

## Intent

Every Gecut / nexload project re-implements transactional SMS. The most complete version lives in
`persianpartshop.ir` (`apps/cms/src/modules/sms/`, `collections/sms-queue/`, `lib/committed-sms.ts`):
a Postgres-only `SKIP LOCKED` queue with retries, a retry endpoint and an admin log. It supports
Kavenegar only, keeps the API key in env, hard-codes template names in an enum, and patches Payload's
transaction internals to send after commit.

`@nexload-sdk/sms` turns that into a reusable package built **the same way as
`@nexload-sdk/payment`**: the same CMS/API split, entry points, adapter descriptor pattern, operations
contract, worker shape, error style and sealed credentials. A project that knows payment already
knows sms.

Value:
- queue, retry and log code written and tested once;
- the provider switches from the admin panel without a deploy (provider down, credit exhausted);
- an auditable send history in the panel;
- one consistent SDK shape across packages.

## Decisions taken with the user

- Kavenegar and Melipayamak first. **One active provider at a time**, switched by an admin. Failover
  later, designed for now.
- Templates and token names are defined **in code**, typed. The per-provider mapping (Kavenegar
  pattern name, Melipayamak `bodyId`) is also in code, because the dev team creates templates in the
  provider panels.
- `sent` means "accepted by the provider". Store the provider message id; no delivery reports yet.
- Architecture: CMS/API split like payment (approach 1 below).
- Credentials sealed with `@nexload-sdk/seal`, purpose `nexload:sms`, one key pair shared with
  payment in the same project.

## Goals

1. Pattern (template) transactional SMS: OTP and system notifications.
2. Typed templates: a missing or unknown token is a compile error.
3. One active provider, chosen in the panel; activation refused when a template has no mapping for
   that provider type.
4. Queued sends with retries for notifications. Immediate sends for OTP.
5. Every message, queued or immediate, in an admin log: status, attempts, provider, provider message
   id, last error.
6. Provider credentials unreadable by CMS, its database, backups and MCP output.
7. A data model that allows failover later without a migration.

## Non-goals (this release)

- Free-text, bulk or marketing SMS; inbound SMS.
- Delivery reports from the operator.
- Automatic failover.
- Running the worker inside the CMS process.
- Admin-defined templates.
- Generating, storing or checking OTP codes (the project owns that; sms only sends).
- MongoDB (payment supports SQL adapters only; sms reuses its lease primitives).

## Anti-goals

- CMS making outbound calls or holding plaintext credentials.
- OTP waiting on a queue tick.
- An SMS sent for a write that was rolled back.
- OTP codes or other sensitive tokens readable in the panel, MCP output or logs.
- Raw SQL, or patching Payload's transaction internals (what `committed-sms.ts` does today).
- `console.*` anywhere (logging through `@nexload-sdk/logger`; load the `logger` skill).

## Approaches considered

1. **CMS/API split, like payment (chosen).** CMS owns state and makes no outbound calls; API claims
   work through contract operations, opens credentials and sends. Cost: the project needs an API
   service.
2. **Everything in CMS, like persianpartshop.** Simplest, but CMS holds the key and calls out, and
   the current claim SQL is Postgres-only.
3. **Runtime-agnostic core with a pluggable runner.** Covers projects without an API, but doubles the
   surface and the security models. Can be added later as a second runner on approach 1's contract.

## Mapping to payment

| Payment | SMS |
| --- | --- |
| `@nexload-sdk/payment` (universal) | `@nexload-sdk/sms`: `defineSmsTemplates`, `defineSmsAdapterDescriptor`, `defineSmsAdapter`, `mockSmsDescriptor`, `kavenegarDescriptor`, `melipayamakDescriptor`, `smsContract`, `SmsError` + codes, `SMS_SEAL_PURPOSE`, adapter types |
| `@nexload-sdk/payment/payload` | `@nexload-sdk/sms/payload`: `smsPlugin`, `enqueueSms` |
| `@nexload-sdk/payment/payload/client` | `@nexload-sdk/sms/payload/client`: re-exported `SealedCredentialsField`, retry action, saved filters |
| `@nexload-sdk/payment/server` | `@nexload-sdk/sms/server`: `createSmsServer` (worker + `sendNow`) |
| `@nexload-sdk/payment/server/adapters` | `@nexload-sdk/sms/server/adapters`: `mockSmsAdapter`, `kavenegarAdapter`, `melipayamakAdapter` |
| `@nexload-sdk/payment/testing` | `@nexload-sdk/sms/testing`: `runSmsAdapterContract` fixtures runner |
| `AdapterDescriptor` / `defineAdapterDescriptor` / `defineAdapter` | same pattern: descriptor (type, credentials schema, mapping schema) separate from implementation |
| `payment-methods` collection | `sms-providers` |
| `payment-tasks` + `queueTask(req, …)` | `sms-messages` + `enqueueSms(req, …)` |
| `paymentContract` ops `claimTasks` / `reportTask` | `smsContract` ops `claimMessages` / `reportMessage` / `getActiveProvider` / `recordImmediate` |
| `claimLease`, `endLease`, `transition` (`payload/db/transitions.ts`) | the same primitives, shared (see Open decision) |
| `PaymentError` + `paymentErrorMessagesFa` + contract error definitions | `SmsError` + `smsErrorMessagesFa` + contract error definitions |
| `paymentPlugin({ sealPublicKey, serviceToken, isAdmin, methodTypes, logger })` | `smsPlugin({ sealPublicKey, serviceToken, isAdmin, providerTypes, templates, logger })` |
| `createPaymentServer({ cms, sealPrivateKeys, adapters, logger, credentialsTtlMs })` | `createSmsServer({ cms, sealPrivateKeys, adapters, templates, logger, credentialsTtlMs })` |
| `PaymentWorker { tick, stop }`, `WorkerOptions { intervalMs, leaseMs }` | `SmsWorker { tick, stop }`, same options |
| `retry-task` admin endpoint + `TaskRetryAction` | `retry-message` endpoint + `MessageRetryAction` |
| `nexload:payment` seal purpose | `nexload:sms` |

## Templates (shared module, imported by CMS and API)

```ts
import { defineSmsTemplates } from "@nexload-sdk/sms";
import { kavenegarDescriptor, melipayamakDescriptor } from "@nexload-sdk/sms";

export const templates = defineSmsTemplates([kavenegarDescriptor, melipayamakDescriptor], {
  otp: {
    tokens: ["token"],
    sensitive: true,
    providers: { kavenegar: { pattern: "otp" }, melipayamak: { bodyId: 123456 } },
  },
  "admin-new-order": {
    tokens: ["token", "token10"],
    optional: ["token10"],
    providers: { kavenegar: { pattern: "admin-new-order" }, melipayamak: { bodyId: 123457 } },
  },
});
```

- Each descriptor declares the zod schema of its mapping entry; `defineSmsTemplates` validates every
  mapping at definition time and keys the types off the descriptors given.
- Typed calls: `enqueueSms(req, { template: "admin-new-order", to, tokens: { token } })`.
- `optional` tokens: left out for Kavenegar; sent as `""` for Melipayamak, which joins tokens by
  position, so a gap must not shift the rest.
- `sensitive: true`: tokens hidden from reads and cleared after the send (see Privacy).
- `ttlMs` (optional, positive integer, ms): the message expires that long after it is queued. Default 10 minutes for
  `sensitive`, none otherwise. An expired message fails with `EXPIRED` and is never sent (stored as `expiresAt`).
- The module imports descriptors only, never adapter implementations, so CMS can import it.

## Adapters

Descriptor (universal entry), like payment's:

```ts
type SmsAdapterDescriptor<C, M> = {
  type: string;                 // /^[a-z][a-z0-9-]*$/
  credentials: C;               // zod object, rendered in the panel by SealedCredentialsField
  mapping: M;                   // zod schema of a template's per-provider entry
};
```

Implementation (server entry):

```ts
type SmsAdapterImplementation = {
  send(ctx: SmsAdapterContext): Promise<SendResult>;
  redact(raw: unknown): unknown;
};
type SmsAdapterContext = {
  credentials; mapping; receptor: string; tokens: Record<string, string>;
  sender?: string; fetch: typeof fetch; signal: AbortSignal; logger: Logger;
};
type SendResult =
  | { status: "sent"; messageId?: string; providerData?: unknown }
  | { status: "failed"; failureCode: SmsErrorCode | string; providerData?: unknown };
```

- A thrown error is transient and retried (like payment's `TaskResult` contract). `failed` is a
  permanent rejection: invalid number, unknown template, invalid token.
- Insufficient credit and provider outage are transient, so after an admin switches provider, the
  pending retries go out through the new one.
- Each adapter owns token sanitizing. Kavenegar (from persianpartshop's `sanitizeToken`): Persian and
  Arabic digits to ASCII, strip control and zero-width characters (ZWNJ causes error 431), no spaces
  in `token`/`token2`/`token3`, at most 5 spaces in `token10`, 8 in `token20`. Melipayamak: tokens
  joined in mapping order.
- Timeouts through the worker's deadline, like payment's `withDeadline` (persianpartshop: 5 s).
- `mockSmsAdapter` records sends in memory and never calls the network; it replaces
  persianpartshop's `DISABLE_SMS`. It logs through the injected logger, never `console`.
- `runSmsAdapterContract` in `./testing` runs recorded HTTP fixtures against an adapter, like
  payment's `runAdapterContract`.

## CMS

### `smsPlugin(options)`

| Option | Required | Meaning |
| --- | --- | --- |
| `sealPublicKey` | yes | SPKI PEM, the same `NEXLOAD_SEAL_PUBLIC_KEY` payment uses. |
| `serviceToken` | yes | At least 32 characters; API sends it as `Authorization: Bearer`. |
| `isAdmin` | yes | Who is an SMS admin. |
| `providerTypes` | yes | Descriptors offered in the panel. |
| `templates` | yes | The shared templates module (activation guard, select options). |
| `logger` | no | Child of `@nexload-sdk/logger`, like payment. |

Options are validated at config time with `TypeError`s, as `resolvePaymentOptions` does.

### `sms-providers` collection (like `payment-methods`)

Fields: `type` (select of `providerTypes`), `title`, `sender` (optional line number; Kavenegar lookup
needs none), `isActive`, and the three fields from
`sealedCredentialsField({ purpose: SMS_SEAL_PURPOSE, schemas, discriminatorField: "type",
clientComponent: "@nexload-sdk/sms/payload/client#SealedCredentialsField", rejectInput: → SmsError })`.

- Exactly one provider may be active. Activating one deactivates the others in the same transaction.
- Activation is refused with `SmsError("PROVIDER_UNMAPPED", { type, templates })` when some template
  has no mapping for the provider's type.
- No `priority` field yet; failover adds it.

### `sms-messages` collection (queue and log, like `payment-tasks` plus persianpartshop's `sms-queue`)

`template`, `receptor` (normalized), `tokens` (json), `mode` (`queued` | `immediate`), `status`,
`tries`, `nextAttemptAt`, `claimedAt` (lease), `provider` (relation), `providerType` (snapshot),
`providerMessageId`, `sentAt`, `lastError` (code only), `expiresAt` (nullable, from the template's `ttlMs`).

Status: `queued` → `claimed` → `sent` | `queued` again with `nextAttemptAt` (transient failure, tries
left) | `failed` (permanent, or tries exhausted). Immediate sends are written directly as `sent` or
`failed`.

Access: rows are created only by the package; admins read; a `retry-message` admin endpoint resets
`failed` to `queued` (like payment's `retry-task`) and refuses sensitive and expired messages; delete per
`isAdmin`. Saved filters like payment's (failed, queued, today).

### `enqueueSms(req, input)`

Inserts the row on `req`'s transaction, exactly like payment's `queueTask`. If the surrounding write
rolls back, the row never exists. This removes the need for `committed-sms.ts`. Returns
`{ queued: true, id }`, or `{ queued: false, reason: "invalid-receptor" }` when the number does not
normalize (persianpartshop returns silently; the caller should see it).

Phone normalization uses `normalizeIranMobile` / `validateIranMobile` from `@nexload-sdk/persian`.

### Operations (`smsContract`, defined with `payload-operations` like `paymentContract`)

Names are prefixed so both contracts can live on one CMS.

- `sms.claimMessages({ limit, leaseMs })`: due `queued` rows (`nextAttemptAt` passed) and `claimed`
  rows with an expired lease, oldest first, each claimed with `claimLease`. Returns each with the
  active provider's `providerId`, `providerType`, `sender` and sealed credentials. No active provider:
  nothing is claimed.
- `sms.reportMessage({ id, claimedAt, providerId, providerType, result })`: only the current lease
  holder's report counts (`endLease`). CMS stores the provider it is told, so the log stays right when
  an admin switches or deletes a provider mid-lease. Applies the transition and backoff.
- `sms.getActiveProvider()`: for immediate sends; `SmsError("NO_ACTIVE_PROVIDER")` when there is none.
- `sms.recordImmediate({ template, receptor, tokens, providerId, providerType, result })`.

Backoff: CMS stores `nextAttemptAt` and the claim filters on it. This differs from payment, whose
worker skips tasks by `2^tries × 30 s` since `updatedAt`; filtering in the claim avoids claiming rows
only to skip them. Defaults: 3 tries, 30 s base, doubling (builder may tune).

## API

```ts
const sms = createSmsServer({
  cms,                                   // operations client for smsContract, with the service token
  sealPrivateKeys: [env.NEXLOAD_SEAL_PRIVATE_KEY],
  adapters: [kavenegarAdapter, melipayamakAdapter],
  templates,
  logger,
});

sms.worker({ intervalMs: 10_000 }).start(); // or call tick() from the project's scheduler
await sms.sendNow({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
```

- Credentials opened with `createOpener({ purpose: SMS_SEAL_PURPOSE, cacheTtlMs })` and mapped
  from `SealError` to `SmsError` exactly as payment's `credentialsFor` does (no `cause`).
- `sendNow` fetches the active provider (cached briefly), sends, then calls `recordImmediate`. A
  failed record call is logged and does not fail the send. Used for OTP.
- Errors from CMS operations become `SmsError`, like payment's `callCms`.
- Adapter errors are logged with redacted fields only, like payment's `adapterErrorFields`.

## Errors

`SmsError` with codes, Persian messages (`smsErrorMessagesFa`) and contract error definitions,
following `PaymentError`. Initial codes: `INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`,
`NO_ACTIVE_PROVIDER`, `PROVIDER_UNMAPPED`, `PROVIDER_ERROR`, `PROVIDER_TIMEOUT`, `INVALID_RECEPTOR`,
`INVALID_TOKENS`, `TEMPLATE_UNKNOWN`, `MESSAGE_NOT_FOUND`, `INVALID_TRANSITION`.

## Privacy

- Sensitive templates: `tokens` hidden from admin and MCP reads by field access, cleared once the row
  is `sent` or `failed`; immediate sends store them redacted.
- Receptor masked in logs (`0912***4567`).
- Credentials never logged; provider responses go through `redact` before storage.

## Testing

`node:test`, like payment: unit (template typing and validation, each adapter against recorded
provider responses through `runSmsAdapterContract`, sanitizing, error mapping), integration on SQLite
like payment's suite (enqueue on transaction and rollback, lease claims with two workers, switch
provider mid-lease, activation guard, retry endpoint, sensitive clearing, immediate send log).

## Documentation and skills

Package README in payment's style, `docs/packages/sms.md`, `apps/docs` pages wired like payment's,
skills following payment's split (`sms-cms`, `sms-api`, `sms-adapter`, plus a router row), a
changeset, and a migration note for persianpartshop (OTP send moves from the CMS `otps` hook to the
API; `committed-sms.ts` and the `sms-queue` collection go away).

## Failover later (not built)

Already in place: per-message `provider`, transient vs permanent results, a mapping per type for every
template. Failover adds `priority` on providers and lets the worker try the next provider after a
transient failure.

## Shared lease primitives (decided 2026-12-14)

The lease primitives (`claimLease`, `endLease`, `claimField`, `claimUnset`, `holdRow`, `transition`,
`withTransaction`, formerly `packages/payment/src/payload/db/transitions.ts`) move to
`packages/payload-db` (`@nexload-sdk/payload-db`), a **private, unpublished** workspace package.
Payment and sms list it under `devDependencies` (`workspace:*`); the repo bundler externalizes only
`dependencies` and `peerDependencies`, so its code is bundled into each consumer's `dist` and
consumers never install it. Rule: no public `.d.ts` of payment or sms may reference
`@nexload-sdk/payload-db` (checked by a test). This refactor of payment lands before sms.

## Left to the builder

Exact field and option names beyond those above; backoff numbers; lease length; batch size and
concurrency; Melipayamak endpoint choice (verify against its current REST docs); admin component
details.
