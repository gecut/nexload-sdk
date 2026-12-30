---
name: payload-operations-client
description: "Use for @nexload-sdk/payload-operations clients: createOperationsClient (./client), createCMSClient (./cms), operation calls, base URL and paths, headers, transport plugins, timeoutPlugin (./plugins/timeout), response decoding, HTTP status and error codes of failed calls, and browser-safe client packaging."
metadata:
  package: "@nexload-sdk/payload-operations"
  audience: consumer
---

# Payload Operations Client

## Purpose

Expose a typed operation tree through a lightweight RPC client (`createOperationsClient`) or combined with the native Payload SDK (`createCMSClient`) using a shared transport pipeline and bidirectional codecs.

## Trigger boundary

- Use for `createOperationsClient` (from `@nexload-sdk/payload-operations/client`), `createCMSClient` (from `@nexload-sdk/payload-operations/cms`), `cms.payload`, `cms.operations`, call options, transport/plugins, headers, URLs, `timeoutPlugin` (from `@nexload-sdk/payload-operations/plugins/timeout`), response decoding, and the status and code of failed calls.
- Use `payload-operations-core` for contract/error model changes and `payload-operations-server` for endpoints/access.
- Do not use for generic fetch wrappers, Payload server handlers, auth token parsing, retry, cache, batching, or SDK internals.

## Source of truth

Prefer installed client/plugin exports and declarations:
- `@nexload-sdk/payload-operations/client`: `createOperationsClient`, `defineClientPlugin`, transport types (pure universal client; zero dependency on `@payloadcms/sdk`).
- `@nexload-sdk/payload-operations/cms`: `createCMSClient`, `createPayloadFetchAdapter`, CMS client types (requires optional peer `@payloadcms/sdk`).
- `@nexload-sdk/payload-operations/plugins/timeout`: `timeoutPlugin`, `isTimeoutError`, `TimeoutPluginOptions`.
- `@nexload-sdk/payload-operations/errors`: `safe`, `toResult`, `isDefinedError`, `CMSOperationError`.

In this repository, inspect client, transport, timeout, errors, package exports, and built artifacts. Treat the Payload SDK only through its public constructor and methods.

## Required inspection

Inspect the operation contract, client options, base URL/base path, base and call `RequestInit`, plugin order, custom fetch, abort signals, expected response schemas, and exact peer versions (`zod >=4.6.0 <5.0.0`).

## Decision flow

1. Determine whether the client needs the native Payload SDK:
   - Custom operations only: use `createOperationsClient` from `@nexload-sdk/payload-operations/client` (zero `@payloadcms/sdk` dependency).
   - Custom operations + Payload SDK: use `createCMSClient` from `@nexload-sdk/payload-operations/cms` (requires `@payloadcms/sdk`).
2. Build the client with the shared contract, a `baseURL` that ends with Payload's API route (`https://cms.example.com/api`), and the `basePath` of the server (`/operations` by default, never with `/api`).
3. Compose named plugins with explicit request-source handling. Use `timeoutPlugin({ timeout })` from `@nexload-sdk/payload-operations/plugins/timeout`, with milliseconds or a function of the request.
4. Client pre-validates caller input, then transmits the original `z.input` value as JSON; defaults and transforms run on the server.
5. Client decodes JSON responses with the output schema to `z.output<output>`.
6. Handle declared errors with `safe()` or `isDefinedError()`. In a `"use cache"` function return `toResult(call)`.

## Implementation workflow

1. For pure RPC operations:
```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";

const client = createOperationsClient({
  baseURL: "https://cms.example.com/api",
  basePath: "/operations",
  operations,
  plugins: [timeoutPlugin({ timeout: 5000 })],
});
```
2. For integrated Payload SDK:
```ts
import { createCMSClient } from "@nexload-sdk/payload-operations/cms";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";

const cms = createCMSClient<Config, typeof operations>({
  operations,
  basePath: "/operations",
  payload: { baseURL: "https://cms.example.com/api" },
  plugins: [timeoutPlugin({ timeout: 5000 })],
});
```
3. Call operations from the materialized `client` or `cms.operations` tree.
4. Use `safe()` for declared-error result flow.
5. Change transport behavior through `defineClientPlugin`, not SDK internals.
6. Run typecheck, lint, build, subpath import, and consumer smoke checks.

## Invariants

- Pure client entry `./client` exports `createOperationsClient` with zero runtime dependency on `@payloadcms/sdk` or `payload`.
- `./cms` exports `createCMSClient`; `@payloadcms/sdk` is an optional peer dependency.
- `timeoutPlugin` is exported from `@nexload-sdk/payload-operations/plugins/timeout` and takes `{ timeout }`: milliseconds, at most `2_147_483_647`, or a function `(request) => number`. The time covers the body too.
- `cms.payload` is the actual `PayloadSDK` instance, not a proxy.
- Plugin one is outermost; plugin names are unique.
- Requests identify `source` as `payload` or `operation`. Operation requests have `onSettled(callback)`, which runs once when the call has ended, its body included.
- Operation method and body override caller options; caller headers override base headers.
- Input validation: client pre-validates (fails with 422 before network), checks JSON serializability (400 if fails), then transmits the original input value (`z.input`). The client-side parse result is discarded; server runs defaults and transforms.
- Response decoding: client decodes response JSON with the output schema and defined error data with its `data` schema, synchronously unless the operation has `async: true`.
- A failed call has the code and status of the declared error, or the real HTTP status with the matching code and `defined: false`.
- A caller's abort rejects with the caller's own reason, also while the body loads.

## Security and edge cases

Reject empty base URLs and query/hash-bearing base URLs. Do not log bodies, credentials, or error causes in generic plugins. Non-JSON success and invalid output become `INTERNAL_SERVER_ERROR`; forged envelopes and mismatched statuses keep only the HTTP status. Never read a code with `defined: false` as a business answer: a wrong URL gives `NOT_FOUND` too. Preserve caller cancellation and native SDK errors.

## Verification

Use a recording transport or custom fetch to inspect URL, source, metadata, headers, body, signal, and plugin order. Verify invalid input makes no request, client sends original input, response decoding reconstructs `Date` instances, and root/client artifacts do not load Payload server runtime or `@payloadcms/sdk`.

## Reference routing

- Read [client construction](references/client-construction.md) for createOperationsClient vs createCMSClient, generics, facade, and paths.
- Read [transport pipeline](references/transport-pipeline.md) for timeoutPlugin, plugins, `onSettled`, headers, and signals.
- Read [response handling](references/response-handling.md) for input transmission, decoding, the status table, and when a declared error is accepted.

## Handoff requirements

Report client options changed, client entry used (`./client` vs `./cms`), URL/path assumptions, plugin order, header precedence, abort/timeout behavior, response cases checked, exact versions and commands run, and any native SDK behavior left untouched.
