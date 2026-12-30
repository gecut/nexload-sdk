# Server error boundary

## Request body parsing and size limits

Read an empty body as `undefined`. Require the media type `application/json` for non-empty bodies (parameters allowed, 415 otherwise), reject malformed JSON and a body that breaks off (400 `BAD_REQUEST`), then parse input. Schemas run synchronously unless the operation has `async: true`.

Incoming request bodies are bounded by `maxBodyBytes` (default `1_048_576` / 1 MiB):
- Checks `Content-Length` header upfront.
- Streams the body while counting bytes, aborting if the stream exceeds the limit.
- Requests over the limit return HTTP 413 `PAYLOAD_TOO_LARGE`.

Sanitized input issues may be returned in the framework validation envelope (422 `INPUT_VALIDATION_FAILED`).

## Output encoding and data leak prevention

Handlers return `z.output<output>`. The server encodes the result with the output schema.

Standard `z.object` output schemas automatically strip unrecognized keys on encode, guaranteeing internal model fields, password hashes, or secret attributes never reach callers. Using `z.looseObject` or `.passthrough()` is an explicit opt-in to passing extra keys.

## Codec safety rule

Because responses are encoded, output schemas and defined-error `data` schemas must be codec-safe:
- Plain schemas or checks/overwrites (`.trim()`, `.toLowerCase()`)
- Symmetrical codecs via `z.codec` (e.g. for `Date` instances)

If an output or error-data schema contains a unidirectional `.transform()`, encoding fails and the server returns HTTP 500 `INTERNAL_SERVER_ERROR`.

## Declared errors and error isolation

Handlers throw operation-specific errors through the generated factory:

```ts
throw errors.ORDER_NOT_FOUND({
  data: { orderId: input.orderId },
});
```

Before serialization, the server checks that the error belongs to the current operation and encodes its data. The code, status and message must be those of the contract, so always use the factory. The failure log says why an error was refused, for example `Defined error "OUT_OF_STOCK" was refused: data is invalid at "available": …`.

`CMSOperationError` is exported from `@nexload-sdk/payload-operations/errors` and `@nexload-sdk/payload-operations/server`.

Unknown exceptions, undeclared operation errors (also `BAD_REQUEST`, `PAYLOAD_TOO_LARGE` and `UNSUPPORTED_MEDIA_TYPE` thrown by a handler), Payload errors, invalid output, output that JSON cannot hold, mismatched declared errors, and causes become a generic 500 response. Never serialize a stack, cause, raw Zod output issue, database detail, or Payload error object.

## Observing calls

`onSettled` of `createPayloadEndpoints` gets `{ operation, req, durationMs, status, code?, error? }` once for each call. For `INTERNAL_SERVER_ERROR`, `error` is what the failure log gets. For another code it is the error of the response with its `data`: log `code` and `status` there. The failure log stays on unless `logFailures: false`.
