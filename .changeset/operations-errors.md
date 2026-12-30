---
"@nexload-sdk/payload-operations": major
---

Tell the caller what happened, and keep undeclared errors on the server.

| | Before | After |
| --- | --- | --- |
| A handler or access function throws an undeclared `BAD_REQUEST`, `PAYLOAD_TOO_LARGE` or `UNSUPPORTED_MEDIA_TYPE` | reached the caller with its message and data | logged 500; declare the error in the contract and throw `errors.X()` |
| An answer that is not an error of the package, such as a proxy page or an unknown route | `INTERNAL_SERVER_ERROR` 500 | its real status and the code of that status, with `defined: false` |
| `safe()` around `redirect()` or `notFound()` of Next.js, or a stopped prerender | returned a tuple | rejects with that error |

**Check `defined` before you read a code as a business answer.** A wrong `baseURL` now gives `NOT_FOUND`, and a proxy can give `UNAUTHORIZED`:

```ts
if (error.code === "NOT_FOUND") {} // before
if (isDefinedError(error, "NOT_FOUND")) {} // after
```

A bare 408 counts as a timeout for `isTimeoutError`. A bare 422 is `BAD_REQUEST` with status 422, because `INPUT_VALIDATION_FAILED` promises that the handler did not run.

The JSON on the wire is unchanged, so API and CMS can be deployed in any order.

New: `toResult(call)` for a `"use cache"` function. It returns `{ ok: true, data }` or, for a declared error, `{ ok: false, error: { code, data, message, status } }` as plain data. It throws every other error, so a cache never stores a timeout or an outage:

```ts
async function getProduct(slug: string) {
  "use cache";

  return toResult(cms.operations.catalog.getProduct({ slug }));
}
```

Fixed:

- A declared error whose message differs between the two sides is still that error. The client shows the message of its own contract.
- Output or error data that JSON cannot hold, such as a `bigint`, answers with a logged 500 of the package.
- The failure log says why a declared error was refused, and no longer holds the `data` of an operation error.
