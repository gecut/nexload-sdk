---
name: payload-operations-server
description: "Use for @nexload-sdk/payload-operations on Payload: createPayloadEndpoints, complete handler trees, required access.default, maxBodyBytes limits per operation, onSettled observer, request parsing, CORS and OPTIONS, declared errors, output encoding, request-scoped Local API use, and server-safe failures."
metadata:
  package: "@nexload-sdk/payload-operations"
  audience: consumer
---

# Payload Operations Server

## Purpose

Mount a shared operation contract as Payload endpoints with exact handler coverage, required default access, body size limits, validated boundaries, CORS, and leak-resistant encoded responses.

## Trigger boundary

- Use for `createPayloadEndpoints`, handlers, required `access.default` and optional `overrides`, `maxBodyBytes` (413 limits), `onSettled` and `logFailures`, POST/OPTIONS routes, CORS, request parsing, Local API, output encoding, and server failures.
- Use `payload-operations-core` for contract/error typing and `payload-operations-client` for transport/timeout.
- Do not use for generic Payload collections, JWT/cookie parsing, client plugins, transaction abstraction, or custom HTTP verbs.

## Source of truth

Prefer installed server exports and declarations plus the exact Payload endpoint types. Exported from `@nexload-sdk/payload-operations/server`: `createPayloadEndpoints`, `CMSOperationError`, `DEFAULT_MAX_BODY_BYTES`, server types. In this repository, inspect server source, contract/error boundaries, package peers, Payload config integration, and built server declarations.

## Required inspection

Inspect the operation tree, complete handler tree, required `access.default` and optional `overrides` tree, `maxBodyBytes`, base path, Payload config endpoints, `req.user`, handler Local API calls, output/error schemas, CORS settings, and exact Payload version.

## Decision flow

1. Confirm client and server share the same frozen contract and base path. `basePath` (default `/operations`) holds neither Payload's API route nor a leading collection slug; the client's `baseURL` ends with the API route.
2. Require one handler for every operation and no extra leaves.
3. Configure required `access.default`; add explicit public overrides where needed.
4. Keep request authentication and transaction context owned by Payload.
5. Handler returns `z.output<output>`; server encodes responses and error data with their schemas, synchronously unless the operation has `async: true`.
6. Enforce `maxBodyBytes` (default 1 MiB), with `overrides` for single operations; oversized requests return 413 `PAYLOAD_TOO_LARGE`.
7. Use `onSettled` for durations and outcomes, not a wrapper around the handler tree.

## Implementation workflow

1. Call `createPayloadEndpoints({ operations, handlers, access, basePath, maxBodyBytes, onSettled, logFailures })`.
2. Ensure `access.default` is provided (throws `TypeError` at config time if missing).
3. Spread the two returned endpoints into Payload config. In tests send requests through `handleEndpoints` from `payload`; do not look for an endpoint by the path of an operation.
4. Implement handlers returning `z.output<output>` with parsed `input`, `req`, metadata, and generated `errors`.
5. Use `req.payload` and pass `{ overrideAccess: false, req }` when caller-scoped collection access control is required.
6. Manage database transactions explicitly when multi-step atomicity is needed.
7. Run package checks, Payload config typecheck, route smoke, CORS checks, docs, and Skills validation.

## Invariants

- Handler trees are complete and exact; access trees are partial but contain only valid operation leaves.
- `access.default` is strictly required at config time; omitting it throws `TypeError: createPayloadEndpoints requires access.default.`.
- An access function never reads the body of `req`; checks of the input belong in the handler. `req.clone()` works but buffers without `maxBodyBytes`.
- A set is one POST and one OPTIONS endpoint with the path `<basePath>/:operation(a|b/c)`; the name arrives as `req.routeParams.operation`.
- Denial returns 401 when `req.user` is absent and 403 when authenticated caller is denied.
- Request body limits: `maxBodyBytes` is a number or `{ default, overrides }` and defaults to `1_048_576` (1 MiB). Fast-rejects oversized `Content-Length` headers and stream byte counts with 413 `PAYLOAD_TOO_LARGE`.
- Handler returns `z.output<output>`. The server encodes it with the output schema. Standard `z.object` schemas strip unknown keys automatically, preventing data leaks.
- Defined error data is encoded with its `data` schema.
- Only a declared error keeps its status. Every other error of a handler or access function is a logged 500, also a `CMSOperationError` such as `BAD_REQUEST`.
- Output and error-data schemas must be codec-safe. Unidirectional `.transform()` calls cause the server to return 500 `INTERNAL_SERVER_ERROR`.
- No automatic transactions: operations do not wrap database calls in transactions.
- Local API `overrideAccess` caveat: Payload 3 `req.payload` calls run with `overrideAccess: true` by default; pass `{ overrideAccess: false, req }` when caller authorization is required.
- Empty body becomes `undefined`; non-empty body requires the media type `application/json` (parameters allowed) and valid JSON.
- Undefined successful output becomes 204; other success is JSON 200.
- Every success/error/preflight response uses Payload CORS headers.

## Observability

Unexpected failures (a throwing handler or access function, an undeclared error, an output that fails its schema or that JSON cannot hold) answer `500 INTERNAL_SERVER_ERROR` with a generic body and are logged once through `req.payload.logger.error` with `event: "payload_operations.operation.failed"`, `operation`, `outcome: "failure"` and `err` (the original failure), message `Operation failed`. Expected outcomes (input validation, denied access, defined errors, other 4xx) are not logged. A missing or throwing logger does not change the response. Do not add a second log for the same failure inside the handler; alert on the event name.

`onSettled({ operation, req, durationMs, status, code?, error? })` runs once for every call, refused ones included. The failure log stays on beside it; set `logFailures: false` when the observer logs failures itself. Log `error` only for the code `INTERNAL_SERVER_ERROR`, because for another code it holds the error `data`. The response does not wait for the observer, and an observer that fails is logged as `payload_operations.observer.failed`.

## Security and edge cases

Do not parse JWTs, API keys, or cookies in this package. Local API calls default to `overrideAccess: true`; pass `{ overrideAccess: false, req }` to preserve collection-level permissions. Output encoding automatically strips unmodeled keys, but avoid `z.looseObject` or `.passthrough()` unless exposure is intended. Only declared errors matching the current operation cross the boundary; undeclared exceptions become generic 500 responses without leaking stacks or causes.

## Verification

Typecheck a real Payload config and smoke authenticated, anonymous, denied, oversized body (413), invalid JSON, invalid input, declared error, unknown exception, invalid output, void, and OPTIONS flows. Confirm CORS headers on all responses and exact runtime handler/access tree rejection.

## Reference routing

- Read [endpoint assembly](references/endpoint-assembly.md) for trees, paths, maxBodyBytes, tests, methods, and responses.
- Read [access and Local API](references/access-and-local-api.md) for required access.default, overrides, the body rule, Local API overrideAccess caveat, and transaction boundaries.
- Read [server error boundary](references/server-error-boundary.md) for validation, output encoding, declared errors, the failure log, and leak prevention.

## Handoff requirements

Report routes and base path mounted, required access.default policy and public overrides, maxBodyBytes configured, Local API context handling, response/error scenarios checked, CORS evidence, exact Payload version and commands run, and any application-owned transaction risk.
