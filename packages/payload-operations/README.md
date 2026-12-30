# @nexload-sdk/payload-operations

**Typed custom operations for Payload CMS with shared Zod contracts, secure server endpoints, and type-safe RPC clients.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/payload-operations/) · [API reference](https://gecut.github.io/nexload-sdk/packages/payload-operations/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-operations)](https://www.npmjs.com/package/@nexload-sdk/payload-operations)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Edge | Browser | Payload 3](https://img.shields.io/badge/runtime-Node%20%7C%20Edge%20%7C%20Browser%20%7C%20Payload%203-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Observability](#observability)
- [Caveats](#caveats)
- [Migration](#migration)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/payload-operations` lets you define custom RPC-style operations once with Zod 4 schemas, mount them as Payload CMS REST endpoints on the server, and call them with full type safety from BFFs or browsers. It solves untyped custom Payload endpoints, accidental server-code leaks into client bundles, and unmodeled fields leaking in API responses. It is for Payload 3 teams building custom business actions alongside standard CRUD.

What it is not:

- Not a replacement for Payload collection CRUD (`find`, `create`, `update`, `delete`).
- Not a database transaction manager; handlers manage multi-step transactions explicitly.
- Not a retry or queue framework.

## Philosophy

- **Strict bundle boundaries:** Contracts (`./contract`), errors (`./errors`), and the standalone client (`./client`) never import `payload` or `@payloadcms/sdk`.
- **Fail-closed access control:** `createPayloadEndpoints` requires `access.default` and throws `TypeError: createPayloadEndpoints requires access.default.` at config time if omitted. The predicate receives `{ req, operation }`.
- **Codec-safe wire model:** Handlers return `z.output<output>` and the server encodes it with the output schema, dropping unknown `z.object` keys so internal fields never leak.
- **Transforms run once on the server:** Clients pre-validate and send `z.input` over JSON; the server applies defaults and transforms once.
- **Failures say what happened:** A caller gets a declared error with its data, or the real HTTP status. An undeclared error of a handler stays in the server log.

```mermaid
flowchart LR
  C["Client: pre-validate z.input"] -->|"JSON POST (<= maxBodyBytes)"| S["Server: access check + input schema"]
  S --> H["Handler: returns z.output"]
  H -->|"encode (drops unknown keys)"| W["JSON Response"]
  W -->|"decode"| R["Client: typed output or defined error"]
```

## Install

```bash
pnpm add @nexload-sdk/payload-operations payload zod
# Optional: only when using @nexload-sdk/payload-operations/cms
pnpm add @payloadcms/sdk
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Required (for `./server`) |
| `zod` | `>=4.6.0 <5.0.0` | Required |
| `@payloadcms/sdk` | `>=3.95.0 <4.0.0` | Optional (required only for `./cms`) |

## Quick start

```ts
import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations";
import { z } from "zod";

export const appOperations = defineCMSOperations({
  inventory: {
    checkStock: operation({
      input: z.object({ sku: z.string().min(1) }),
      output: z.object({ available: z.int().nonnegative(), sku: z.string() }),
      errors: {
        SKU_NOT_FOUND: { message: "Requested SKU does not exist.", status: 404 },
        OUT_OF_STOCK: { data: z.object({ available: z.int().nonnegative() }), message: "Out of stock.", status: 409 },
      },
    }),
  },
});
```

## Usage

| Value | Wire behavior |
| --- | --- |
| Input | Client pre-validates for a fast 422, then sends the original input over JSON; server parses it. |
| Output | Server encodes with the output schema; client decodes with it. |
| Defined error data | Server encodes with the `data` schema; client decodes with it. |

Codec-safe output and error schemas include plain schemas, checks and overwrites such as `z.string().trim()`, and bidirectional `z.codec()` schemas.

Schemas run synchronously. When a refinement, transform or codec of an operation returns a promise, say so with `async: true`:

```ts
import { operation } from "@nexload-sdk/payload-operations/contract";
import { z } from "zod";

export const redeemCoupon = operation({
  async: true,
  input: z.object({ code: z.string().refine(async (code) => hasValidChecksum(code)) }),
  output: z.object({ percent: z.number() }),
});
```

Without it, the call fails, and the error on the client or the log on the server says `Operation "coupons.redeem" has an asynchronous schema. Set async: true in operation().`

### Mounting server endpoints (`./server`)

```ts
import { buildConfig } from "payload";
import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";
import { appOperations } from "./operations";

const operationEndpoints = createPayloadEndpoints({
  operations: appOperations,
  basePath: "/operations", // the default
  access: {
    default: ({ req }) => Boolean(req.user),
    overrides: {
      inventory: { checkStock: () => true },
    },
  },
  handlers: {
    inventory: {
      checkStock: async ({ input, errors }) => {
        if (input.sku === "UNKNOWN") throw errors.SKU_NOT_FOUND();
        if (input.sku === "EMPTY") throw errors.OUT_OF_STOCK({ data: { available: 0 } });
        return { available: 42, sku: input.sku };
      },
    },
  },
});

export default buildConfig({
  endpoints: [...operationEndpoints],
});
```

Payload removes its API route (`/api`) before it looks for an endpoint. So `basePath` does not contain `/api`, and the `baseURL` of a client does. `basePath` must not start with the slug of a collection, because Payload then looks only at the endpoints of that collection.

The result is two Payload endpoints for the whole set, one `POST` and one `OPTIONS`, with a path such as `/operations/:operation(inventory/checkStock)`. To call an operation in a test, send a request through `handleEndpoints` from `payload`.

When `access` returns `false`, unauthenticated requests receive `401 UNAUTHORIZED` and authenticated requests receive `403 FORBIDDEN`.

### Pure RPC client (`./client`)

Zero dependency on `@payloadcms/sdk`:

```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { isDefinedError, safe } from "@nexload-sdk/payload-operations";
import { appOperations } from "./operations";

const client = createOperationsClient({
  baseURL: "https://cms.example.com/api",
  basePath: "/operations", // the same as on the server
  operations: appOperations,
});

const [error, result, isDefined] = await safe(
  client.inventory.checkStock({ sku: "ITEM-1" }),
);

if (isDefined && isDefinedError(error, "OUT_OF_STOCK")) {
  const available = error.data.available;
} else if (result) {
  // typed result
}
```

`error.code` with `isDefined` set to `false` is not an answer of the contract: a wrong URL gives `NOT_FOUND` too. Check `isDefined` or `isDefinedError` before you read a code as a business answer. [Errors of a call](https://gecut.github.io/nexload-sdk/packages/payload-operations/guides/#errors-of-a-call) lists the codes.

`baseURL` must not contain a username or password: the client is then refused at creation with a `TypeError`, because `fetch` refuses such a URL on every call and quotes it in the error. Send a token in `baseInit.headers`. A header with a value that is not valid, such as a token with a line break, fails the call with a `TypeError` that names the header and not its value.

### Cached functions of Next.js

An error loses its class, code and data when it leaves a `"use cache"` function. `toResult` turns a declared error into plain data and throws every other error, so the cache never stores a timeout or an outage. The directive needs `cacheComponents: true` in the Next.js config:

```ts
import { toResult } from "@nexload-sdk/payload-operations";

export async function getStock(sku: string) {
  "use cache";

  return toResult(client.inventory.checkStock({ sku }));
}

const stock = await getStock("ITEM-1");

if (stock.ok) {
  stock.data.available;
} else if (stock.error.code === "OUT_OF_STOCK") {
  stock.error.data.available;
}
```

### Integrated CMS client (`./cms`)

Shares transport and credentials between native `PayloadSDK` and custom operations:

```ts
import { createCMSClient } from "@nexload-sdk/payload-operations/cms";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";
import { appOperations } from "./operations";

const cms = createCMSClient({
  operations: appOperations,
  payload: {
    baseURL: "https://cms.example.com/api",
    baseInit: { credentials: "include" },
  },
  plugins: [
    timeoutPlugin({
      timeout: ({ operation }) => (operation?.name === "reports.export" ? 60_000 : 5_000),
    }),
  ],
});

const posts = await cms.payload.find({ collection: "posts" });
const stock = await cms.operations.inventory.checkStock({ sku: "ITEM-1" });
```

`timeout` is a number of milliseconds or a function of the request. It covers the whole call, the response body included.

### Bidirectional `Date` handling with `z.codec`

```ts
import { operation } from "@nexload-sdk/payload-operations/contract";
import { z } from "zod";

export const dateCodec = z.codec(z.iso.datetime(), z.date(), {
  decode: (iso) => new Date(iso),
  encode: (date) => date.toISOString(),
});

export const orderOperation = operation({
  input: z.object({ orderId: z.string() }),
  output: z.object({ createdAt: dateCodec, orderId: z.string() }),
});
```

## API

| Subpath | Key exports | Target |
| --- | --- | --- |
| `@nexload-sdk/payload-operations` | `defineCMSOperations`, `operation`, `safe`, `toResult`, `isDefinedError`, `isTimeoutError`, contract & error types | Universal |
| `@nexload-sdk/payload-operations/contract` | `defineCMSOperations`, `operation`, contract types | Universal |
| `@nexload-sdk/payload-operations/errors` | `CMSOperationError`, `isCMSOperationError`, `isDefinedError`, `safe`, `toResult`, error types | Universal |
| `@nexload-sdk/payload-operations/client` | `createOperationsClient`, `defineClientPlugin`, client transport types | Universal |
| `@nexload-sdk/payload-operations/cms` | `createCMSClient`, `createPayloadFetchAdapter`, CMS client types | Universal (requires `@payloadcms/sdk`) |
| `@nexload-sdk/payload-operations/plugins/timeout` | `timeoutPlugin`, `isTimeoutError`, `TimeoutPluginOptions` | Universal |
| `@nexload-sdk/payload-operations/server` | `createPayloadEndpoints`, `CMSOperationError`, `DEFAULT_MAX_BODY_BYTES`, server types | Node.js / Payload Server only |

## Configuration

`createPayloadEndpoints(options)` accepts:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `operations` | `CMSOperationsTree` | Required | Operations contract tree from `defineCMSOperations` |
| `handlers` | `CMSOperationHandlers` | Required | Server handler implementations matching `operations` |
| `access` | `{ default: CMSOperationAccess; overrides?: ... }` | Required (`access.default`) | Default access predicate and optional per-operation overrides |
| `basePath` | `string` | `"/operations"` | Path of the endpoints below Payload's API route |
| `maxBodyBytes` | `number \| { default?, overrides? }` | `1_048_576` (1 MiB) | Maximum request body size; larger payloads return `413 PAYLOAD_TOO_LARGE` |
| `onSettled` | `(event: CMSOperationSettledEvent) => void \| Promise<void>` | none | Called once for each call of an operation |
| `logFailures` | `boolean` | `true` | Log each `500 INTERNAL_SERVER_ERROR`; `false` needs `onSettled` |

Each limit of `maxBodyBytes` is a positive integer. `overrides` has the shape of the operations, and an operation without an override gets `default`:

```ts
maxBodyBytes: {
  default: 1_048_576,
  overrides: { returns: { create: 21_000_000 } },
},
```

The server checks `Content-Length` before buffering and counts bytes while streaming. A body must have the media type `application/json`; parameters such as `charset=utf-8` are allowed.

## Runtime and compatibility

- **Module format:** ESM-only (`type: "module"`).
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1` for `./server`.
- **Universal subpaths:** Root, `./contract`, `./errors`, `./client`, `./cms`, and `./plugins/timeout` run in Node.js, Bun, Edge, and browsers.
- **Peers:** `payload >=3.95.0 <4.0.0`, `zod >=4.6.0 <5.0.0`, optional `@payloadcms/sdk >=3.95.0 <4.0.0`.

## Observability

Unexpected failures answer `500 INTERNAL_SERVER_ERROR` with a generic body. This covers a throwing handler or access function, an error that the contract does not declare, and an output that fails its schema or that JSON cannot hold. Each one is logged once through `req.payload.logger.error` with the event `payload_operations.operation.failed`, the fields `err` (the original failure), `operation` (the operation name) and `outcome: "failure"`, and the message `Operation failed`. With `payloadLoggerPlugin()` or `nexloadPreset()` this is the `@nexload-sdk/logger` output. Expected outcomes (input validation, denied access, declared errors, and other 4xx responses) are not logged. If `req.payload.logger` is missing or throws, the response is unchanged.

`onSettled` sees every call once, refused ones included, for durations, metrics or your own log:

```ts
import { logger } from "@nexload-sdk/logger";

const log = logger.child({ module: "cms-operations" });

createPayloadEndpoints({
  operations: appOperations,
  access,
  handlers,
  logFailures: false, // this observer logs the failures
  onSettled: ({ code, durationMs, error, operation, status }) => {
    const fields = { code, durationMs, event: "cms.operation.settled", operation: operation.name, status };

    if (code === "INTERNAL_SERVER_ERROR") {
      log.error({ ...fields, err: error, outcome: "failure" }, "CMS operation failed");
    } else {
      log.info({ ...fields, outcome: code === undefined ? "success" : "failure" }, "CMS operation settled");
    }
  },
});
```

For another code than `INTERNAL_SERVER_ERROR`, `error` is the error of the response with its `data`, so log `code` and `status` and not the error. The response does not wait for the observer. An observer that fails is logged as `payload_operations.observer.failed` and changes nothing.

## Caveats

> [!WARNING]
> Unidirectional `.transform()` calls in `output` or defined-error `data` schemas cannot be encoded and cause the server to return `500 INTERNAL_SERVER_ERROR`. Use `.overwrite()` or `z.codec()` instead.

> [!CAUTION]
> Inside server handlers, `req.payload` Local API calls default to `overrideAccess: true` in Payload 3. Pass `{ overrideAccess: false, req }` explicitly when collection-level access control must be enforced for the caller.

> [!NOTE]
> `z.object` drops unrecognized keys when the server encodes it. This prevents extra properties such as password hashes or internal IDs from leaking. Use `z.looseObject(...)` or `.passthrough()` if you intentionally want extra properties preserved on the wire.

> [!IMPORTANT]
> An access function must not read the request body: do not call `req.json()` or `req.text()` in it, because the call then fails with 500. Check the input in the handler. `req.clone()` works, but it buffers the body without `maxBodyBytes`.

## Migration

### From 2.x to 3.0

- Set `async: true` on each operation with an asynchronous refinement, transform or codec.
- Update `@nexload-sdk/payload-operations`, `@nexload-sdk/payment` and `@nexload-sdk/sms` of an application together. API and CMS can deploy in any order, because the JSON on the wire is the same.
- Find an operation in tests through `handleEndpoints` from `payload`, not by the path of its endpoint.
- Declare every error that a caller must see. An undeclared `CMSOperationError` of a handler is now a logged 500.
- Check `isDefinedError` before you compare `error.code`. A failed call now has the code of its HTTP status and not always `INTERNAL_SERVER_ERROR`.
- `safe()` rejects with the errors that Next.js throws for `redirect()`, `notFound()` and a stopped prerender.

[Migrating to 3.0](https://gecut.github.io/nexload-sdk/packages/payload-operations/guides/#migrating-to-30) has each change with its code.

### From 1.x to 2.0

- Import `createCMSClient` from `@nexload-sdk/payload-operations/cms` instead of root or `./client`.
- Import `timeoutPlugin` from `@nexload-sdk/payload-operations/plugins/timeout` instead of root.
- Provide `access.default` in `createPayloadEndpoints` (omitting it now throws `TypeError`).
- Replace unidirectional `.transform()` in output/error schemas with `z.codec` or `.overwrite()`.
- Requests over 1 MiB now return `413 PAYLOAD_TOO_LARGE`; set `maxBodyBytes` if you need larger bodies.
- Clients now send the original `z.input` value; input transforms and defaults run on the server. Client pre-validation also parses the input.
- Upgrade `zod` to `>=4.1.0 <5.0.0`. `@payloadcms/sdk` is now optional unless using `./cms`.

## Related packages

- [payload-schema](../payload-schema/README.md) — Codec-safe entity schemas that compose with operation outputs
- [payload-hooks](../payload-hooks/README.md) — Collection audit logging for Payload

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-operations/skills/`:

- `payload-operations-client` — `skills/payload-operations-client/SKILL.md`
- `payload-operations-core` — `skills/payload-operations-core/SKILL.md`
- `payload-operations-server` — `skills/payload-operations-server/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
