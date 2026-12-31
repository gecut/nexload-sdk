# payload-operations — Optimization

Production choices for @nexload-sdk/payload-operations.

**Topic:** optimization
**Package:** `@nexload-sdk/payload-operations` v3.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-operations/optimization/
## Keep outputs encodable

Use a codec or overwrite for output and declared error data that need conversion. A one-way transform cannot be encoded by the server.

## Keep schemas synchronous

On Node.js, a synchronous run of an object schema takes about a quarter to a half of the time of a run with `async: true`. Set `async: true` only on the operation whose refinement, transform or codec returns a promise, and do slow checks in the handler.

## Preserve access control

Pass overrideAccess: false and req when a handler calls a Payload Local API on behalf of the caller. An access function must not read the body of `req`; check the input in the handler.

## Bound request bodies

Requests over 1 MiB return `413 PAYLOAD_TOO_LARGE` by default. Give the one operation that needs a larger body its own limit in `maxBodyBytes.overrides`, and keep the default for the rest.

## Choose the timeout per operation

One long timeout for all calls hides a slow server. Pass a function to `timeoutPlugin` and give only the slow operation more time.

## Never cache an outage

In a `"use cache"` function, return `toResult(call)`. It stores a declared error as data and throws a timeout or a 5xx, so the next request asks again.

## Observe on the server

Use `onSettled` of `createPayloadEndpoints` for durations and outcomes. It also sees refused calls, which a wrapper around the handlers misses.

## Separate server and universal imports

The `./server` subpath needs Node.js `^22.23.5 || ^24.22.3 || >=26.13.1`. The root, contract, errors, client, CMS, and timeout plugin subpaths are universal.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/index.ts). · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-operations/core/SKILL.md).
