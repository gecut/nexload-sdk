# @nexload-sdk/payment

**Payment engine for Payload CMS projects: invoices, payment attempts, verified payments, refunds, events and card-to-card, with a deterministic `mock` adapter.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payment)](https://www.npmjs.com/package/@nexload-sdk/payment)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)

## Table of contents

- [Overview](#overview)
- [Install](#install)
- [Environment](#environment)
- [CMS setup](#cms-setup)
- [API setup](#api-setup)
- [Create an invoice](#create-an-invoice)
- [API routes](#api-routes)
- [Web checkout](#web-checkout)
- [Card-to-card](#card-to-card)
- [Events](#events)
- [Delivery](#delivery)
- [Scheduling jobs](#scheduling-jobs)
- [Custom adapter](#custom-adapter)
- [Entry points](#entry-points)
- [Runtime constraints](#runtime-constraints)
- [Caveats](#caveats)
- [Related packages](#related-packages)
- [License](#license)

## Overview

The engine splits the work across two services:

- **CMS** (Payload) owns state: methods, invoices, attempts, verifications, refunds, tasks and events. It makes no outbound network calls.
- **API** (any Node server) owns provider traffic. It reaches CMS only through the `paymentContract` operations, authenticated with a service token.

Provider credentials are sealed with the API's public key by [`@nexload-sdk/seal`](../seal/README.md), so CMS and its database can never read them.

This release ships the core, the Payload plugin, the API server, the card-to-card flow and the `mock` adapter. Real gateway adapters (Zibal, Zarinpal and others) are not in this package yet; you can write your own, see [Custom adapter](#custom-adapter).

## Install

```bash
pnpm add @nexload-sdk/payment zod
# CMS side
pnpm add payload @nexload-sdk/payload-hooks
# CMS admin panel components
pnpm add @payloadcms/ui react
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `zod` | `>=4.6.0 <5.0.0` | Required (the admin panel uses `z.fromJSONSchema`) |
| `payload` | `>=3.95.0 <4.0.0` | Optional, needed by `./payload` |
| `@nexload-sdk/payload-hooks` | workspace version | Optional, needed by `./payload` |
| `@payloadcms/ui` | `>=3.95.0 <4.0.0` | Optional, needed by `./payload/client` |
| `react` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | Optional, needed by `./payload/client` |

The package is ESM-only and needs Node `^22.23.5 || ^24.22.3 || >=26.13.1`.

## Environment

The package reads no environment variables itself. These names are the convention used in the examples; pass the values in through options.

| Variable | Used by | Meaning |
| --- | --- | --- |
| `NEXLOAD_SEAL_PUBLIC_KEY` | CMS | SPKI PEM of the seal public key (`sealPublicKey`). |
| `NEXLOAD_SEAL_PRIVATE_KEY` | API only | PKCS#8 PEM of the private key (`sealPrivateKeys`). Never give it to CMS. |
| `PAYMENT_SERVICE_TOKEN` | CMS and API | Shared secret, at least 32 characters. API sends it as `Authorization: Bearer <token>`. |
| `PAYMENT_CALLBACK_URL` | API | Base of the provider return URL. Each attempt returns to `<callbackUrl>/<attemptId>`. |
| `PAYMENT_RESULT_URL` | API | Host page the browser lands on after a callback. |

Generate a seal key pair once per project (X25519):

```bash
openssl genpkey -algorithm X25519 -out seal-private.pem
```

```bash
openssl pkey -in seal-private.pem -pubout -out seal-public.pem
```

Payment seals under the purpose `nexload:payment` (`PAYMENT_SEAL_PURPOSE`). The same key pair can be shared with other nexload packages in the project: a value sealed for another purpose never opens as payment credentials. A PEM on one line with literal `\n` sequences is accepted. See [`@nexload-sdk/seal`](../seal/README.md) for key rotation.

## CMS setup

```ts
import { buildConfig } from "payload";
import { mockDescriptor } from "@nexload-sdk/payment";
import { paymentPlugin } from "@nexload-sdk/payment/payload";

export default buildConfig({
  // ...
  plugins: [
    paymentPlugin({
      sealPublicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!,
      serviceToken: process.env.PAYMENT_SERVICE_TOKEN!,
      ownerCollection: "users",
      isAdmin: (req) => Boolean(req.user?.roles?.includes("admin")),
      methodTypes: [mockDescriptor],
      cardToCard: { enabled: true },
      receiptUploadCollection: "media",
      events: {
        onInvoicePaid: async ({ invoiceId }, req) => {
          // fulfil the order; must be idempotent
        },
      },
    }),
  ],
});
```

Options:

| Option | Required | Default | Meaning |
| --- | --- | --- | --- |
| `sealPublicKey` | yes | none | SPKI PEM public key. Throws `TypeError` when it is not one. |
| `serviceToken` | yes | none | At least 32 characters. |
| `ownerCollection` | yes | none | Slug of the collection that owns invoices. No guest checkout. |
| `isAdmin` | yes | none | Decides who is a payment admin. |
| `methodTypes` | yes | none | Adapter descriptors that admins can pick when creating a method. `card-to-card` is reserved; duplicate types throw. |
| `cardToCard` | no | `{ enabled: false }` | Enables the card-to-card method type. |
| `receiptUploadCollection` | no | none | Upload collection for card-to-card receipts. Without it attempts have no `receipt` field. |
| `roundingStep` | no | `money(1, "IRT")` | Payable amounts round to a multiple of this. |
| `attemptTtlMs` | no | 30 minutes | Gateway attempt time to live: a `created` attempt older than this expires. Card-to-card attempts do not expire by TTL. |
| `overdueDeliveryMs` | no | 7 days | Age after which a pending delivery is listed as overdue. |
| `events` | no | none | Host event handlers, see [Events](#events). |
| `logger` | no | `@nexload-sdk/logger` root logger | Logger, child `payment.payload`. |

The plugin adds the collections `payment-methods`, `payment-invoices`, `payment-attempts`, `payment-verifications`, `payment-refunds`, `payment-tasks` and `payment-events`, the `paymentContract` operations under `/api/operations`, and admin actions for card review, refunds and task retry. It installs `afterCommitPlugin` from `@nexload-sdk/payload-hooks`; installing it twice is harmless.

Database: SQL adapters only (Postgres in production, SQLite in tests). MongoDB is not supported. The engine makes conditional updates through the Drizzle database that Payload's SQL adapters expose.

Migrations: if you run Postgres with migrations, generate one when you first install the plugin, since every `payment-*` collection is new, and again after each upgrade. With `receiptUploadCollection` the plugin also adds a hidden `paymentOwner` field to that collection and a unique `receipt` relation on attempts.

### Credentials in the admin panel

Admins enter provider credentials on a payment method. The browser checks them against the adapter's credentials schema, seals them with `sealPublicKey` and sends only the sealed token (a JWE); CMS stores it without ever seeing the plaintext. CMS checks the token's header: algorithm, key id and purpose.

Writing credentials through the Local API with an object value works too: CMS then validates them with the real zod schema and seals them server-side.

For the admin panel path, the credentials schema is converted with `z.toJSONSchema(..., { io: "input" })` and rebuilt with `z.fromJSONSchema`. `.refine` and transforms do not survive that round trip, so keep credential schemas to flat primitives and enums. A schema that cannot be converted makes the plugin config build throw. With no provider method types (card-to-card only) the credential fields are not added. The field and its hooks come from `sealedCredentialsField` of `@nexload-sdk/seal`; run `payload generate:importmap` so the admin panel finds `@nexload-sdk/payment/payload/client#SealedCredentialsField`. Nested objects and nullable props are not editable in the panel. API parses the opened credentials with the real schema when it uses them.

## API setup

```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { logger } from "@nexload-sdk/logger";
import { paymentContract } from "@nexload-sdk/payment";
import { createPaymentServer } from "@nexload-sdk/payment/server";
import { mockAdapter } from "@nexload-sdk/payment/server/adapters";

const cms = createOperationsClient({
  baseURL: process.env.CMS_URL!,
  basePath: "/api/operations",
  operations: paymentContract,
  baseInit: { headers: { Authorization: `Bearer ${process.env.PAYMENT_SERVICE_TOKEN}` } },
});

export const payment = createPaymentServer({
  cms,
  sealPrivateKeys: [process.env.NEXLOAD_SEAL_PRIVATE_KEY!],
  callbackUrl: process.env.PAYMENT_CALLBACK_URL!,
  resultUrl: process.env.PAYMENT_RESULT_URL!,
  adapters: [mockAdapter()],
  logger,
});

// One worker per deployment. It does nothing until you call `start()`.
export const worker = payment.worker();
worker.start();
```

`createPaymentServer` options:

| Option | Default | Meaning |
| --- | --- | --- |
| `cms` | required | Operations client for `paymentContract`, sending the service token. |
| `sealPrivateKeys` | required | PKCS#8 PEM private keys (`string`, or `{ pem, kid }` to pin the key id). List old keys after the new one during rotation. A token that no key matches fails with `SEAL_KEY_UNKNOWN`; any other seal failure is `SEAL_INVALID`. |
| `callbackUrl`, `resultUrl` | required | Absolute URLs. |
| `adapters` | required | Registered adapters. Registering one type twice throws. |
| `logger` | required | A `@nexload-sdk/logger` logger. |
| `fetch` | global `fetch` | Fetch handed to adapters. |
| `credentialsTtlMs` | 60 s | How long opened credentials stay in memory. |
| `adapterTimeoutMs` | 15 s | Deadline for provider `request` and `verify`. |
| `eligibilityTimeoutMs` | 5 s | Deadline for a provider eligibility check while listing. |

The server never gets `ownerId` from a request body. Pass the id of the authenticated session user.

### Worker

`worker(options?)` returns `{ start(), tick(), stop() }`. Nothing is scheduled until `start()` (calling it twice, or after `stop()`, does nothing); `tick()` runs one pass on demand for tests and cron-style hosts. Each pass reconciles attempts stuck in `redirected` or `verifying` (through the adapter's `inquiry`, or `verify` when it has none) and runs queued provider tasks (`deliver`, `cancel`, `update`). A `redirected` attempt whose adapter has no `inquiry` and whose verify window has passed is marked `failed` with `VERIFY_WINDOW_MISSED` without a provider call. The window counts from the attempt's `createdAt`. For such an adapter, a `failed` or `cancelled` answer to a callback-less `verify` inside the window is recorded as retryable, because the customer may still be on the provider's page; past the window it ends the attempt. It also expires gateway attempts left `created` past `attemptTtlMs`; card-to-card attempts never expire this way.

| Option | Default | Meaning |
| --- | --- | --- |
| `intervalMs` | the smallest `reconcileAfterMs` among registered adapters, floored at 30 s | Time between passes. |
| `leaseMs` | 120 s | How long a claimed task stays this worker's. |

Run one worker per deployment. Task reports are checked against the claim time, so an overlapping worker cannot report twice. A task retries up to 5 tries. CMS sets its `runAfter` to `2^tries x 30 s` after each retry report and `claimTasks` returns only due tasks, so a backed-off task never holds a claim slot. `stop()` lets the call in flight finish and starts no further provider call in the running pass; tasks it had already claimed run again after their lease (120 s by default) ends. A late or wrong-amount success on a gateway without `cancel` (not a BNPL type) leaves the money at the provider: the host must refund it outside this system, and `onInvoicePaidLate` is the hook. Concurrent `start` calls with one idempotency key both get the redirect that was stored first; the provider payment requested by the loser is left unused. An admin retry of a `deliver` task is refused with `INVALID_TRANSITION` once the invoice's delivery is no longer `failed` (a newer deliver task owns it). An attempt unresolved 24 hours past its verify deadline logs `payment.attempt.unresolved` at error level on every pass. A stuck attempt whose method was deleted logs `payment.attempt.method_missing` (CMS), and one whose type has no adapter on the API server logs `payment.attempt.adapter_missing`; both are moved to the back of the queue so they do not block newer attempts, and both need an admin.

## Create an invoice

Call this on CMS, inside the transaction of the thing being sold:

```ts
import { money } from "@nexload-sdk/persian";
import { createInvoice } from "@nexload-sdk/payment/payload";

const invoice = await createInvoice(req, {
  ref: { type: "order", id: String(order.id) },
  owner: String(order.customer),
  amount: money(250_000, "IRT"),
  items: [{ id: "sku-1", title: "T-shirt", quantity: 1, unitPrice: money(250_000, "IRT") }],
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
});
```

`items` and `expiresAt` are optional. When items are given their sum must equal `amount`, or the call throws `ITEMS_SUM_MISMATCH`. `cancelInvoice(req, id)` cancels an open invoice and throws `INVOICE_NOT_OPEN` otherwise.

Money is always `Money` from `@nexload-sdk/persian`. A method with `adjustmentPercent` (two decimals, `-100 < x <= 100`, default `0`) changes the payable amount; the result rounds to `roundingStep`.

## API routes

The package gives you a `PaymentServer`; you mount the routes in your own framework. Authenticate the user, take `ownerId` from the session, and call:

```ts
// GET /payment/invoices/:invoiceId/methods
const { invoice, methods } = await payment.listMethods({ invoiceId, ownerId });

// POST /payment/invoices/:invoiceId/start
const result = await payment.start({
  invoiceId,
  methodId: body.methodId,
  ownerId,
  idempotencyKey: body.idempotencyKey,
  expectedPayable: methods.find((m) => m.methodId === body.methodId)!.payable,
});
// result.kind is "redirect" (gateway), "card-to-card", or "awaiting-review" (a repeated card-to-card start after submit)

// GET and POST /payment/callback/:attemptId
return payment.handleCallback(attemptId, request);

// POST /payment/card-to-card/:attemptId/submit
await payment.submitCardToCard({ attemptId, ownerId, trackingCode, payerCardLast4, paidAt, receiptId });

// POST /payment/card-to-card/:attemptId/withdraw
await payment.withdrawCardToCard({ attemptId, ownerId });
```

Route paths are yours to choose; mount the callback under the `callbackUrl` you configured, with the attempt id as the last segment. Providers return with GET or POST, so accept both.

`start` refuses with `PRICE_CHANGED` when the payable amount changed since `listMethods` (compare against `expectedPayable`), and with `IDEMPOTENCY_CONFLICT` when the same `idempotencyKey` is reused for another method. `handleCallback` returns a `303` redirect to `resultUrl` with `attemptId` and `status` query parameters, where `status` is `paid`, `failed`, `cancelled`, `pending` or `error`.

Datetimes in operation inputs use `z.iso.datetime()`: send UTC `Z` times, not offsets (`paidAt: "2026-12-12T10:00:00Z"`).

Errors thrown by these calls are `PaymentError` with a `code` (`INVOICE_NOT_OPEN`, `PRICE_CHANGED`, `AMOUNT_MISMATCH`, `REFUND_EXCEEDS_PAID` and the rest of `PaymentErrorCode`) and a Persian `messageFa`. Narrow with `isPaymentError(error)` or `error instanceof PaymentError`; both work for errors thrown by any entry point (`.`, `./payload`, `./server`), even though each entry bundles its own copy of the class.

## Web checkout

When `result.kind` is `"redirect"`, send the browser to the provider. `GET` redirects are a plain `Location`; `POST` redirects need an auto-submitting form, which `buildRedirectForm` builds:

```ts
import { buildRedirectForm } from "@nexload-sdk/payment";

if (result.kind === "redirect") {
  if (result.redirect.method === "GET") return Response.redirect(result.redirect.url, 303);

  return new Response(buildRedirectForm(result.redirect), {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
```

`buildRedirectForm` returns an empty string for `GET`. It HTML-escapes every field and submits the form with an inline script, so a strict CSP needs a nonce or hash for it.

## Card-to-card

Enable it with `cardToCard: { enabled: true }`. An admin creates a `card-to-card` method with one or more cards and an optional `reviewDeadlineHours`. `start` returns `{ kind: "card-to-card", card, payable }`; the customer pays outside the system and then submits a tracking code. An admin approves or rejects the attempt in the admin panel.

A repeated `start` with the same `idempotencyKey` returns the card again only while the attempt is `created`. After submit it returns `{ kind: "awaiting-review", attemptId, payable }` with no card details; once the attempt is rejected, withdrawn, cancelled or paid it refuses with `INVALID_TRANSITION` (the status is in `details`). Card-to-card attempts do not expire by `attemptTtlMs`, since the customer may be mid-transfer: they end only by submit, withdraw, review or invoice cancel.

There is no receipt upload route. The host uploads the receipt to its own `receiptUploadCollection` and passes the document id as `receiptId`, with `ownerId` taken from the authenticated session and never from the request body.

- Bind each uploaded receipt to the uploading session in your upload handling. An unclaimed receipt can otherwise be claimed by the first submitter.
- At submit, CMS claims the receipt (`paymentOwner`). A linked receipt is readable only by its owner and admins: a single document returns 404 to strangers and the file returns 403.
- The plugin only guards `read` on the receipt collection. Keep `update` and `delete` on it admin-only.
- A receipt linked to a rejected or withdrawn attempt stays linked and cannot be reused.
- Approval is refused if the invoice was already paid another way.

## Events

Handlers are passed as `events` on the plugin. Each receives `({ name, invoiceId, payload }, req)`.

| Event | Fires when |
| --- | --- |
| `onInvoicePaid` | An invoice becomes paid. |
| `onInvoicePaidLate` | A verified payment arrives after the invoice was no longer open. |
| `onInvoiceRefunded` | An invoice is fully refunded. |
| `onInvoicePartiallyRefunded` | An invoice is partially refunded. |
| `onInvoiceDelivered` | A delivery task succeeded. |
| `onAttemptFailed` | An attempt failed. |
| `onCardToCardSubmitted` | A customer submitted card-to-card details. |
| `onCardToCardRejected` | An admin rejected a card-to-card attempt. |
| `onCardToCardReviewOverdue` | A submitted attempt passed its method's `reviewDeadlineHours`. Once per attempt. |
| `onTaskFailed` | A provider task of any kind (`cancel`, `update`, `deliver`) failed for good; the payload carries its `kind`. An admin can retry it from the panel. |

Delivery is at-least-once, so handlers must be idempotent. A failing handler never rolls back payment state: the event stays undispatched with `lastError` (message only) and is retried by the redispatch job. An event with no registered handler is marked dispatched; adding a handler later does not replay old events.

## Delivery

For providers that settle only after the goods are delivered, report fulfilment from CMS:

```ts
import { markDelivered } from "@nexload-sdk/payment/payload";

await markDelivered(req, invoiceId, {
  deliveredAt: new Date(),
  invoiceNumber: "INV-1001",
  products: ["T-shirt"],
});
```

This queues a `deliver` task for the API worker. It throws `DELIVERY_NOT_PENDING` when the invoice is not waiting for delivery, and `TypeError` on malformed input. The invoice list in the admin panel has a "Delivery overdue" filter for paid invoices older than `overdueDeliveryMs`.

## Scheduling jobs

The plugin registers two Payload tasks. It does not schedule them; the host does, with Payload's jobs queue (for example `jobs.autoRun` or a cron that queues the task and runs the queue).

| Task slug | What it does |
| --- | --- |
| `payment-redispatch-events` | Re-dispatches events undispatched for more than 60 s, 50 per run, fewest tries first. |
| `payment-card-review-overdue` | Writes `onCardToCardReviewOverdue` once per attempt past its review deadline. |

```ts
await payload.jobs.queue({ task: "payment-redispatch-events", input: {} });
await payload.jobs.queue({ task: "payment-card-review-overdue", input: {} });
await payload.jobs.run();
```

## Custom adapter

An adapter has two parts: a descriptor that CMS can import (no network code), and an implementation that only API imports. `defineAdapter` joins them.

```ts
import { z } from "zod";
import { money } from "@nexload-sdk/persian";
import { defineAdapter, defineAdapterDescriptor } from "@nexload-sdk/payment";

// Shared by CMS (methodTypes) and API.
export const exampleDescriptor = defineAdapterDescriptor({
  type: "example",
  unit: "IRR",
  credentials: z.object({ merchant: z.string().min(1) }),
  capabilities: { inquiry: true },
  timing: { verifyDeadlineMs: 600_000, reconcileAfterMs: 60_000 },
  requiresItems: false,
});

// API only.
export const exampleAdapter = defineAdapter(exampleDescriptor, {
  async request(ctx) {
    // call the provider with ctx.fetch and ctx.signal
    return { authority: "A-1", redirect: { method: "GET", url: "https://gateway.example/pay/A-1" } };
  },
  async verify(ctx) {
    return { status: "paid", verifiedAmount: money(1000, "IRR"), refNumber: "R-1" };
  },
  async inquiry(ctx) {
    return { status: "pending" };
  },
  async parseCallback(request) {
    const url = new URL(request.url);

    return { authority: url.searchParams.get("authority") ?? undefined, outcomeHint: "unknown" };
  },
  redact: (raw) => raw,
});
```

`defineAdapter` throws when a capability flag and its method disagree. Rules for adapter authors:

- Convert to the provider's wire unit only inside the adapter. Everything else uses `Money`.
- `verify` and `inquiry` must return `verifiedAmount` on `paid` and `already-verified`. A success without it is treated as retryable, never as a mismatch.
- Return `authority` from `parseCallback` whenever the provider sends one. A callback without it skips the forgery check and triggers an early verify.
- Provider task calls (`cancel`, `update`, `deliver`) must be idempotent: a task whose report failed runs again.
- Never put personal data in `providerRef`. It is stored on the attempt, which the invoice owner can read.
- Adapter errors are logged as their `name` and `code` only, so a thrown message never reaches the log; put what an operator needs in a short upper-case `code`.
- `eligibility` runs before an attempt exists, so `attempt.id` is `""`.
- Credential schemas must be representable as JSON Schema, see [Credentials in the admin panel](#credentials-in-the-admin-panel).

Run the adapter contract suite against recorded fixtures:

```ts
import test from "node:test";
import { runAdapterContract } from "@nexload-sdk/payment/testing";

runAdapterContract(test, {
  adapter: exampleAdapter,
  credentials: { merchant: "m-1" },
  fixtures: [
    {
      name: "verify paid",
      call: "verify",
      ctx: { attempt: { id: "a1", authority: "A-1" } },
      http: [],
      expect: { status: "paid" },
    },
  ],
});
```

A call that does not settle within 5 s fails its fixture, also one with `expectError`. A `ctx.signal` of the fixture replaces the signal of the runner but does not move this limit: give it an earlier abort than 5 s.

### Refunds

An admin refunds an invoice from the admin panel. Provider refunds need the descriptor capability `cancel` for a full refund or `update` for a partial one; otherwise the call fails with `REFUND_NOT_SUPPORTED` (400). A provider partial update is also refused (`REFUND_NOT_SUPPORTED`, reason `prior-refund-without-items`) on an invoice with items if an earlier refund named no items. Retrying a failed provider refund recomputes the task from the current refunds, and fails with `REFUND_EXCEEDS_PAID` (409) if it no longer fits. A refund whose items do not add up fails with `ITEMS_SUM_MISMATCH` (400). A partial refund whose rounded adjustment share would bring the refunded total past the paid amount fails with `REFUND_EXCEEDS_PAID` (409); refund the remaining base in one closing refund instead, which takes exactly what is left.

## Entry points

| Import path | Exports | Runtime |
| --- | --- | --- |
| `@nexload-sdk/payment` | `paymentContract`, `defineAdapter`, `defineAdapterDescriptor`, `mockDescriptor`, `buildRedirectForm`, `PaymentError` and error codes, `computePayable`, refund and status helpers, `PAYMENT_SEAL_PURPOSE`, adapter types | Universal, never imports `payload` |
| `@nexload-sdk/payment/payload` | `paymentPlugin`, `createInvoice`, `cancelInvoice`, `markDelivered`, event and option types | Payload server only |
| `@nexload-sdk/payment/payload/client` | Admin components referenced by the plugin's collections, including `SealedCredentialsField` re-exported from `@nexload-sdk/seal` | Payload admin panel only |
| `@nexload-sdk/payment/server` | `createPaymentServer`, server types (including `PrivateKeyInput`) | Node, never imports `payload` |
| `@nexload-sdk/payment/server/adapters` | `mockAdapter` | Node |
| `@nexload-sdk/payment/testing` | `runAdapterContract` | Test code |

The `mock` adapter (`mockAdapter({ scenarios })`) is deterministic. Its scenarios are `paid` (default), `failed`, `cancelled`, `pending`, `timeout` and `mismatch`, keyed by attempt id.

## Runtime constraints

- CMS makes no outbound network calls. `src/payload/**` never uses `fetch`; only API talks to providers.
- `./payload/client` is for the Payload admin panel only.
- `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server`.
- SQL database adapters only, see [CMS setup](#cms-setup).

## Caveats

- Event delivery is at-least-once; handlers must be idempotent.
- Run one worker per deployment.
- Operation datetimes must be UTC `Z` times.
- Invoice `ref.id` is stored as `ref.refId`, an invoice item `id` as `itemId`, and a method `logo` is a URL text field.
- After switching the CMS public key, admins re-enter credentials so they are sealed with the new key. Keep old private keys in `sealPrivateKeys` until then.
- Opened credentials are cached in API memory for `credentialsTtlMs`; a re-sealed value is a new token, so new credentials are never served from a stale entry.

## Related packages

- [`@nexload-sdk/payload-operations`](../payload-operations/README.md): typed operations the engine uses between API and CMS.
- [`@nexload-sdk/payload-hooks`](../payload-hooks/README.md): `afterCommitPlugin` used for event dispatch.
- [`@nexload-sdk/persian`](../persian/README.md): `Money`, `money`, `convertMoney`.
- [`@nexload-sdk/logger`](../logger/README.md): logging.

## License

MIT
