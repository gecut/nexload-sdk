---
"@nexload-sdk/payload-operations": major
---

Register one `POST` and one `OPTIONS` endpoint per operation set, limit bodies per operation, and observe every call.

| Before | After |
| --- | --- |
| `endpoints.find((e) => e.path === "/operations/orders/create")` | two endpoints with a path pattern; in tests call `handleEndpoints` from `payload` |
| two endpoint sets for one large body | `maxBodyBytes: { overrides: { returns: { create: 21_000_000 } } }`; two sets still work |
| `application/jsonp` and other media types that start with `application/json` accepted | only `application/json`, parameters allowed |
| `access.overrides` that inherits a rule from a prototype or a class | refused at start, like a key with a dot; set each rule on the tree itself |
| a hand-written wrapper around the handler tree for logs | `onSettled`, with `logFailures: false` when it logs failures itself |

```ts
// before
const endpoint = endpoints.find((e) => e.path === "/operations/orders/create");
await endpoint.handler(req);
// after
await handleEndpoints({ config, request });
```

Payload compiles the path of each endpoint until one matches. In a set of 91 operations, that took from 3 µs for the first to 176 µs for the last one. Now it takes 30 to 50 µs for each.

`onSettled` runs once for each call, refused ones included, with `operation`, `req`, `durationMs`, `status`, `code` and `error`. The response does not wait for it. The failure log stays on beside it unless `logFailures: false`.

Fixed:

- An operation named like a member of `Object.prototype`, such as `valueOf`, now uses `access.default` when it has no override of its own.
- A request body that breaks off answers 400 and is not logged as a failure of the server.
- An access function that reads the body fails with a message that says so. Check the input in the handler, or read `req.clone()`, which buffers the body without `maxBodyBytes`.

The examples showed `basePath: "/api/operations"` on the server, which always answered 404. Payload removes its API route first: use `basePath: "/operations"` and `baseURL: "https://cms.example.com/api"`.
