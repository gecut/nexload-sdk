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
- [Gateway adapters](#gateway-adapters)
- [Custom adapter](#custom-adapter)
- [Refunds](#refunds)
- [Entry points](#entry-points)
- [Runtime constraints](#runtime-constraints)
- [Caveats](#caveats)
- [Related packages](#related-packages)
- [License](#license)

## Overview

The engine splits the work across two services:

- **CMS** (Payload) owns state: methods, invoices, attempts, verifications, refunds, tasks and events. It never talks to a provider.
- **API** (any Node server) owns provider traffic. It reaches CMS only through the `paymentContract` operations, authenticated with a service token.

Provider credentials are sealed with the API's public key by [`@nexload-sdk/seal`](../seal/README.md), so CMS and its database can never read them.

This release ships the core, the Payload plugin, the API server, the card-to-card flow, adapters for [Zibal](#zibal) and [SnappPay](#snapppay), and the `mock` adapter. For another gateway you can write your own, see [Custom adapter](#custom-adapter).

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
| `@nexload-sdk/payload-hooks` | `^4.0.0` | Optional, needed by `./payload` |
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
| `isAdmin` | yes | none | Decides who is a payment admin. When staff have a collection of their own, `(req) => defaultAdminPanelUserAccess({ req })` from `payload` lets in everyone who can use the admin panel. |
| `methodTypes` | yes | none | Adapter descriptors that admins can pick when creating a method. `card-to-card` is reserved; duplicate types throw. |
| `cardToCard` | no | `{ enabled: false }` | Enables the card-to-card method type. |
| `receiptUploadCollection` | no | none | Upload collection for card-to-card receipts. It must be in the config before `paymentPlugin` runs, or the build throws a `TypeError`. Without the option attempts have no `receipt` field. |
| `roundingStep` | no | `money(1, "IRT")` | Payable amounts round to a multiple of this. A step below one unit of the invoice counts as one unit. |
| `blockWhileVerifying` | no | `false` | Refuses a new payment with `VERIFICATION_IN_PROGRESS` while another payment of the invoice is being verified, so a customer whose result is still open is less likely to pay twice. It refuses starts, also repeated ones, and redirects only: who is at a provider with a second redirect already can still pay there, and that comes as `onInvoicePaidLate`. It ends 5 minutes after the provider's verify window. Turn it on only when API runs the same version. |
| `attemptTtlMs` | no | 30 minutes | A gateway attempt that got no redirect within this time expires. Card-to-card attempts do not expire. |
| `overdueDeliveryMs` | no | 7 days | Age after which a pending delivery is listed as overdue. |
| `connectionTest` | no | none | `{ url }`: turns on the button "Test connection", see [Connection test](#connection-test). |
| `events` | no | none | Host event handlers, see [Events](#events). |
| `schedules` | no | none | Payload schedules for the two jobs, see [Scheduling jobs](#scheduling-jobs). |
| `onSettled` | no | none | Called after each call of a payment operation, also for a refused one, with `operation`, `req`, `durationMs`, `status`, `code` and `error`. The response does not wait for it. |
| `logFailures` | no | `true` | Logs each internal failure of an operation through Payload's logger. `false` needs `onSettled`. |
| `logger` | no | `@nexload-sdk/logger` root logger | Logger, child `payment.payload`. |

The plugin adds the collections `payment-methods`, `payment-invoices`, `payment-attempts`, `payment-verifications`, `payment-refunds`, `payment-tasks` and `payment-events`, the endpoints of `paymentContract` under `/operations` of Payload's API route (`/api/operations` from outside), and admin actions for card review, refunds and task retry. It installs `afterCommitPlugin` from `@nexload-sdk/payload-hooks`; installing it twice is harmless.

### Database

SQL adapters only: Postgres in production, SQLite in tests. MongoDB is not supported, because the engine makes conditional updates.

The plugin needs transactions of the adapter, because a payment is several writes that must be stored together. SQLite has none until you turn them on:

```ts
postgresAdapter({ pool }); // transactions are on; do not set transactionOptions: false
sqliteAdapter({ client: { url }, transactionOptions: {} }); // required
```

Without them Payload does not start: the plugin throws a `TypeError` at init that names the setting to change. It does so on MongoDB too, with and without a replica set. A script that starts Payload with `disableOnInit`, as `payload migrate` does, or with `disableDBConnect`, skips this check; the functions and operations of the engine that write more than one row then refuse with the same error.

With `transactionOptions: {}` a SQLite database must be a file, or `file::memory:?cache=shared`: each transaction opens a connection of its own, and with `:memory:` that one is an empty database. SQLite has one writer at a time, so writes in parallel can fail with `SQLITE_BUSY`. Use Postgres in production.

With migrations, generate one when you first install the plugin and again after each upgrade. With `receiptUploadCollection` the plugin also adds a hidden `paymentOwner` field to that collection and a unique `receipt` relation on attempts.

**Hooks of your own.** The engine writes a move of an attempt as one database update, so collection hooks that you add to `payment-attempts` do not run when an attempt becomes `verifying`, `paid`, `failed`, `cancelled` or `expired`. Hooks on `payment-invoices`, `payment-refunds` and `payment-tasks`, and the ones on an attempt that becomes `redirected`, do run. Field hooks and versions that you add see none of these moves. Use [Events](#events) to follow a payment.

### Payment methods

An admin creates the methods in the panel. `adjustmentPercent` (two decimals, above `-100`, at most `100`, default `0`) changes the payable amount: a positive one is a fee, a negative one a discount. The result rounds to `roundingStep`.

An attempt keeps the mode (`sandbox` or `live`) that it was started in, but always uses the credentials that its method has now. So to go live, or to move to another merchant account, create a new method and disable the old one. Never switch a sandbox method that customers have used to live: a sandbox payment that is open on it still finishes in sandbox, and pays a real invoice with test money. A payment that is open on the old method can then still be verified, because a disabled method takes no new payments but still answers for its old ones. Do not delete it while payments are open.

### Credentials in the admin panel

Admins enter provider credentials on a payment method. The browser checks them against the adapter's credentials schema, seals them with `sealPublicKey` and sends only the sealed token (a JWE); CMS stores it without ever seeing the plaintext. CMS checks the token's header: algorithm, key id and purpose. The field and its hooks come from `sealedCredentialsField` of `@nexload-sdk/seal`; run `payload generate:importmap` so the admin panel finds `@nexload-sdk/payment/payload/client#SealedCredentialsField`. With no provider method types (card-to-card only) the credential fields are not added.

Writing credentials through the Local API with an object value works too: CMS then validates them with the real zod schema and seals them server-side.

A method of a provider type can be enabled only while it has credentials: enabling it, creating it enabled or changing its type is refused otherwise (`INVALID_CREDENTIALS`, reason `missing`). A copy of a method never has credentials, so duplicate it with `isEnabled: false`, or disable the source first. A refused credentials input or a refused enabling is a Payload `APIError` (422) with a Persian message for the admin and `data: { code, ... }`; the `PaymentError` is its `cause`.

For the admin panel path, the credentials schema is converted with `z.toJSONSchema(..., { io: "input" })` and rebuilt with `z.fromJSONSchema`. `.refine` and transforms do not survive that round trip, so keep credential schemas to flat primitives and enums. A schema that cannot be converted makes the plugin config build throw. Nested objects and nullable props are not editable in the panel. API parses the opened credentials with the real schema when it uses them.

### Connection test

An admin who enters credentials can check them before a customer does. The button "Test connection" is under the credentials of a method whose adapter can test: `zibal` and `snapppay`. It tests the values in the form, or the stored credentials when the form has no new ones. Nothing is saved.

CMS cannot open credentials and never talks to a provider, so it asks your API. Turn it on in both places:

```ts
// CMS: the full address of the route on your API, best an internal one.
paymentPlugin({
  // ...
  connectionTest: { url: "http://api:3000/payment/connection-test" },
});

// API: the same token that CMS has.
const payment = createPaymentServer({
  // ...
  serviceToken: process.env.PAYMENT_SERVICE_TOKEN!,
});

// POST /payment/connection-test
return payment.handleConnectionTest(request);
```

Run `payload generate:importmap` after it, for `@nexload-sdk/payment/payload/client#ConnectionTestAction`. It needs no database migration.

| Result | Meaning |
| --- | --- |
| `ok` | The provider accepted the credentials. |
| `failed` | They cannot work: the provider refused them, API cannot open them, or they are test credentials in `live` mode. |
| `unknown` | Nobody can say: no answer, a fault at the provider, or a wrong setup between CMS and API. The code tells which. |

| Code of an `unknown` result | Look at |
| --- | --- |
| `API_UNREACHABLE` | the `url`, and whether CMS can reach it |
| `API_ROUTE_MISSING` | the route: API is older, or mounts it at another path |
| `API_REFUSED_TOKEN` | `serviceToken` is not the same on both sides |
| `API_NOT_CONFIGURED` | `createPaymentServer` has no `serviceToken` |
| `METHOD_UNAVAILABLE` | the adapter is not in `adapters` on API |

- The endpoint of CMS, `POST /api/payment-methods/test-connection`, is only for `isAdmin`. The route of API accepts only the service token. For a check of your own on API, call `payment.testConnection({ type, mode, sealedCredentials })`.
- API waits at most 10 s for the provider, and CMS 15 s for API.
- **The test of `zibal` leaves one unpaid session of 10,000 IRR with the order id `connection-test` in the Zibal panel.** Zibal has no call that only checks a merchant. Nobody gets the address of that session. In return the test also checks the IP of the server and the domain of the callback.
- A result of `ok` says nothing about the callback and the verify. Make one real payment before you open the shop.

## API setup

Create the payment server and its worker once, when the process starts, not inside a request.

Install `@nexload-sdk/payload-operations` 3 in the API application. Version 2 refuses `paymentContract` with `Invalid operation leaf`, and the package manager does not warn about it, so update it together with this package.

```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { logger } from "@nexload-sdk/logger";
import { paymentContract } from "@nexload-sdk/payment";
import { createPaymentServer } from "@nexload-sdk/payment/server";
import { mockAdapter } from "@nexload-sdk/payment/server/adapters";

const cms = createOperationsClient({
  baseURL: "https://cms.example/api",
  basePath: "/operations",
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
export const paymentWorker = payment.worker();
paymentWorker.start();
```

`createPaymentServer` options:

| Option | Default | Meaning |
| --- | --- | --- |
| `cms` | required | Operations client for `paymentContract`, sending the service token. It needs no timeout plugin: `cmsTimeoutMs` ends each call. |
| `sealPrivateKeys` | required | PKCS#8 PEM private keys (`string`, or `{ pem, kid }` to pin the key id). List old keys after the new one during rotation. A token that no key matches fails with `SEAL_KEY_UNKNOWN`; any other seal failure is `SEAL_INVALID`. |
| `callbackUrl`, `resultUrl` | required | Absolute URLs. |
| `adapters` | required | Registered adapters. Registering one type twice throws. |
| `logger` | required | A `@nexload-sdk/logger` logger. |
| `serviceToken` | none | The token that CMS has, at least 32 characters. Only for `handleConnectionTest`, see [Connection test](#connection-test). |
| `fetch` | global `fetch` | Fetch handed to adapters. |
| `credentialsTtlMs` | 60 s | How long opened credentials stay in memory. |
| `adapterTimeoutMs` | 15 s | Deadline for a provider `request`, `verify`, `inquiry` or task, and for reading and parsing a callback. |
| `eligibilityTimeoutMs` | 5 s | Deadline for a provider eligibility check while listing. |
| `cmsTimeoutMs` | 10 s | Deadline for each call to CMS. A call that runs out of time throws `CMS_TIMEOUT`, and CMS may still have done it. A callback answers `pending` instead. |

A timeout must be above 0 and at most 2147483647 ms, else `createPaymentServer` throws a `RangeError`.

The server never gets `ownerId` from a request body. Pass the id of the authenticated session user.

### Idle timeout of the host

A callback can take up to `2 × adapterTimeoutMs + 3 × cmsTimeoutMs`, 60 s with the defaults, and a start up to `adapterTimeoutMs + 3 × cmsTimeoutMs`. The connection is silent in that time. Give both routes a longer idle timeout, or the browser of a customer who just paid gets a connection error in place of the result page. The payment itself is still recorded.

```ts
// Bun closes a silent connection after 10 s by default.
Bun.serve({
  fetch(request, server) {
    server.timeout(request, 65); // on the start and callback routes; `idleTimeout: 65` sets it for all
    return app.fetch(request);
  },
});
```

A reverse proxy in front of the API needs the same, for example `proxy_read_timeout` in nginx, which is 60 s by default.

### Worker

`payment.worker(options?)` returns `{ start(), tick(), stop(options?), status() }`. Run one worker per deployment. During a rollout two can overlap: each task goes to one of them, and each payment is recorded once.

`start()` schedules the passes; nothing runs before it, and a second call does nothing. `tick()` runs one pass now, for tests and for hosts that use a cron; all calls made during a pass share the next one.

| Option | Default | Meaning |
| --- | --- | --- |
| `intervalMs` | the smallest `reconcileAfterMs` among registered adapters, at least 30 s | Time between passes. A pass that got a full batch and stored a final result is followed at once. |
| `leaseMs` | `2 × (adapterTimeoutMs + cmsTimeoutMs)`, at least 120 s | How long a claimed task stays this worker's. It must be longer than `adapterTimeoutMs + cmsTimeoutMs`, with room for the claim. |
| `runPass` | none | Wraps each pass, for a host with a request context of its own. Await `pass()` once. |

A value that a timer cannot hold throws a `RangeError` when the worker is created. Each scheduled pass has a trace id of its own.

A pass does two jobs side by side:

1. **Open attempts.** The worker asks the provider through the adapter's `inquiry`, or `verify` when it has none, and records what it hears. An inquiry does not move the attempt, so a customer who is still at the provider can go on. Providers are asked side by side, up to 5 attempts each at a time. After 3 timeouts in a row the other attempts of that provider wait for a later pass, so a slow provider holds up only its own.
2. **Provider tasks** (`deliver`, `cancel`, `update`). A claim takes as many as fit in the lease: `leaseMs / (adapterTimeoutMs + cmsTimeoutMs) - 1`, at least 1 and at most 20. That is 3 with the defaults.

**How long an attempt is asked about.** Its window is `verifyDeadlineMs` of the adapter, counted from the last time the customer got the redirect, plus 5 minutes.

| Attempt | Inside the window | After it |
| --- | --- | --- |
| `redirected`, the provider answers `pending` to `inquiry` | asked each `reconcileAfterMs` | `expired`, without an event |
| `redirected`, the adapter has no `inquiry` | becomes `verifying` and is asked with `verify`; "not paid" is not final yet | `failed` with `VERIFY_WINDOW_MISSED`, without a call |
| `verifying`, or the provider gives no clear answer | asked each `reconcileAfterMs` | asked again with a delay that doubles up to 6 h, until the answer is final |
| ended, and a callback came later | – | asked until the provider says whether it was paid; a payment that is found is recorded |

A timeout or an error is an unknown outcome and never ends an attempt.

**Tasks.** A call that throws or times out is tried again after `2^tries × 30 s`, and the task fails at the fifth try. A task that the provider accepted (`pending`) is asked about for as long as the provider needs, after `2^polls × 30 s` and at most 6 h, and no error fails it. A task that was claimed 20 times without a report fails with `REPORT_MISSING`; one that the provider accepted waits 6 h and is asked about again.

Attempts that need an admin are named in one `payment.attempt.unresolved` error line per pass, once they are open 24 hours past their verify deadline. The [log events](https://gecut.github.io/nexload-sdk/packages/payment/api/) to alert on are listed in the API reference.

### Health and shutdown

`status()` returns `{ state, runningSince, lastPass }`. `lastPass.outcome` is `failure` when CMS could not be reached, and an old `runningSince` means that a pass hangs. Report it as degraded, not as "not ready": a restart of the API does not bring CMS back.

```ts
const { state, runningSince, lastPass } = paymentWorker.status();
const isHanging = runningSince !== null && Date.now() - Date.parse(runningSince) > 120_000;
const isDegraded = state !== "started" || isHanging || lastPass?.outcome === "failure";
```

On shutdown, stop the HTTP server and all workers at the same time. One after another, the waits add up.

```ts
// The container is killed 30 s after SIGTERM and 5 s go to the load balancer, so every worker gets the same 15 s, at the same time.
await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 15_000 }), paymentWorker.stop({ timeoutMs: 15_000 })]);
```

`stop({ timeoutMs, signal })` starts no further provider call and waits for the running pass, without a limit when you give none. At the limit it cuts off inquiries, which are asked again later, and logs `payment.worker.stop_timed_out`. A `verify` or a task in flight is never cut off. Tasks that were claimed and not started run again after their lease.

The whole order, with the wait for the load balancer, the limits and the CMS side, is in [Shutdown order](../../docs/architecture/SHUTDOWN.md).

## Create an invoice

Call this on CMS, inside the transaction of the thing being sold:

```ts
import { money } from "@nexload-sdk/persian";
import { createInvoice } from "@nexload-sdk/payment/payload";

const invoice = await createInvoice(req, {
  ref: { type: "order", id: String(order.id) },
  owner: order.customer, // the id as Payload gives it, or as text
  amount: money(250_000, "IRT"),
  items: [{ id: "sku-1", title: "T-shirt", quantity: 1, unitPrice: money(250_000, "IRT") }],
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
});
```

`items` and `expiresAt` are optional. When items are given their sum must equal `amount`, or the call throws `ITEMS_SUM_MISMATCH`. Give each line its own `id`: a refund names lines by it, and an invoice that repeats one cannot be refunded in part through the provider.

`cancelInvoice(req, id)` cancels an open invoice and its card-to-card attempts that were not submitted, and throws `INVOICE_NOT_OPEN` otherwise. A customer who is at a provider at that moment can still pay; that payment is recorded and comes as `onInvoicePaidLate`.

In an after-commit callback, call `cancelInvoice` and `markDelivered` with a new request (`createLocalReq({}, payload)`), not with the one of the commit: they reject with a `TransactionEndedError` when the transaction of the request has ended.

Money is always `Money` from `@nexload-sdk/persian`.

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

In the list, `adjustment.amount` is negative for a discount. `available` is `false` when no adapter is registered for the type, or when the provider's eligibility check said no, failed or timed out. `eligibility` is there when the provider said something: `title` and `description` are text for the customer, and `reason` is a code when the method is not available.

Credit methods such as [SnappPay](#snapppay) need the mobile number: pass `customer: { mobile }` to `listMethods` and to `start`, from the account of the signed-in customer. It goes to the provider only, never to CMS.

`start` refuses with `PRICE_CHANGED` when the payable amount changed since `listMethods` (compare against `expectedPayable`), and with `IDEMPOTENCY_CONFLICT` when the `idempotencyKey` was used for another method or another amount.

### Which idempotency key

| What `start` answered | Next try |
| --- | --- |
| a network error, `CMS_TIMEOUT` or another error that is no `PaymentError` | the same key: it continues, or returns the redirect that is stored |
| `INVALID_TRANSITION` with `details.status` `verifying` or `paid` | none: show the state of the payment |
| `INVALID_TRANSITION` with `details.status` `failed`, `cancelled`, `expired` or `rejected` | a new key: that attempt has ended |
| `GATEWAY_TIMEOUT`, `GATEWAY_ERROR`, `INVALID_CREDENTIALS` or another code about the provider or its setup | the same key once more: the answer is mostly `INVALID_TRANSITION` with `details.status`, and the rows above apply. When CMS could not record the failure, it asks the provider again |
| `INVALID_TRANSITION` without `details.status` | the same key once more. The same answer again means that the attempt expired before it got a redirect: a new key |
| `INVOICE_NOT_OPEN` or `INVOICE_EXPIRED` | none: this invoice takes no new payment. Read its state |
| `METHOD_UNAVAILABLE` | a new key, with another method from a new list. If the customer had a redirect with the old key, read the state of the payment first |

A refusal without `details.status` does not prove that the attempt has ended: CMS could not say so, and the customer of another start with the same key can be paying. A new key would then start a second payment.

Two starts at once with one key both get the redirect that was stored first. A repeated start of an open payment returns its redirect and starts its window again. It passes the checks of a new start first: once the invoice is paid or cancelled it is `INVOICE_NOT_OPEN`, and once it is expired `INVOICE_EXPIRED`, so nobody is sent to pay for it a second time.

### After the callback

`handleCallback` returns a `303` redirect to `resultUrl` with `attemptId` and `status`:

| `status` | Meaning |
| --- | --- |
| `paid` | Verified and recorded. With `late=1` the money arrived, but this invoice could not take it: it was cancelled, expired or paid by another attempt. Tell the customer that a refund follows. |
| `failed`, `cancelled` | The provider said so. |
| `pending` | Not known yet. The worker finds out; show "checking" and read the invoice again. |
| `error` | The callback was refused, for example because its authority is another one. Nothing changed. |

The query is only for the page that the customer sees. Anyone can change it, so read the invoice from CMS before you do something that counts.

A callback without an authority changes nothing and answers `pending`; see `callbackAuthority` in [Custom adapter](#custom-adapter). A callback body may have at most 64 KiB.

Datetimes in operation inputs use `z.iso.datetime()`: send UTC `Z` times, not offsets (`paidAt: "2026-12-12T10:00:00Z"`).

Errors thrown by these calls are `PaymentError` with a `code` (`INVOICE_NOT_OPEN`, `PRICE_CHANGED`, `CMS_TIMEOUT` and the rest of `PaymentErrorCode`) and a Persian `messageFa`. `details` is there only for what API found itself. After `CMS_TIMEOUT` of `submitCardToCard` or `withdrawCardToCard` CMS may have done it: read the attempt before you try again. Narrow with `isPaymentError(error)` or `error instanceof PaymentError`; both work for errors thrown by any entry point (`.`, `./payload`, `./server`), even though each entry bundles its own copy of the class.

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

A repeated `start` with the same `idempotencyKey` returns the card again only while the attempt is `created` and the card is still enabled; otherwise it refuses with `METHOD_UNAVAILABLE`, so nobody pays to a card that is out of use. A customer who has sent the money already can still submit with the attempt id. After submit it returns `{ kind: "awaiting-review", attemptId, payable }` with no card details; once the attempt is rejected, withdrawn, cancelled or paid it refuses with `INVALID_TRANSITION` (the status is in `details`). Card-to-card attempts do not expire by `attemptTtlMs`, since the customer may be mid-transfer: they end only by submit, withdraw, review or invoice cancel.

There is no receipt upload route. The host uploads the receipt to its own `receiptUploadCollection` and passes the document id as `receiptId`, with `ownerId` taken from the authenticated session and never from the request body.

- Bind each uploaded receipt to the uploading session in your upload handling. An unclaimed receipt can otherwise be claimed by the first submitter.
- At submit, CMS claims the receipt (`paymentOwner`). A linked receipt is readable only by its owner and admins: a single document returns 404 to strangers and the file returns 403.
- The plugin only guards `read` on the receipt collection. Keep `update` and `delete` on it admin-only.
- Payload accepts up to 20 MiB per file. Set a smaller limit for photos of receipts: `upload: { limits: { fileSize: 5_000_000 } }` in `buildConfig`.
- A receipt linked to a rejected or withdrawn attempt stays linked and cannot be reused.
- Approval is refused if the invoice was already paid another way.

**A transfer that comes too late.** When the invoice was paid another way or cancelled while the customer sent the money, `submitCardToCard` is refused with `INVALID_TRANSITION`, and the engine stores nothing of the claim. You hold money that you must give back by hand. CMS logs one `payment.card_to_card.submitted_late` warning with `attemptId`, `invoiceId` and `invoiceStatus`: alert on it. The attempt has the amount and the card that the money went to. The tracking code is not in the log, so ask the customer for it to find the transfer on the bank statement. An open attempt on an invoice that only expired is still taken, and the reviewer decides.

## Events

Handlers are passed as `events` on the plugin. Each receives `({ name, invoiceId, payload }, req)`.

| Event | Fires when | `payload` |
| --- | --- | --- |
| `onInvoicePaid` | An invoice becomes paid. | `attemptId`, `methodType`, `amount` |
| `onInvoicePaidLate` | A verified payment arrives after the invoice was no longer open. | the same, `invoiceStatus`, `cancelQueued` |
| `onInvoiceRefunded` | An invoice is fully refunded. | `refundId`, `kind`, `amount`, `refundedAmount` |
| `onInvoicePartiallyRefunded` | An invoice is partially refunded. | the same |
| `onInvoiceDelivered` | A delivery task succeeded. | `attemptId`, `deliveredAt`, `invoiceNumber` |
| `onAttemptFailed` | An attempt failed. Also once for an attempt that had ended when the provider reports a wrong amount for it. | `attemptId`, `failureCode`; with `AMOUNT_MISMATCH` also `expectedAmount`, `verifiedAmount` and `cancelQueued` |
| `onCardToCardSubmitted` | A customer submitted card-to-card details. | `attemptId`, `amount` |
| `onCardToCardRejected` | An admin rejected a card-to-card attempt. | `attemptId`, `reason` |
| `onCardToCardReviewOverdue` | A submitted attempt passed its method's `reviewDeadlineHours`. Once per attempt. | `attemptId`, `submittedAt`, `reviewDeadlineHours` |
| `onTaskFailed` | A provider task (`cancel`, `update`, `deliver`) failed for good. An admin can retry it from the panel. | `taskId`, `kind`, `attemptId`, `tries`, `error`, and `refundId` for a refund |

An attempt that nobody paid and that expires writes no event.

Delivery is at-least-once, so handlers must be idempotent. A failing handler never rolls back payment state. The event keeps its `lastError`, and the redispatch job tries it again after 1 minute, then after twice as long each time, up to an hour. It is never given up. An event with no registered handler is marked dispatched; adding a handler later does not replay old events.

Every payment admin can read `lastError`. It is the message of the error, at most 500 characters. For a failed database query it is the reason that the database gave, without the values of the query. This holds for a query through Payload and for one through the driver itself, such as `payload.db.pool.query`. An error without a message leaves its code, such as `ECONNREFUSED`, or `unknown`. The text of your own errors is stored as it is, so put no personal data and no secret in it.

Keep handlers short. The operation waits 3 s for the handler of each event and then answers without it, while the handler goes on. The redispatch job waits 30 s. A longer handler counts as a failed try there, but it goes on too, and its success still counts.

### When money must go back

`onInvoicePaidLate`, and `onAttemptFailed` with `AMOUNT_MISMATCH`, mean that the provider holds money that the invoice did not take. `cancelQueued` says who gives it back:

- `true` (an adapter with `requiresItems`, for example an installment provider): the engine asks the provider to cancel. Give nothing back yourself, unless `onTaskFailed` comes with the `kind` `cancel` for that attempt and the provider confirms that the cancel did not take effect.
- `false`: the engine does nothing. Refund it at the provider yourself.

**Before you settle by hand after `onTaskFailed`, always check at the provider.** The engine has stopped trying, but a call whose answer was lost can have worked: `REPORT_MISSING`, `GATEWAY_TIMEOUT`, `GATEWAY_ERROR` and `PENDING` say nothing about it, and `error` names only the last try. If the work was not done, retry the task in the panel or refund by hand, never both. A retry in the panel is a new request to the provider.

Two kinds of tasks end without `onTaskFailed`, because nobody needs them any more: the delivery of a purchase that the provider cancelled (`PURCHASE_CANCELLED`), and the cancel of a wrong amount once the right amount paid the attempt (`PAYMENT_CONFIRMED`). For the second, two error lines ask you to check at the provider whether the paid invoice still has its money: `payment.task.paid_attempt_cancelled` when the cancel succeeded, and `payment.task.cancel_unconfirmed` when it may have been sent and its outcome is unknown.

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

This queues a `deliver` task for the API worker. It throws `DELIVERY_NOT_PENDING` when the invoice is not waiting for delivery, also after the provider cancelled the purchase, and `TypeError` on malformed input. The invoice list in the admin panel has a "Delivery overdue" filter for paid invoices older than `overdueDeliveryMs`. An admin retry of a `deliver` task is refused with `INVALID_TRANSITION` once a newer one owns the delivery.

## Scheduling jobs

The plugin registers two Payload tasks. Both are needed: without the first one, an event whose handler failed is never tried again.

| Task slug | Export of `./payload` | What it does |
| --- | --- | --- |
| `payment-redispatch-events` | `REDISPATCH_TASK_SLUG` | Gives events that are due to their handler again, 50 per run, fewest tries first. |
| `payment-card-review-overdue` | `REVIEW_OVERDUE_TASK_SLUG` | Writes `onCardToCardReviewOverdue` once per attempt past its review deadline. |

Schedule them in the plugin and let Payload run the queue:

```ts
buildConfig({
  // ...
  jobs: { autoRun: [{ cron: "* * * * *", queue: "payments" }] },
  plugins: [
    paymentPlugin({
      // ...
      schedules: {
        redispatchEvents: [{ cron: "* * * * *", queue: "payments" }],
        reviewOverdue: [{ cron: "*/10 * * * *", queue: "payments" }],
      },
    }),
  ],
});
```

A schedule makes Payload add the global `payload-jobs-stats` and the column `meta` of `payload-jobs`, so it needs a migration. Without `schedules` the host queues the tasks itself:

```ts
import { REDISPATCH_TASK_SLUG } from "@nexload-sdk/payment/payload";

await payload.jobs.queue({ task: REDISPATCH_TASK_SLUG, input: {} });
await payload.jobs.run();
```

An external cron can call `GET /api/payload-jobs/run?queue=payments`, which also handles the schedules. By default Payload lets only users of the admin panel call it, so give your cron a secret:

```ts
const cronSecret = process.env.CRON_SECRET;

const jobs = {
  access: { run: ({ req }) => Boolean(cronSecret) && req.headers.get("authorization") === `Bearer ${cronSecret}` },
};
```

## Gateway adapters

A descriptor goes to `methodTypes` on CMS and its adapter to `adapters` on API:

```ts
// CMS
import { snapppayDescriptor, zibalDescriptor } from "@nexload-sdk/payment";

paymentPlugin({ /* ... */ methodTypes: [zibalDescriptor, snapppayDescriptor] });

// API
import { snapppayAdapter, zibalAdapter } from "@nexload-sdk/payment/server/adapters";

createPaymentServer({ /* ... */ adapters: [zibalAdapter, snapppayAdapter()], adapterTimeoutMs: 30_000 });
```

| | `zibal` | `snapppay` |
| --- | --- | --- |
| Kind | card gateway | credit purchase in installments |
| Credentials | `merchant` | `baseUrl`, `clientId`, `clientSecret`, `username`, `password` |
| Callback | GET | POST |
| Needs from you | nothing | invoice `items`, and `customer.mobile` in `listMethods` and `start` |
| Provider refund | none, refund by hand | full (`cancel`) and partial (`update`) |
| `adjustmentPercent` above 0 | allowed | refused |
| Connection test | yes | yes |

Both send amounts in IRR and convert from the unit of the invoice. Both were built from the documents of the provider and tested against a simulated one, not against the live service: make a test payment, a cancelled payment and, for SnappPay, a refund with your own account before you open the shop.

### Zibal

- The merchant `zibal` is Zibal's test merchant. It works in `sandbox` mode only; `start` refuses it in `live`.
- Register the IP of your API server and the domain of `callbackUrl` in the Zibal panel. Zibal wants an Iranian IP. Redirect the customer from a page of the registered domain, because Zibal checks the `Referer`: do not set `Referrer-Policy: no-referrer` on it.
- The order id in the panel is the attempt id. The type and the id of `ref` are in the description. `customer.mobile` is optional and lets Zibal offer the saved cards of the customer.
- A refusal of the bank ends an attempt when the customer comes back. An attempt that nobody came back from stays open for about 15 hours and not only for the verify window, because Zibal documents neither how long its page works nor what happens to money that nobody verified. It blocks no other payment. A payment that broke off at the bank (`ZIBAL_STATUS_11`) stays open up to 72 hours, the time in which banks give such money back.
- Zibal's refund API needs another token and a contract, so this adapter does not use it. Give the money back in the Zibal panel or by hand and record a manual refund.

### SnappPay

- `baseUrl` comes from the merchant portal, another one for stage and for production. It must be `https`. SnappPay gives the production access after it has reviewed a demo of your checkout.
- Register the IPs of your API servers in the portal, at most three. SnappPay does not answer other IPs, which looks like a timeout.
- **Pass `customer: { mobile }` from the account of the signed-in customer** to `listMethods` and `start`. Without it the method is not available (`eligibility.reason` is `MOBILE_REQUIRED`).
- Show `eligibility.title` and `eligibility.description` of the method in the checkout, SnappPay demands it. They are text of the provider: render them as text, never as HTML.
- An invoice needs `items`. The amount may be below their sum (a discount) and never above it, because SnappPay forbids a fee for its own method. The plugin refuses a method with a positive `adjustmentPercent`.
- SnappPay wants a category and a commission type for each item. An invoice has none, so all items get the same: `snapppayAdapter({ category: "general", commissionType: 100 })` are the defaults. Your contract says which values are right.
- The callback is a POST from another site. It carries no session cookie with `SameSite=Lax`, and a CSRF check on that route would refuse it. `handleCallback` needs neither.
- A verify is up to six calls in a row, so give `adapterTimeoutMs` 30 s and the idle timeout of the callback route 95 s, see [Idle timeout of the host](#idle-timeout-of-the-host). A payment that did not end in time is finished by the worker.
- A purchase that the invoice could not take, because it was paid another way, cancelled or expired, is cancelled at SnappPay by the engine itself, see [When money must go back](#when-money-must-go-back).
- A refund whose answer was lost stays queued until SnappPay's status says whether it was done. The log has `payment.task.pending_long` after 3 days.
- When SnappPay reports another amount than ours for a settled purchase, the engine does not record it and does not cancel it. The log has `payment.provider.amount_mismatched`: look at the purchase in the SnappPay panel.

### Other gateways

Zarinpal, Behpardakht Mellat, Digipay, TorobPay and SalamPay have no adapter yet. What is known about them is in [`docs/research/payment-gateways`](https://github.com/gecut/nexload-sdk/blob/main/docs/research/payment-gateways/README.md). For one of your own see [Custom adapter](#custom-adapter).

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
    return { status: "pending" }; // nobody has paid; `retryable` while the provider holds money
  },
  async parseCallback(request) {
    const authority = new URL(request.url).searchParams.get("authority");

    if (!authority) throw Object.assign(new Error("The callback has no authority"), { code: "AUTHORITY_MISSING" });

    return { authority, outcomeHint: "unknown" };
  },
  redact: () => ({ redacted: true }), // keep only fields that hold no secret and no personal data
});
```

`defineAdapter` throws when a capability flag and its method disagree. Rules for adapter authors:

- Convert to the provider's wire unit only inside the adapter. Everything else uses `Money`.
- `verify` and `inquiry` must return `verifiedAmount` on `paid` and `already-verified`. A success without it is treated as retryable, never as a mismatch.
- **From `inquiry`, `pending` means that nobody has paid.** Past the window it ends an attempt that nobody returned from. While the provider holds money that is not settled, or when you are not sure, answer `retryable`.
- `failed` and `cancelled` are final.
- Return `authority` from `parseCallback` whenever the provider sends one, and throw when it should be there and is not. A callback without one changes nothing. Set `callbackAuthority: "none"` on the descriptor only for a provider that never sends it: then anyone who knows an attempt id can start a verify of that attempt.
- `ctx.invoice` (`id`, and the `ref` that you gave `createInvoice`) is there only for `request`, for the order id that a provider shows in its panel.
- Provider task calls (`cancel`, `update`, `deliver`) must be idempotent: a task whose report failed runs again. After a `pending`, the next call gets that answer as `ctx.previous`: ask about that work then, instead of sending it again. Answer `pending` also when the call may have worked and nobody knows: an error counts as a try, and the fifth one ends a refund and frees its amount.
- Leave out a field that the provider did not send, and pass text as text. A field of the wrong type is left out of the record and named in `payment.provider.result_invalid`.
- Never put personal data in `providerRef`. It is stored on the attempt, which the invoice owner can read.
- Adapter errors are logged as their `name` and `code` only, so a thrown message never reaches the log; put what an operator needs in a short upper-case `code`.
- `eligibility` runs before an attempt exists, so `attempt.id` is `""`. Its `title` and `description` go to the customer, `reason` is a code.
- `testConnection` gets only `credentials`, `mode`, `callbackUrl`, `fetch`, `signal` and `logger`. Return `failed` only when the provider refused the credentials, with a Persian `message` for the admin. Everything else is `unknown`, or throw. It must not move money. Never put a value of the credentials in `message`.
- `forbidsSurcharge: true` on the descriptor makes CMS refuse a positive `adjustmentPercent` for the type.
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

Beside the fixtures the suite checks:

- Each field of a `verify` or `inquiry` answer has the type of `VerifyResult`: a reference number is text, and an absent field is left out, not `null`.
- `redact` leaves no credential value in a string or a key, also not one with line breaks.
- `expectError` matches the `code` of any `Error`, so a code of the provider can be asserted.

A call that does not settle within 5 s fails its fixture, also one with `expectError`. A `ctx.signal` of the fixture replaces the signal of the runner but does not move this limit: give it an earlier abort than 5 s.

## Refunds

An admin refunds an invoice from the admin panel.

- **Manual:** you gave the money back outside the system, and the engine records it. It works for each method type.
- **Provider:** the engine asks the provider. It needs the capability `cancel` for a full refund or `update` for a partial one, else `REFUND_NOT_SUPPORTED` (400). The invoice changes when the provider has done it.

One provider refund of an invoice runs at a time. A second one, or the retry of a failed one, is `REFUND_IN_PROGRESS` (409) until the task of the first has ended. A manual refund is still accepted, but do not give money back in the provider's own panel while a provider refund is queued. Wait until its task has ended: the queued request still sends the total from before, and the provider then sets that one.

**After a manual refund, refund the rest manually too.** A provider refund tells the provider the new total of the purchase. The engine cannot know whether the manual money left through the provider's own panel or as cash, so it does not know the total that the provider has now, and a wrong one would pay the manual part twice. So once an invoice has a manual refund, a provider refund of it, in full or in part, and the retry of a failed one are `REFUND_NOT_SUPPORTED` with the reason `prior-manual-refund`. Provider refunds first and a manual one after them work.

A partial provider refund names the lines that came back, so the invoice must have items. It is refused with `REFUND_NOT_SUPPORTED` when the invoice repeats an item id (reason `repeated-item-ids`). Refund such an invoice in full or by hand, and leave out `items`. Lines that do not add up are `ITEMS_SUM_MISMATCH` (400).

`REFUND_EXCEEDS_PAID` (409) means that the refund does not fit in what is left. This can also happen to a partial refund by the rounding of its share of the fee or discount: refund the rest in one closing refund instead, which takes exactly what is left. The retry of a failed refund is calculated again from the refunds of that moment.

The endpoint behind the panel is `POST /api/payment-invoices/:id/refund` with `{ baseAmount, reason, mode, items?, idempotencyKey? }`. A key (1 to 200 characters, else `INVALID_IDEMPOTENCY_KEY`) makes a repeat safe: the same request answers the first refund as it stands now, also when its `status` is `failed`, and records nothing. Another request with that key is `IDEMPOTENCY_CONFLICT` (409). The panel sends one key for each opened page. A refusal answers `{ code }`, and `REFUND_NOT_SUPPORTED` also the `reason` when it has one.

## Entry points

| Import path | Exports | Runtime |
| --- | --- | --- |
| `@nexload-sdk/payment` | `paymentContract`, `defineAdapter`, `defineAdapterDescriptor`, `zibalDescriptor`, `snapppayDescriptor`, `mockDescriptor`, `buildRedirectForm`, `PaymentError` and error codes, `computePayable`, refund and status helpers, `PAYMENT_SEAL_PURPOSE`, adapter types | Universal, never imports `payload` |
| `@nexload-sdk/payment/payload` | `paymentPlugin`, `createInvoice`, `cancelInvoice`, `markDelivered`, `REDISPATCH_TASK_SLUG`, `REVIEW_OVERDUE_TASK_SLUG`, event and option types | Payload server only |
| `@nexload-sdk/payment/payload/client` | Admin components referenced by the plugin's collections, including `SealedCredentialsField` re-exported from `@nexload-sdk/seal` | Payload admin panel only |
| `@nexload-sdk/payment/server` | `createPaymentServer`, server and worker types (including `PaymentWorkerStatus`, `PaymentWorkerStopOptions` and `PrivateKeyInput`) | Node, never imports `payload` |
| `@nexload-sdk/payment/server/adapters` | `zibalAdapter`, `snapppayAdapter`, `mockAdapter` | Node |
| `@nexload-sdk/payment/testing` | `runAdapterContract` | Test code |

The `mock` adapter (`mockAdapter({ scenarios })`) is deterministic. Its scenarios are `paid` (default), `failed`, `cancelled`, `pending`, `timeout` and `mismatch`, keyed by attempt id.

## Runtime constraints

- CMS never talks to a provider. Its only outbound request is the [connection test](#connection-test), to your own API, and only when `connectionTest` is set.
- `./payload/client` is for the Payload admin panel only.
- `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server`.
- SQL database adapters only, and with transactions, see [Database](#database).
- The start and callback routes of API need an idle timeout above 60 s with the defaults, see [Idle timeout of the host](#idle-timeout-of-the-host).

## Caveats

- Event delivery is at-least-once; handlers must be idempotent.
- Run one worker per deployment, and stop all workers of a process at the same time.
- CMS and API can be deployed in any order. A new `PaymentErrorCode` needs a case in an exhaustive `switch`.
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
