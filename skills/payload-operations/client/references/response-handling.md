# Response handling

## Input validation and transmission

Client input handling follows these steps in order:
1. Pre-validate caller's input. If validation fails, throws 422 `INPUT_VALIDATION_FAILED` immediately without sending a network request.
2. Check that the original input value is JSON-serializable. If serialization fails, throws 400 `BAD_REQUEST`.
3. Transmit the **original input value** (`z.input`) as JSON. The client-side parse result is discarded; defaults and transforms execute once, on the server.

Undefined parsed input sends no body.

## Response decoding

On success:
- 204 supplies `undefined` to the output schema.
- Other 2xx responses contain valid JSON.
- The client decodes the JSON response with the output schema to produce `z.output<OutputSchema>`, reconstructing rich types like `Date` (configured via `z.codec`).

A body that is not JSON or does not fit the output schema is `INTERNAL_SERVER_ERROR` with status 500 and the failure as `cause`. Decoding is synchronous; an asynchronous schema needs `async: true` on the operation, and without it the `cause` says so.

## Failed calls

A declared error is accepted when its code, its status and its data match the definition of that operation and the envelope status equals the HTTP status. The message is not compared: the client shows the message of its own contract, so two sides with a reworded message still work together. The client decodes the data with the `data` schema.

Every other answer keeps its HTTP status, with `defined: false`:

- A framework envelope of the package keeps its code, message and data, for example `UNAUTHORIZED` or `INPUT_VALIDATION_FAILED` with `data.issues`.
- Anything else, such as the page of a proxy, an unknown route or an envelope that does not fit the contract, gets the code of its status.

| Status | `code` | Status | `code` |
| --- | --- | --- | --- |
| 400 | `BAD_REQUEST` | 429 | `TOO_MANY_REQUESTS` |
| 401 | `UNAUTHORIZED` | 500 | `INTERNAL_SERVER_ERROR` |
| 403 | `FORBIDDEN` | 501 | `NOT_IMPLEMENTED` |
| 404 | `NOT_FOUND` | 502 | `BAD_GATEWAY` |
| 405 | `METHOD_NOT_SUPPORTED` | 503 | `SERVICE_UNAVAILABLE` |
| 408 | `TIMEOUT` | 504 | `GATEWAY_TIMEOUT` |
| 409 | `CONFLICT` | other 4xx, 422 included | `BAD_REQUEST` |
| 413 | `PAYLOAD_TOO_LARGE` | other 5xx | `INTERNAL_SERVER_ERROR` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | | |

Use `isDefinedError(error, "ORDER_NOT_FOUND")` for a business answer. `error.code` alone is not enough, because a wrong URL gives `NOT_FOUND` too.

## Timeouts and aborts

Use `isTimeoutError` for package or platform timeout identity; a bare 408 counts as one. A caller's abort rejects with the reason of the caller's signal, also while the body loads. Do not reinterpret it as a timeout, and never convert native SDK errors into operation errors. A failed `fetch` rejects with its own error.
