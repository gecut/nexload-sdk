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
- [Idempotency key](#idempotency-key)
- [API setup](#api-setup)
- [Queue worker](#queue-worker)
- [Immediate sends](#immediate-sends)
- [Shutdown](#shutdown)
- [Delivery](#delivery)
- [Providers](#providers)
- [Sensitive templates (OTP)](#sensitive-templates-otp)
- [Message expiry](#message-expiry)
- [Retention](#retention)
- [Database migrations](#database-migrations)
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
| `@nexload-sdk/sms` | `defineSmsTemplates`, `checkTokens`, `redactTokens`, `defineSmsAdapterDescriptor`, `defineSmsAdapter`, `mockSmsDescriptor`, `kavenegarDescriptor`, `melipayamakDescriptor`, `smsContract`, `SmsError`, `isSmsError`, `isSmsErrorCode` and codes, `smsErrorMessagesFa`, `normalizeReceptor`, `maskReceptor`, `SMS_SEAL_PURPOSE`, `SmsRegister` and types | Universal, never imports `payload`, makes no network call |
| `@nexload-sdk/sms/payload` | `smsPlugin`, `enqueueSms`, `purgeSmsMessages`, option and result types | Payload server only |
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
| `retry.maxHeldDelayMs` | no | 600 000 | Longest wait between held retries (a provider setup problem, see [Queue worker](#queue-worker)). At least `baseDelayMs`. |
| `retention.sentMs`, `retention.failedMs` | no | off | How long `sent` and `failed` messages stay after their last change, for `purgeSmsMessages`. See [Retention](#retention). |
| `onSettled` | no | none | Called once for each call of an SMS operation, also for a refused one, with `{ operation, status, durationMs, code?, error?, req }`. Passed on to `createPayloadEndpoints` of `@nexload-sdk/payload-operations`. |
| `logFailures` | no | `true` | `false` keeps unexpected failures of an operation out of Payload's log. It needs `onSettled`. |
| `logger` | no | `@nexload-sdk/logger` root logger | Logger, child `sms.payload`. |

The plugin adds the collections `sms-providers` and `sms-messages`, the `smsContract` operations under `/api/operations` and the admin retry action `POST /api/sms-messages/:id/retry`. Run `payload generate:importmap` so the admin panel finds `@nexload-sdk/sms/payload/client#...`. Hosts that use migrations generate one when they install the plugin and after each upgrade, see [Database migrations](#database-migrations).

Queue a message from any hook or endpoint with the request that holds the transaction:

```ts
import { enqueueSms } from "@nexload-sdk/sms/payload";

const result = await enqueueSms(req, { template: "admin-new-order", to: "09121234567", tokens: { token: "1042" } });
// { queued: true, id } or { queued: false, reason: "invalid-receptor" }
```

`enqueueSms` writes on `req`'s transaction: when the surrounding write rolls back, the message never exists, so no SMS goes out for it. A receptor that is not an Iranian mobile number returns `{ queued: false, reason: "invalid-receptor" }`. An unknown template throws `TEMPLATE_UNKNOWN`; missing or unknown tokens throw `INVALID_TOKENS`.

## Idempotency key

A hook or a job that can run twice for one event gives a key. A second call with the same key queues nothing:

```ts
const message = { template: "admin-new-order", to: "09121234567", tokens: { token: "1042" } } as const;

await enqueueSms(req, message, { idempotencyKey: "order:1042:created" }); // { queued: true, id: "7" }
await enqueueSms(req, message, { idempotencyKey: "order:1042:created" }); // { queued: false, reason: "duplicate", id: "7" }
```

- The key has 1 to 200 characters, else `enqueueSms` throws a `TypeError`. It is unique for all templates, so put the event into it.
- `duplicate` is not an error: `id` is the message that has the key, and the transaction of `req` stays usable.
- A key is taken as long as its message exists, also when that message failed. The content of the two calls is not compared.
- A message that rolls back frees its key. On Postgres, a call waits for another open transaction that queued the same key: it returns `duplicate` when that one commits, and queues the message when it rolls back.
- The key says "queued once", not "delivered once". See [Delivery](#delivery).
- Administrators can read the key in the panel, so put no secret and no phone number in it. The package does not log it.
- With a key, the database writes the row directly: hooks that a host added to `sms-messages` do not run, and neither do Payload's field defaults and validation. A field that a host added stays empty unless the database has a default for it. When that field is required, the insert fails, which on Postgres also ends the transaction of `req`.

## API setup

Install `@nexload-sdk/payload-operations` 3 in the API application. Version 2 refuses `smsContract` with `Invalid operation leaf`, and the package manager does not warn about it, so update it together with this package.

```ts
import { logger } from "@nexload-sdk/logger";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";
import { smsContract } from "@nexload-sdk/sms";
import { createSmsServer } from "@nexload-sdk/sms/server";
import { kavenegarAdapter, melipayamakAdapter } from "@nexload-sdk/sms/server/adapters";

import { templates } from "./sms-templates";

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

// One worker per deployment, one object for the whole process.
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
| `providerCacheMs` | 10 s | How long `sendNow` reuses the active provider it read. Switching provider takes effect after it. Sends that start during a read share it. |
| `cmsTimeoutMs` | 10 s | Deadline for one call to CMS. The call is aborted and rejects with a `TimeoutError`; CMS may still have done its part. |
| `recordWaitMs` | 1 s | How long `sendNow` waits until CMS stored the record of the send. `0` does not wait, `Infinity` waits until the write ends. |

A time that a timer cannot hold (0, a negative number, `NaN`, more than 2147483647) for `adapterTimeoutMs`, `cmsTimeoutMs` or `recordWaitMs` throws a `TypeError` when the server is created; only `recordWaitMs` takes `0` and `Infinity`.

`cmsTimeoutMs` works with every client. The `timeoutPlugin` above sets a shorter limit for the client itself, and the shorter one wins. `isTimeoutError(error)` of `@nexload-sdk/payload-operations/plugins/timeout` recognizes both errors. Neither is an `SmsError`.

## Queue worker

`sms.worker({ intervalMs?, leaseMs?, runPass? })` returns:

| Member | Meaning |
| --- | --- |
| `start()` | Schedules a pass every `intervalMs` (default 10 s). |
| `tick()` | Runs one pass now, for tests and cron-style hosts. All calls during a running pass share one following pass. Does nothing after `stop()`. |
| `stop({ timeoutMs?, signal? })` | Ends the schedule and waits for the running pass, then reports once more what CMS did not take. See [Shutdown](#shutdown). |
| `status()` | `{ state, runningSince, lastPass }` for a health check. `state` is `idle`, `started`, `stopping` or `stopped`; an old `runningSince` means that the pass hangs; `lastPass` is `{ startedAt, durationMs, outcome, more }` or `null`. |

`leaseMs` (default 60 s) is how long CMS holds a claimed message for this worker. It must be more than `adapterTimeoutMs`; use several times that value. `intervalMs` and `leaseMs` are whole numbers above 0 (`TypeError`) and at most 2147483647 (`RangeError`), checked when the worker is created. `runPass(pass)` wraps every pass, for a host with a request context of its own: await `pass()` once in it. Each scheduled pass has a trace id of its own; a `tick()` inside `withLogContext` keeps the one of the caller.

Keep **one worker object for the whole process**, also when a scheduler calls `tick()`, and call `stop()` before the process ends. The results that CMS did not take live in that object. A new worker does not know them, so their messages may be sent again.

A pass runs in this order:

1. It reports the results that CMS did not take before. While CMS still refuses them, the pass ends here: nothing new is claimed whose result could be lost too. A result that failed 5 times no longer holds up new messages. At most 100 results are kept, ids and results only.
2. It claims up to `min(20, floor(leaseMs / (adapterTimeoutMs + 1 s)) - 1)` messages (9 with the defaults), in the order of `nextAttemptAt`. In the same call CMS first ends messages that expired or were lost, at most 100 for each call.
3. It sends them one at a time and reports each result. Before each send it checks the lease and the expiry. A message that has too little time left is given back to the queue, due at once and with no try spent.

After a full batch that made progress the next pass follows at once, so a backlog does not wait for the interval.

What happens to a message:

| Result | Stored as |
| --- | --- |
| Accepted | `sent` |
| Permanent rejection: the provider's own `TEMPLATE_UNKNOWN`, an invalid receptor or invalid tokens | `failed` |
| Thrown adapter error, or no answer within `adapterTimeoutMs` | `queued` again after `baseDelayMs x 2^(tries - 1)`, at most `maxDelayMs`; `failed` after `maxTries` |
| Provider setup problem: `PROVIDER_ACCOUNT` (no credit, wrong API key or username), `INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`, `PROVIDER_UNMAPPED`, `TEMPLATE_NOT_DEPLOYED` (CMS queued a template that this API does not know yet) | held: `queued` again with the same backoff up to `maxHeldDelayMs`, no try spent (it counts in `heldTries`), until an admin fixes the setup or switches provider |
| No report before the lease ran out | claimed again, and `failed` with `CLAIM_LIMIT` after `maxTries + 5` claims without a report. A **sensitive** message is `failed` with `CLAIM_LIMIT` after its first |

A provider answer that CMS refuses (for example data that cannot be serialized) is reported once more without `providerData`; a report that gets no answer (a timeout, a lost connection) is kept and repeated in the next pass. An adapter `redact` that throws drops the answer instead of retrying a message the provider already accepted.

## Immediate sends

`sendNow(input)` sends at once, records the result with `recordImmediate` and returns `{ messageId? }` (the provider's id). It throws `SmsError` when the message was not sent: `NO_ACTIVE_PROVIDER`, `TEMPLATE_UNKNOWN`, `INVALID_TOKENS`, `INVALID_RECEPTOR`, `PROVIDER_TIMEOUT`, `PROVIDER_ACCOUNT`, `PROVIDER_ERROR` or the permanent code the provider gave. When CMS does not answer the read of the active provider, it rejects with the error of that call (see `cmsTimeoutMs`), and nothing was sent. An immediate send is not retried.

The SMS is out when the record is written, so `sendNow` waits for it at most `recordWaitMs`. A slower write goes on in the background, at most 100 of them; then a call waits for its own write again. A write that fails is logged (`sms.immediate.record_failed`) and never fails the send. `await sms.flush()` waits for the writes left behind, at most `cmsTimeoutMs`, and never rejects. Code that reads the row right after `sendNow` calls `flush()` first or sets `recordWaitMs: Infinity`.

## Shutdown

Stop everything that takes work at the same time, then flush. The waits then do not add up:

```ts
// The container is killed 30 s after SIGTERM and 5 s go to the load balancer, so every worker gets the same 15 s, at the same time.
// `server` is the HTTP server, `smsWorker` and `paymentWorker` are the results of `worker()`.
await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 15_000 }), paymentWorker.stop({ timeoutMs: 15_000 })]);
await sms.flush(); // records that `sendNow` left behind; at most 5 s with the `timeoutPlugin` above
```

`stop()` starts no new provider call. It waits for the send in flight, gives the unsent messages back to the queue, one after another, and then reports once more the results that CMS did not take, until three of these reports failed. Giving back ends after three failures too, or after `leaseMs`; the other messages wait for their lease. `timeoutMs` covers all of it; without it the wait has no limit. At the limit the worker logs `sms.worker.stop_timed_out`. It logs the message ids of results that are still open as `sms.worker.reports_lost`: those messages may be sent again, unless they are sensitive.

The whole order, with the wait for the load balancer, the limits and the CMS side, is in [Shutdown order](../../docs/architecture/SHUTDOWN.md).

## Delivery

No queue can promise "exactly once" to a provider that has no idempotency key. The package makes these promises:

| Message | Promise |
| --- | --- |
| Queued, not sensitive | **At least once.** It goes out again when nobody reported it before its lease ran out. |
| Queued, sensitive | **At most once for each claim.** It goes out again only after the worker reported a failed send. Without a report it ends as `failed` with `CLAIM_LIMIT`, and its tokens are cleared. |
| `sendNow` | One provider call for each `sendNow`, never repeated by the package. |

A second SMS can still arrive in these cases:

- The API process crashes, or stops without `stop()`, after the provider accepted a message and before CMS stored the result. A message that is not sensitive goes out again after its lease.
- A send hits `adapterTimeoutMs`, but the provider accepted it. The message counts as not sent and is tried again, also a sensitive one, and also when the caller of `sendNow` tries again.
- A worker reports so late that its lease ran out, and a second worker has claimed the message in between.

While CMS is down and the API process with its one worker keeps running, nothing is sent twice: the worker keeps the results and reports them when CMS is back. When CMS handed the message out again in the meantime, the worker reports the result under the new claim and does not send it.

`CLAIM_LIMIT` on a sensitive message means "nobody knows": **it may have been delivered.** Do not count it as "not received", and let the user ask for a new code. A graceful `stop()` gives unsent messages back, so such a message is lost only when the process crashes, when the answer of a claim does not arrive, or when CMS does not take it back before the process ends (`sms.messages.release_failed`).

Only the report of the current lease holder counts. A message that another worker queued again between the read and the claim of a pass can go out one backoff early.

## Providers

An admin creates providers in `sms-providers` with a type, a title, an optional `sender` line and the sealed credentials. Exactly one provider is active: activating one deactivates the others in the same transaction.

A provider without its own credentials, or without a mapping for each template, never takes the place of the working one. These writes are refused, in the panel, over REST and in the Local API, and the active provider stays active:

| Write | Refusal |
| --- | --- |
| Activate a provider, or change the type of the active one, without credentials for it. Give `credentialsInput` in the same write or before. | 422 `INVALID_CREDENTIALS`, `reason: "missing"` |
| Activate a type that some template has no mapping for. | 409 `PROVIDER_UNMAPPED`, with the template names |
| One update call that reaches several providers and would activate one of them. | 409 `INVALID_TRANSITION`, `reason: "one-active-provider"` |
| Credentials that do not fit the type. | 422 `INVALID_CREDENTIALS`, with the paths of the wrong fields, never their values |

A copy of a provider has no credentials, so the panel offers no "Duplicate"; a host that allows it again gets an inactive copy. An active provider can be edited without typing its credentials again.

A refusal is a Payload `APIError` with a Persian message for the admin and `data: { code, ... }`. The `SmsError` is its `cause`:

```ts
try {
  await payload.update({ collection: "sms-providers", id, data: { isActive: true } });
} catch (error) {
  if (error instanceof Error && isSmsError(error.cause)) return error.cause.code;
  throw error;
}
```

Two separate requests that activate two providers at the same moment can leave two active rows on Postgres; the most recently updated one is used. On SQLite without adapter transactions they can leave none, so check the list afterwards.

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

- the `tokens` field is hidden from every Payload read (admin, REST, GraphQL, MCP) while the message is queued, whatever `select` asks for. Only a message that says `sensitive: false` shows its tokens, so an answer with `select` also holds `sensitive`, and `select: { sensitive: false }` hides the tokens of every message;
- tokens are set to `null` once the message is `sent` or `failed`, before anything else of that write can fail;
- it is not sent again after a lost report, see [Delivery](#delivery);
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
- `claimMessages` fails a message whose `expiresAt` has passed with `lastError: "EXPIRED"` instead of returning it, also when no provider is active. For a sensitive message its tokens are cleared.
- The worker checks the expiry again before each send. CMS tells it how long a message is still worth sending, not until when, so the clocks of the two services may differ.
- **Expiry needs a worker that polls.** Nothing else ends a message: without a worker it stays `queued`, with its tokens.
- A retry (held or not) whose next attempt would fall after `expiresAt` fails with `EXPIRED` right away, tokens cleared for a sensitive message.
- An admin cannot retry an expired message (`INVALID_TRANSITION`), sensitive or not: the time window is gone.
- `EXPIRED` is only stored as `lastError` and logged (`sms.message.expired`); no operation throws it. Its HTTP status in the contract is 409.

## Retention

Messages are kept until somebody deletes them: **retention is off by default**, and the package never deletes a row by itself. Set how long finished messages stay, and call `purgeSmsMessages` from a job of the host:

```ts
import type { TaskConfig } from "payload";
import { purgeSmsMessages } from "@nexload-sdk/sms/payload";

// smsPlugin({ ..., retention: { sentMs: 30 * 86_400_000, failedMs: 90 * 86_400_000 } })

export const purgeSms: TaskConfig = {
  slug: "purge-sms",
  schedule: [{ cron: "20 3 * * *", queue: "nightly" }],
  handler: async ({ req }) => {
    let result;

    do result = await purgeSmsMessages(req);
    while (result.more);

    return { output: {} };
  },
};
```

- Only `sent` and `failed` messages go, counted from their last change (`updatedAt`), the oldest first. A status without a time is kept. A `retention` without any time, or with a time that is not a whole number above 0, throws when the plugin is created.
- `purgeSmsMessages(req, { batchSize?, maxBatches? })` deletes at most `batchSize` rows with one statement (default 500, at most 5000) and runs at most `maxBatches` of them (default 20). It returns `{ deleted, more }`; `more` says that old messages are left. Without the `retention` option it throws a `TypeError`.
- Call it outside a transaction. Each batch is then stored on its own.
- A deleted message frees its idempotency key. Keep at least the time in which the same key can come again.
- A host that counts rows of `sms-messages`, for example for a daily limit, keeps at least the window of that count.
- Collection hooks do not run. A relationship of the host to a deleted message becomes empty. When that field is required, the database refuses the delete and the call throws. Batches before it stay deleted, but their count is lost. Until that host row is gone, every call throws and no newer message is deleted.

## Database migrations

Payload generates the statements (`payload migrate:create`); this list says what to expect.

| Migration | Change | Existing rows |
| --- | --- | --- |
| Install | The tables of `sms-providers` and `sms-messages`, and `payload_locked_documents_rels.sms_providers_id`. | None. |
| Upgrade from 0.1.0 | `sms_messages.idempotency_key`, nullable, with a unique index. `payload_locked_documents_rels.sms_messages_id` goes away with its index and foreign key. | `null`: no key. The locks of open messages are lost, which changes nothing. |

`template` is a text column, so a new template needs no migration. A new provider type does: `type` of `sms-providers` is an enum on Postgres.

**Upgrade from 0.1.0.** `payload migrate:create` writes both changes into one migration. Do not run it as it is while an old CMS process runs: the old code reads the lock column, and without it a save in its panel fails for the documents of every collection. Choose one way:

- **Stop the old CMS**, run the generated migration unchanged, start the new CMS.
- **Without a stop**, split the migration in two:
  1. Take the statements for `sms_messages_id`, its index and its foreign key out of `up` and `down` of the generated migration. Run what is left, then deploy the new CMS. The new code works while the old column is still there.
  2. When no old CMS process runs any more, create an empty migration (`payload migrate:create drop_sms_lock`; confirm the question about a blank file). Put these statements into its `up` and `down` and run it. Do not add this file earlier: `payload migrate` and `prodMigrations` run every migration that is still open.

On Postgres, with the default schema, the two parts of `up` are:

```sql
-- first migration, before the new CMS code starts
ALTER TABLE "sms_messages" ADD COLUMN "idempotency_key" varchar;
CREATE UNIQUE INDEX "sms_messages_idempotency_key_idx" ON "sms_messages" USING btree ("idempotency_key");

-- second migration, when no old CMS process runs any more
ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_sms_messages_fk";
DROP INDEX "payload_locked_documents_rels_sms_messages_id_idx";
ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "sms_messages_id";
```

After the rollout run these once. Nothing breaks without them:

```sql
-- the claim query then leaves out the messages that 0.1.0 finished
UPDATE sms_messages SET next_attempt_at = NULL WHERE status IN ('sent', 'failed');
-- a process that 0.1.0 lost between two writes can have left the tokens of a sensitive message
UPDATE sms_messages SET tokens = NULL WHERE sensitive = true AND mode = 'queued' AND status IN ('sent', 'failed');
```

## Logging

Logging goes through `@nexload-sdk/logger`; the package never writes to stdout directly. Event names are `sms.<entity>.<past_tense>`. Receptors appear only masked (`09*****4567`: the prefix and the last 4 digits). Tokens, credentials, idempotency keys, provider payloads and error messages from adapters are never logged.

API, child `sms.server`:

| Event | Level | Meaning |
| --- | --- | --- |
| `sms.worker.started`, `sms.worker.stopped` | `info` | Start and end of the schedule. |
| `sms.messages.completed` | `info`; `debug` when nothing was claimed; `warn` when messages were given back because the lease was too short | One line for each pass: `claimed`, `sent`, `failed`, `retry`, `skipped`, `durationMs`, `outcome`. It counts what CMS stored. |
| `sms.messages.failed` | `error` | The pass failed, for example because CMS did not answer the claim. |
| `sms.message.report_failed` | `error` | CMS did not take a result. The worker keeps it. |
| `sms.report.repeat_failed` | `warn` | Kept results still fail; `pending` says how many. |
| `sms.report.dropped` | `error` | More than 100 results were kept; the message of the oldest may be sent again. |
| `sms.worker.reports_lost` | `error` | The worker stopped with results that CMS did not take. `messageIds` may be sent again. |
| `sms.messages.release_failed` | `warn` | CMS did not take unsent messages back; `messageIds` names all that wait for their lease. A sensitive one then ends as `CLAIM_LIMIT`. |
| `sms.message.report_retried` | `warn` | CMS refused the provider data; the result is reported without it. |
| `sms.message.report_gone` | `debug` | The message was deleted before its report. |
| `sms.worker.pass_slow` | `warn` | A pass runs longer than `leaseMs`. |
| `sms.worker.pass_failed` | `error` | `runPass` of the host threw. |
| `sms.worker.stop_timed_out` | `warn` | `stop()` gave up waiting for the pass. |
| `sms.immediate.record_failed` | `error` | The record of a `sendNow` is missing. The SMS itself is not affected. |
| `sms.provider.sent` | `debug` | The provider accepted a message. |
| `sms.provider.refused`, `sms.provider.send_failed`, `sms.provider.redact_failed` | `warn` | A permanent rejection, a failed send that is retried, an answer that is not stored. |
| `sms.delivery.crashed` | `error` | An unexpected error while a message was sent. |
| `sms.mock.recorded` | `debug` | The mock adapter recorded a message. |

CMS, child `sms.payload`:

| Event | Level | Meaning |
| --- | --- | --- |
| `sms.message.queued`, `sms.message.duplicate_skipped`, `sms.message.receptor_rejected` | `debug` | What `enqueueSms` did. |
| `sms.message.sent` | `info` | A result was stored. |
| `sms.message.failed` | `warn` | The message failed for good; `code` says why. |
| `sms.message.held` | `warn` | The provider setup needs an admin. |
| `sms.message.retry_scheduled`, `sms.message.released`, `sms.message.report_ignored` | `debug` | Queued for another try, given back unsent, or reported under an old lease. |
| `sms.message.expired`, `sms.message.claim_limit_reached` | `warn` | The message ended without a send in time, or without a report. |
| `sms.messages.end_failed` | `error` | Messages could not be ended, for example because a hook of the host threw. |
| `sms.messages.purged` | `info`; `debug` when nothing was deleted | `deleted`, `more`, `durationMs`. |
| `sms.message.retried` | `info` | An admin queued a failed message again. |
| `sms.message.retry_refused`, `sms.message.retry_forbidden` | `warn` | An admin retry was refused, or the caller is no SMS admin. |
| `sms.provider.activated` | `info` | Another provider became active. |
| `sms.service_token.rejected` | `warn` | An operation was called with a missing or wrong service token. |

Payload logs a refused provider write itself, at `error`. `loggingLevels: { APIError: "info" }` in the Payload config lowers it, for every `APIError`.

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

`SmsError` carries `code`, `messageFa` (Persian, from `smsErrorMessagesFa`) and optional `details`. `isSmsError(error)` and `error instanceof SmsError` also hold for an error of a second installed copy of this version or later. `instanceof` a subclass of your own holds only for errors of that subclass. A call to CMS that failed or took too long is not an `SmsError`. Over the operations contract, codes map to HTTP statuses:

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

- The log keeps the provider a message was sent through, even when an admin later switches or deletes it.
- Run one worker per deployment. A second one is safe, because claims are leased, but it does not make the queue faster than the provider.
- Delivery is at least once for most messages. Read [Delivery](#delivery) before you rely on it.
- After switching the CMS public key, admins re-enter credentials so they are sealed with the new key.
- CMS and API may run different versions of this package during a deploy: contract changes are additive.
- Operation datetimes are UTC `Z` times.

## License

MIT
