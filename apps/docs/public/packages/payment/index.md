# Overview & Quick Start

Payment engine for Payload CMS: invoices, verified payments, refunds, events and card-to-card, with provider traffic in a separate API service.

**Topic:** overview
**Package:** `@nexload-sdk/payment` v0.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payment/
**Package:** `@nexload-sdk/payment`

**Workspace version:** `0.2.0`

Payment engine: core contracts, Payload plugin, API server and gateway adapters.

[npm](https://www.npmjs.com/package/@nexload-sdk/payment) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/payment)

`@nexload-sdk/payment` is a payment engine split across two services. **CMS** (Payload) owns state: payment methods, invoices, attempts, verifications, refunds, tasks and events, and it never talks to a provider. **API** (any Node server) owns provider traffic and reaches CMS only through typed `paymentContract` operations, authenticated with a service token. Provider credentials are sealed with the API's public key, so CMS and its database can never read them.

This release ships the core, the Payload plugin, the API server and worker, the card-to-card flow, adapters for [Zibal](./guides/#zibal) and [SnappPay](./guides/#snapppay), and a deterministic `mock` adapter for tests. For another gateway you can write your own (see [guides](./guides/#custom-adapter)).

## Entries

| Entry | Runtime | Purpose |
| --- | --- | --- |
| `@nexload-sdk/payment` | Universal, never imports `payload` | `paymentContract`, adapter definitions, `zibalDescriptor`, `snapppayDescriptor`, `mockDescriptor`, `buildRedirectForm`, `PaymentError`, money and refund helpers, `PAYMENT_SEAL_PURPOSE` |
| `@nexload-sdk/payment/payload` | Payload server | `paymentPlugin`, `createInvoice`, `cancelInvoice`, `markDelivered`, the slugs of the two jobs |
| `@nexload-sdk/payment/payload/client` | Payload admin panel only | Admin components the plugin's collections reference |
| `@nexload-sdk/payment/server` | Node, never imports `payload` | `createPaymentServer`, server types |
| `@nexload-sdk/payment/server/adapters` | Node | `zibalAdapter`, `snapppayAdapter`, `mockAdapter` |
| `@nexload-sdk/payment/testing` | Test code | `runAdapterContract` |

## Installation

```bash
pnpm add @nexload-sdk/payment zod
```

ESM only, Node `^22.23.5 || ^24.22.3 || >=26.13.1`. SQL database adapters only (Postgres in production, SQLite in tests); MongoDB is not supported. The adapter must have transactions, or Payload does not start ([database](./guides/#database)).

## Quick Start

### 1. Keys

```bash
openssl genpkey -algorithm X25519 -out seal-private.pem
```

```bash
openssl pkey -in seal-private.pem -pubout -out seal-public.pem
```

Give CMS the public PEM as `NEXLOAD_SEAL_PUBLIC_KEY`; give only API the private PEM as `NEXLOAD_SEAL_PRIVATE_KEY`. Payment seals under the purpose `nexload:payment`, so the same pair can serve other nexload packages in the project. Both services share `PAYMENT_SERVICE_TOKEN` (at least 32 characters).

### 2. CMS (`payload.config.ts`)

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
      events: {
        onInvoicePaid: async ({ invoiceId }, req) => {
          // fulfil the order; must be idempotent
        },
      },
    }),
  ],
});
```

Create the invoice inside the transaction that creates the order:

```ts
import { money } from "@nexload-sdk/persian";
import { createInvoice } from "@nexload-sdk/payment/payload";

await createInvoice(req, { ref: { type: "order", id: String(order.id) }, owner: order.customer, amount: money(250_000, "IRT") });
```

### 3. API service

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

export const paymentWorker = payment.worker(); // one per deployment
paymentWorker.start(); // nothing runs before this
```

Mount your own routes that call `payment.listMethods`, `payment.start` and `payment.handleCallback` (GET and POST), with `ownerId` taken from the authenticated session. Give the start and callback routes an idle timeout above 60 s ([why](./guides/#idle-timeout-of-the-host)), and stop the worker with the server ([shutdown](./guides/#health-and-shutdown)).

## What it does not do

* **No HTTP routes on the API side:** you mount `listMethods`, `start`, the callback and card-to-card routes in your own framework.
* **No receipt upload route:** card-to-card receipts go to your own upload collection; bind each upload to the uploading session.
* **No jobs by itself:** the plugin registers `payment-redispatch-events` and `payment-card-review-overdue`. Set `schedules`, or queue them yourself, and run the queue.
* **No other gateways yet:** only Zibal and SnappPay ship. Write another one with `defineAdapterDescriptor` and `defineAdapter`.
* **No MongoDB:** SQL adapters only.

## Next steps

[Production Guides & Recipes](./guides/)

[API Reference & Compatibility](./api/)

[Optimization](./optimization/)

[Agent usage](./agents/)
