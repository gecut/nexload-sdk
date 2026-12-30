# Error model

## Declared errors

Declared errors live on an operation definition:

```ts
errors: {
  EMAIL_TAKEN: {
    data: z.object({ email: z.email() }),
    message: "Email is already registered.",
    status: 409,
  },
}
```

Codes use uppercase snake case, statuses are integers from 400 through 599, and messages are non-empty strings. A handler throws the generated `errors.EMAIL_TAKEN({ data })`; data is required only when its definition has a schema.

`data` schemas must be codec-safe: the server encodes error data and the client decodes it with the same schema.

Only a declared error reaches the caller. An error with another code, status, message or invalid data becomes a logged 500, also a `CMSOperationError` that the handler makes itself.

## CMSOperationError exports

`CMSOperationError` is exported from:
- `@nexload-sdk/payload-operations/errors`
- `@nexload-sdk/payload-operations/server`

`isCMSOperationError` is exported only from `@nexload-sdk/payload-operations/errors`.

## Safe result handling

`safe(operationPromise)` returns one of:

- `[null, data, false]`;
- `[definedError, undefined, true]`;
- `[unknownError, undefined, false]`.

The operation promise carries the declared-error union for type extraction. `isDefinedError(error, code?)` narrows a compatible union. Do not turn native Payload SDK errors into `CMSOperationError`, and do not treat arbitrary error-shaped JSON as declared.

`safe` rejects with the errors that Next.js throws to steer a render (`redirect()`, `notFound()`, a stopped prerender). Do not catch them.

Compare codes only on a declared error: `isDefinedError(error, "NOT_FOUND")`. The code alone can come from the HTTP status of a wrong route.

## Results for `"use cache"`

An error that leaves a cached function loses its class, code and data. Return `toResult(call)` from it:

```ts
async function getProduct(slug: string) {
  "use cache";

  return toResult(cms.operations.catalog.getProduct({ slug }));
}
```

It resolves to `{ ok: true, data }` or `{ ok: false, error: { code, data, message, status } }`, plain data that `error.code` narrows. Every error that is not declared is thrown as it is, so the cache never stores a timeout or an outage. Pass the call itself: an async wrapper loses the error types. Do not return a `safe` tuple from a cached function.
