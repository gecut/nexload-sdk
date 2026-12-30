# @nexload-sdk/sms

**Transactional SMS for Payload CMS projects: typed templates, a Payload plugin that owns providers, queue and log, an API server with a queue worker and immediate sends (OTP), Kavenegar and Melipayamak adapters, and a `mock` adapter.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/sms)](https://www.npmjs.com/package/@nexload-sdk/sms)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)

## Table of contents

- [Overview](#overview)
- [Install](#install)
- [Entry points](#entry-points)
- [Templates](#templates)
- [CMS setup](#cms-setup)
- [API setup](#api-setup)
- [Providers](#providers)
- [Sensitive templates (OTP)](#sensitive-templates-otp)
- [Message expiry](#message-expiry)
- [Logging](#logging)
- [Security](#security)
- [Testing adapters](#testing-adapters)
- [Errors](#errors)
- [Runtime constraints](#runtime-constraints)
- [Caveats](#caveats)
- [License](#license)

## Overview

The package splits the work across two services, like [`@nexload-sdk/payment`](../payment/README.md):

- **CMS** (Payload) owns state: providers (`sms-providers`), the queue and log (`sms-messages`) and the retry admin action. It makes no outbound network calls.
- **API** (any Node server) owns provider traffic. It claims due messages through the `smsContract` operations, authenticated with a service token, opens the provider credentials in memory and sends.

Provider credentials are sealed with the API's public key by [`@nexload-sdk/seal`](../seal/README.md) (purpose `nexload:sms`), so CMS and its database can never read them.

One provider is active at a time; an admin switches it in the panel without a deploy.

## Install

```bash
pnpm add @nexload-sdk/sms zod
# CMS side
pnpm add payload
# CMS admin panel components
pnpm add @payloadcms/ui react
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `zod` | `>=4.6.0 <5.0.0` | Required |
| `payload` | `>=3.95.0 <4.0.0` | Optional, needed by `./payload` |
| `@payloadcms/ui` | `>=3.95.0 <4.0.0` | Optional, needed by `./payload/client` |
| `react` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | Optional, needed by `./payload/client` |

The package is ESM-only and needs Node `^22.23.5 || ^24.22.3 || >=26.13.1`.

## Entry points

| Import path | Exports | Runtime |
| --- | --- | --- |
| `@nexload-sdk/sms` | `defineSmsTemplates`, `checkTokens`, `redactTokens`, `defineSmsAdapterDescriptor`, `defineSmsAdapter`, `mockSmsDescriptor`, `kavenegarDescriptor`, `melipayamakDescriptor`, `smsContract`, `SmsError` and codes, `smsErrorMessagesFa`, `normalizeReceptor`, `maskReceptor`, `SMS_SEAL_PURPOSE`, `SmsRegister` and types | Universal, never imports `payload`, makes no network call |
| `@nexload-sdk/sms/payload` | `smsPlugin`, `enqueueSms`, option and result types | Payload server only |
| `@nexload-sdk/sms/payload/client` | Admin components referenced by the plugin's collections: `MessageRetryAction`, `SavedFilters`, `SealedCredentialsField` | Payload admin panel only |
| `@nexload-sdk/sms/server` | `createSmsServer`, server types | Node, never imports `payload` |
| `@nexload-sdk/sms/server/adapters` | `mockSmsAdapter`, `kavenegarAdapter`, `melipayamakAdapter`, `sanitizeKavenegarToken`, `sanitizeMelipayamakToken` | Node |
| `@nexload-sdk/sms/testing` | `runSmsAdapterContract` | Test code |

## Templates

Templates and their token names live in code, in one module that both CMS and API import. Import descriptors there, never adapter implementations.

```ts
// sms-templates.ts
import { defineSmsTemplates, kavenegarDescriptor, melipayamakDescriptor } from "@nexload-sdk/sms";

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

`defineSmsTemplates` validates every mapping against its descriptor when the module loads, so a typo fails at startup. A template without a mapping for a provider type blocks activating that type.

`enqueueSms` cannot infer the templates module from its arguments. Register it once to get typed calls:

```ts
declare module "@nexload-sdk/sms" {
  interface SmsRegister {
    templates: typeof templates;
  }
}
```

Without the registration, the input is loose (`template: string`, `tokens: Record<string, string>`). `createSmsServer` infers the type from its `templates` option, so `sendNow` is typed without it. `enqueueSms<typeof templates>(...)` also works.

Optional tokens may be left out. Every template token is stored; an absent optional token is `""`. Kavenegar leaves empty tokens out of the request; Melipayamak sends `""` in the token's position so later tokens do not shift.

## CMS setup

```ts
import { buildConfig } from "payload";
import { kavenegarDescriptor, melipayamakDescriptor } from "@nexload-sdk/sms";
import { smsPlugin } from "@nexload-sdk/sms/payload";

import { templates } from "./sms-templates";

export default buildConfig({
  // ...
  plugins: [
    smsPlugin({
      sealPublicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!,
      serviceToken: process.env.SMS_SERVICE_TOKEN!,
      isAdmin: (req) => Boolean(req.user?.roles?.includes("admin")),
      providerTypes: [kavenegarDescriptor, melipayamakDescriptor],
      templates,
    }),
  ],
});
```

| Option | Required | Default | Meaning |
| --- | --- | --- | --- |
| `sealPublicKey` | yes | none | SPKI PEM public key, the same `NEXLOAD_SEAL_PUBLIC_KEY` payment uses. Throws `TypeError` when it is not one. |
| `serviceToken` | yes | none | At least 32 characters. API sends it as `Authorization: Bearer <token>`. |
| `isAdmin` | yes | none | Decides who is an SMS admin. |
| `providerTypes` | yes | none | Descriptors offered in the panel. Duplicate types throw. |
| `templates` | yes | none | The shared templates module. |
| `retry.maxTries` | no | 3 | Tries before a message fails for good. Whole number from 1 to 20. |
| `retry.baseDelayMs` | no | 30 000 | Delay before the second try; doubles per try (30 s, 60 s). |
| `retry.maxDelayMs` | no | 600 000 | Longest wait between normal retries, so a large `maxTries` never schedules a retry days away. At least `baseDelayMs`. |
| `retry.maxHeldDelayMs` | no | 600 000 | Longest wait between held retries (a provider setup problem, see the worker). At least `baseDelayMs`. |
| `logger` | no | `@nexload-sdk/logger` root logger | Logger, child `sms.payload`. |

The plugin adds the collections `sms-providers` and `sms-messages`, the `smsContract` operations under `/api/operations` and the admin retry action `POST /api/sms-messages/:id/retry`. Run `payload generate:importmap` so the admin panel finds `@nexload-sdk/sms/payload/client#...`. Postgres hosts that use migrations generate one when first installing the plugin.

Queue a message from any hook or endpoint with the request that holds the transaction:

```ts
import { enqueueSms } from "@nexload-sdk/sms/payload";

const result = await enqueueSms(req, { template: "admin-new-order", to: "09121234567", tokens: { token: "1042" } });
// { queued: true, id } or { queued: false, reason: "invalid-receptor" }
```

`enqueueSms` writes on `req`'s transaction: when the surrounding write rolls back, the message never exists, so no SMS goes out for it. A receptor that is not an Iranian mobile number returns `{ queued: false, reason: "invalid-receptor" }`. An unknown template throws `TEMPLATE_UNKNOWN`; missing or unknown tokens throw `INVALID_TOKENS`.

## API setup

```ts
import { logger } from "@nexload-sdk/logger";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { smsContract } from "@nexload-sdk/sms";
import { createSmsServer } from "@nexload-sdk/sms/server";
import { kavenegarAdapter, melipayamakAdapter } from "@nexload-sdk/sms/server/adapters";

import { templates } from "./sms-templates";

const cms = createOperationsClient({
  baseURL: process.env.CMS_URL!,
  basePath: "/api/operations",
  operations: smsContract,
  baseInit: { headers: { Authorization: `Bearer ${process.env.SMS_SERVICE_TOKEN}` } },
});

export const sms = createSmsServer({
  cms,
  sealPrivateKeys: [process.env.NEXLOAD_SEAL_PRIVATE_KEY!],
  adapters: [kavenegarAdapter, melipayamakAdapter],
  templates,
  logger,
});

// One worker per deployment. Call `await worker.stop()` on shutdown.
export const worker = sms.worker({ intervalMs: 10_000 });
worker.start();

// OTP: send now and wait for the provider's answer.
await sms.sendNow({ template: "otp", to: "09121234567", tokens: { token: "4821" } });
```

| Option | Default | Meaning |
| --- | --- | --- |
| `cms` | required | Operations client for `smsContract`, sending the service token. |
| `sealPrivateKeys` | required | PKCS#8 PEM private keys (`string`, or `{ pem, kid }`). List old keys after the new one during rotation. |
| `adapters` | required | Registered adapters. Registering one type twice throws. |
| `templates` | required | The shared templates module; it types `sendNow`. |
| `logger` | required | A `@nexload-sdk/logger` logger, child `sms.server`. |
| `fetch` | global `fetch` | Fetch handed to adapters. |
| `credentialsTtlMs` | 60 s | How long opened credentials stay in memory. |
| `adapterTimeoutMs` | 5 s | Deadline for one provider send. |
| `providerCacheMs` | 10 s | How long `sendNow` reuses the active provider it read. Switching provider takes effect after it. |

`sms.worker(options?)` returns `{ start(), tick(), stop() }`. `start` schedules a pass every `intervalMs` (default 10 s); `tick` runs one pass now (for tests and cron-style hosts); `stop` stops scheduling and waits for the running pass. `leaseMs` defaults to 60 s and must exceed `adapterTimeoutMs`.

A pass claims up to `min(20, floor(leaseMs / (adapterTimeoutMs + 1 s)) - 1)` messages (9 with the defaults; the extra second per message is the allowance for its report), sends them one at a time and reports each result. `stop()` waits for the send in flight and starts no new provider call: messages the pass had claimed but not started stay claimed and go out again once their lease runs out. A permanent rejection (the provider's own `TEMPLATE_UNKNOWN`, invalid receptor or invalid tokens) fails the message. A thrown adapter error and a timeout are retried: they back off `baseDelayMs x 2^(tries - 1)` (never more than `maxDelayMs`) and stop after `maxTries`. A provider setup problem is held instead: `PROVIDER_ACCOUNT` (no credit, wrong API key or username), `INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`, `PROVIDER_UNMAPPED` and `TEMPLATE_NOT_DEPLOYED` (CMS queued a template this API does not know yet: a deploy-order gap, so the message waits for the API to catch up). A held retry does not spend a try (it counts in `heldTries`), backs off the same way up to `maxHeldDelayMs`, and waits until an admin fixes the setup or switches provider. The worker's pass summary counts each message by the status CMS stored. A message whose reports never reach CMS is not re-sent forever: every claim counts in `claims`, a report resets it, and a message claimed `maxTries + 5` times without a report fails with `CLAIM_LIMIT`. A provider answer that CMS refuses (for example data that cannot be serialized) is reported once more without `providerData`; a report that gets no answer (a timeout, a lost connection) is not, and an adapter `redact` that throws drops the answer instead of retrying a message the provider already accepted.

`sendNow(input)` sends immediately, records the result with `recordImmediate` and returns `{ messageId? }` (the provider's id). It throws `SmsError` when the message was not sent: `NO_ACTIVE_PROVIDER`, `TEMPLATE_UNKNOWN`, `INVALID_TOKENS`, `INVALID_RECEPTOR`, `PROVIDER_TIMEOUT`, `PROVIDER_ACCOUNT`, `PROVIDER_ERROR` or the permanent code the provider gave. A failed record call is logged and never fails the send. An immediate send is not retried.

## Providers

An admin creates providers in `sms-providers` with a type, a title, an optional `sender` line and the sealed credentials. Exactly one provider is active: activating one deactivates the others in the same transaction. Activation is refused with `PROVIDER_UNMAPPED` when some template has no mapping for the provider's type. Two concurrent activations can leave two active rows; the most recently updated one is used.

| Adapter | Credentials | Mapping per template | Notes |
| --- | --- | --- | --- |
| `kavenegar` | `apiKey` | `{ pattern }` | `verify/lookup`. A send counts as accepted only when the answer's own `return.status` is 200; a 200 with a body that is not Kavenegar's JSON is transient. Token names must be `token` (required), `token2`, `token3`, `token10`, `token20`. `token`, `token2` and `token3` lose all spaces; `token10` keeps at most 5 and `token20` at most 8 (extra words are dropped). Persian digits become ASCII, zero-width characters (ZWNJ causes Kavenegar error 431) and `_` become spaces. A value longer than 100 characters after cleaning is refused with `INVALID_TOKENS` before any request (never cut: a shortened OTP would be a wrong code), and the message fails for good. |
| `melipayamak` | `username`, `password` | `{ bodyId, args? }` | Shared-line `BaseServiceNumber` REST endpoint with an approved `bodyId`. `password` is the web service API key. Tokens are joined by `;` in `args` order (default: the template's token order); a `;` inside a token becomes `؛`. |
| `mock` | `apiKey` | `{ template }` | Records sends in memory (`outbox`), never calls the network. Scenarios per receptor: `sent`, `failed`, `throw`, `timeout`. |

Provider codes follow the official docs (Kavenegar `rest.html` error table, Melipayamak `sendbybasenumber2` and its SDKs; checked 2026-12-14):

| Provider | Account problem (held, no try spent) | Permanent (message fails) | Transient (retried) |
| --- | --- | --- | --- |
| Kavenegar | 401, 403, 407, 416, 418, 426, 429 (IP restricted, not a rate limit), 501 | 400, 406, 413, 420 (links), 422, 428, 431, 607 invalid tokens; 411 invalid receptor; 424 and 432 (template without `%token`) unknown template | 402, 409, 451 (rate limit) and any other code |
| Melipayamak | 0, 2, -1, -3, -7, -108, -109, -110 (needs the web service key), -111, 10, 12 | -10 (link in a variable), -5, 7, 17 invalid tokens; -2 (more than one number), 16, 18, 35 (telecom blacklist) invalid receptor; -4 unknown template | -6, 6, 11, 19 (hourly limit) and any other code |

Account problems and transient errors are both retried, so after an admin switches provider the pending retries go out through the new one.

## Sensitive templates (OTP)

A template with `sensitive: true` keeps its tokens out of reach:

- the `tokens` field is hidden from every Payload read (admin, REST, GraphQL, MCP) while the message is queued;
- tokens are set to `null` once the message is `sent` or `failed`;
- an immediate send stores `"[redacted]"` instead of the values;
- it expires after 10 minutes unless `ttlMs` says otherwise (see [Message expiry](#message-expiry));
- such a message cannot be retried from the admin (`INVALID_TRANSITION`), and neither can an immediate send (`sendNow`): its caller is gone, so queuing it again would send an SMS nobody waits for;
- the `tokens` field refuses `where` queries (an admin cannot probe a code one value at a time).

The package does not generate, store or check OTP codes; the project owns that and only hands the code to `sendNow`.

## Message expiry

A message that sits in the queue longer than it is worth (an OTP the user has given up on) must not be sent. A template can set `ttlMs`, a positive integer in milliseconds; `defineSmsTemplates` throws on anything else. The effective time to live is `ttlMs` when set, else 10 minutes (`600000`) for a `sensitive` template, else none.

```ts
export const templates = defineSmsTemplates([kavenegarDescriptor], {
  otp: { tokens: ["token"], sensitive: true, providers: { kavenegar: { pattern: "otp" } } }, // expires after 10 minutes
  "order-ready": { tokens: ["token"], ttlMs: 3_600_000, providers: { kavenegar: { pattern: "order-ready" } } }, // after 1 hour
});
```

- `enqueueSms` stores `expiresAt` (`now + ttl`, `null` for none) on the message. `sendNow` is unaffected: it sends at once.
- `claimMessages` fails a due message whose `expiresAt` has passed with `lastError: "EXPIRED"` instead of returning it, so it never reaches the worker. For a sensitive message the same write clears its tokens.
- A retry (held or not) whose next attempt would fall after `expiresAt` fails with `EXPIRED` right away, tokens cleared for a sensitive message.
- An admin cannot retry an expired message (`INVALID_TRANSITION`), sensitive or not: the time window is gone.
- `EXPIRED` is only stored as `lastError` and logged (`sms.message.expired`); no operation throws it. Its HTTP status in the contract is 409.
- Postgres hosts that use migrations need one for the new `expiresAt` date column (indexed) before upgrading.

## Logging

Logging goes through `@nexload-sdk/logger`; the package never writes to stdout directly. Event names are `sms.<entity>.<past_tense>`. Receptors appear only masked (`09*****4567`: the prefix and the last 4 digits). Tokens, credentials, provider payloads and error messages from adapters are never logged.

## Security

- CMS holds sealed tokens only; API holds the private keys. The seal purpose `nexload:sms` keeps a value sealed for payment from opening as SMS credentials.
- A seal failure becomes an `SmsError` without `cause`; a credentials schema failure is dropped.
- Operations require `Authorization: Bearer <serviceToken>`; others are refused and logged as `sms.service_token.rejected`.
- Provider responses are stored as `providerData` after the adapter's `redact`, which keeps status fields and ids only.

## Testing adapters

```js
import test from "node:test";

import { runSmsAdapterContract } from "@nexload-sdk/sms/testing";

import { myAdapter } from "./my-adapter.js";

runSmsAdapterContract(test, {
  adapter: myAdapter,
  credentials: { apiKey: "secret" },
  mapping: { pattern: "otp" },
  fixtures: [
    {
      name: "sent",
      http: [{ method: "POST", url: "https://sms.example/send", response: { status: 200, body: { id: "1" } } }],
      expect: { status: "sent", messageId: "1" },
    },
  ],
});
```

A send that does not settle within 5 s fails its fixture, also one with `expectError`.

The runner checks the descriptor, that the credentials and mapping schemas accept the fixtures, that `redact` leaks no credential value, and replays each fixture's recorded HTTP calls. A call that is not in the fixture fails the test. `failed` results must carry a `failureCode`; `expectError` passes only when `send` throws an `SmsError` of that code.

## Errors

`SmsError` carries `code`, `messageFa` (Persian, from `smsErrorMessagesFa`) and optional `details`. `instanceof` works across entry points. Over the operations contract, codes map to HTTP statuses:

| Code | Status |
| --- | --- |
| `INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`, `INVALID_RECEPTOR`, `INVALID_TOKENS`, `TEMPLATE_UNKNOWN` | 422 |
| `NO_ACTIVE_PROVIDER`, `PROVIDER_UNMAPPED`, `INVALID_TRANSITION`, `CLAIM_LIMIT`, `TEMPLATE_NOT_DEPLOYED`, `EXPIRED` | 409 |
| `MESSAGE_NOT_FOUND` | 404 |
| `PROVIDER_ERROR`, `PROVIDER_ACCOUNT` | 502 |
| `PROVIDER_TIMEOUT` | 504 |

## Runtime constraints

- CMS makes no outbound network calls. `src/payload/**` never uses `fetch`; only API talks to providers.
- `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server`.
- SQL database adapters only (Postgres, SQLite). MongoDB is not supported.
- Node `^22.23.5 || ^24.22.3 || >=26.13.1` for `./server`.

## Caveats

- Delivery is at-least-once. A worker whose lease ran out can send a message another worker also sends, and a message re-queued by another worker between a candidate read and its claim can go out one backoff early. A send that hits `adapterTimeoutMs` is reported as not sent, but the provider may still accept it, so a timed-out message (queued or `sendNow`) can arrive twice. A provider may receive a duplicate.
- A report from a lease that ran out is ignored; only the current lease holder's report counts.
- The log keeps the provider a message was sent through, even when an admin later switches or deletes it.
- Run one worker per deployment.
- After switching the CMS public key, admins re-enter credentials so they are sealed with the new key.
- Operation datetimes are UTC `Z` times.

## License

MIT
