# Overview & Quick Start

Transactional SMS for Payload CMS: typed templates, a queue and log in Payload, provider traffic and OTP in a separate API service, with Kavenegar and Melipayamak adapters.

**Topic:** overview
**Package:** `@nexload-sdk/sms` v0.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/sms/
**Package:** `@nexload-sdk/sms`

**Workspace version:** `0.2.0`

Transactional SMS: typed templates, Payload plugin (providers, queue and log), API server with worker and immediate sends, Kavenegar and Melipayamak adapters.

[npm](https://www.npmjs.com/package/@nexload-sdk/sms) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/sms)

`@nexload-sdk/sms` is split across two services. **CMS** (Payload) owns state: providers, the message queue and log, and the retry admin action; it makes no outbound network calls. **API** (any Node server) owns provider traffic: a leased worker sends queued messages and `sendNow` sends OTP immediately. API reaches CMS only through typed `smsContract` operations with a service token. Provider credentials are sealed with the API's public key by `@nexload-sdk/seal` (purpose `nexload:sms`), so CMS and its database can never read them.

Templates and their token names live in code, in one module imported by both services. One provider is active at a time; an admin switches it in the panel without a deploy.

## Entries

| Entry | Runtime | Purpose |
| --- | --- | --- |
| `@nexload-sdk/sms` | Universal, never imports `payload` | `defineSmsTemplates`, adapter definitions, descriptors, `smsContract`, `SmsError`, receptor helpers, `SMS_SEAL_PURPOSE` |
| `@nexload-sdk/sms/payload` | Payload server | `smsPlugin`, `enqueueSms`, `purgeSmsMessages` |
| `@nexload-sdk/sms/payload/client` | Payload admin panel only | Admin components the plugin's collections reference |
| `@nexload-sdk/sms/server` | Node, never imports `payload` | `createSmsServer`, server types |
| `@nexload-sdk/sms/server/adapters` | Node | `kavenegarAdapter`, `melipayamakAdapter`, `mockSmsAdapter` |
| `@nexload-sdk/sms/testing` | Test code | `runSmsAdapterContract` |

## Installation

```bash
pnpm add @nexload-sdk/sms zod
```

ESM only, Node `^22.23.5 || ^24.22.3 || >=26.13.1`. SQL database adapters only; MongoDB is not supported.

## Quick Start

### 1. Keys and tokens

Use the same X25519 pair as other nexload packages (see the [seal guide](/nexload-sdk/packages/seal/guides/)). Give CMS `NEXLOAD_SEAL_PUBLIC_KEY`, give only API `NEXLOAD_SEAL_PRIVATE_KEY`, and share `SMS_SERVICE_TOKEN` (at least 32 characters).

### 2. Templates (shared module)

```ts
import { defineSmsTemplates, kavenegarDescriptor, melipayamakDescriptor } from "@nexload-sdk/sms";

export const templates = defineSmsTemplates([kavenegarDescriptor, melipayamakDescriptor], {
  otp: {
    tokens: ["token"],
    sensitive: true,
    providers: { kavenegar: { pattern: "otp" }, melipayamak: { bodyId: 123456 } },
  },
});
```

### 3. CMS (`payload.config.ts`)

```ts
import { kavenegarDescriptor, melipayamakDescriptor } from "@nexload-sdk/sms";
import { smsPlugin } from "@nexload-sdk/sms/payload";

smsPlugin({
  sealPublicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!,
  serviceToken: process.env.SMS_SERVICE_TOKEN!,
  isAdmin: (req) => Boolean(req.user?.roles?.includes("admin")),
  providerTypes: [kavenegarDescriptor, melipayamakDescriptor],
  templates,
});
```

Run `payload generate:importmap`, then create a provider in the `sms-providers` collection, enter its credentials and activate it. A provider without credentials cannot become active.

### 4. API service

```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";
import { logger } from "@nexload-sdk/logger";
import { smsContract } from "@nexload-sdk/sms";
import { createSmsServer } from "@nexload-sdk/sms/server";
import { kavenegarAdapter, melipayamakAdapter } from "@nexload-sdk/sms/server/adapters";

const cms = createOperationsClient({
  baseURL: `${process.env.CMS_URL}/api`, // with Payload's API route
  basePath: "/operations",
  operations: smsContract,
  baseInit: { headers: { Authorization: `Bearer ${process.env.SMS_SERVICE_TOKEN}` } },
  plugins: [timeoutPlugin({ timeout: 5_000 })],
});

export const sms = createSmsServer({
  cms,
  sealPrivateKeys: [process.env.NEXLOAD_SEAL_PRIVATE_KEY!],
  adapters: [kavenegarAdapter, melipayamakAdapter],
  templates,
  logger,
});

export const worker = sms.worker();
worker.start(); // one per deployment, one object for the whole process

process.on("SIGTERM", async () => {
  await worker.stop({ timeoutMs: 15_000 }); // with an HTTP server or more workers: one `Promise.all`
  await sms.flush();
  process.exit(0);
});
```

Queue from CMS with `enqueueSms(req, { template, to, tokens })` on the request that holds the transaction, and send an OTP from API with `sms.sendNow({ template: "otp", to, tokens: { token: code } })`.

## What is sent once

* A queued message is sent **at least once**. A second SMS can arrive when the API process crashes before CMS stored the result, or when the provider accepts a send after its timeout.
* A **sensitive** message (OTP) is sent at most once for each claim. Without a report it ends as `failed` with `CLAIM_LIMIT`, although it may have been delivered.
* `enqueueSms` takes an `idempotencyKey`, so that a hook or a job that runs twice queues one message.

[Delivery](./guides/#delivery) lists the cases.

## What it does not do

* **No deletion by default:** messages stay until the host sets `retention` and calls `purgeSmsMessages`.

* **No OTP logic:** the project generates, stores and checks codes; the package only sends them.

* **No free-text, bulk or marketing SMS, inbound SMS or delivery reports.**

* **No automatic failover:** an admin switches the active provider.

* **No MongoDB:** SQL adapters only.

## Next steps

[Production Guides & Recipes](./guides/)

[API Reference & Compatibility](./api/)

[Optimization](./optimization/)

[Agent usage](./agents/)
