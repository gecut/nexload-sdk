# Access and Local API

## Required access.default

`createPayloadEndpoints` strictly requires `access.default`. Omitting it throws `TypeError: createPayloadEndpoints requires access.default.` at configuration time:

```ts
const endpoints = createPayloadEndpoints({
  operations,
  handlers,
  access: {
    // REQUIRED: default access function for all operations
    default: ({ req }) => !!req.user,
    // Optional per-operation overrides
    overrides: {
      publicGroup: {
        publicOp: () => true,
      },
    },
  },
});
```

A denial returns 401 when `req.user` is absent and 403 when an authenticated user is denied.

An access function gets `req` and `operation`, not the input. It must not read the body: after `req.json()` or `req.text()` the call fails with a logged 500. Check a rule that depends on the input, such as ownership by id, in the handler and throw a declared error. `req.clone()` works, but it buffers the body without `maxBodyBytes`.

Authentication remains Payload's responsibility. Do not decode cookies, JWTs, or API keys inside an operation handler.

## Local API overrideAccess caveat

By default, Payload 3 `req.payload` Local API calls execute with `overrideAccess: true`. If collection-level access control must be enforced for the current caller, pass `{ overrideAccess: false, req }` explicitly:

```ts
await req.payload.find({
  collection: "orders",
  overrideAccess: false,
  req,
  user: req.user,
});
```

## Database transactions

Operations do not automatically wrap database mutations in transactions. If multi-step database consistency or atomicity is required, manage transactions explicitly via Payload's transaction API (`await req.payload.db.beginTransaction()` / `commitTransaction()`).
