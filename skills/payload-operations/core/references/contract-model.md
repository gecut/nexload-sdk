# Contract model

Define each leaf with `operation({ input, output, errors?, async? })`, then pass the direct nested object to `defineCMSOperations`. Path segments start with a letter and may contain letters, digits, `_`, or `-`; promise-like, JSON, constructor, and prototype-sensitive names are rejected. So are two names on one level that differ only in letter case, because Payload ignores the case of a path.

## Codec wire model

The data flow uses bidirectional Zod codecs on the wire:

- **Caller input:** caller supplies `z.input<InputSchema>` (must be JSON-serializable). The client pre-validates (rejecting invalid input with 422 `INPUT_VALIDATION_FAILED`), then transmits the original input value.
- **Handler input:** server parses input → handler receives `z.output<InputSchema>`. Defaults and transforms run once, on the server.
- **Handler return:** handler returns `z.output<OutputSchema>`.
- **Wire encoding:** server encodes the handler return value with the output schema (`z.encode`). Unrecognized keys on `z.object` schemas are automatically dropped, preventing internal or sensitive properties from leaking.
- **Client decoded result:** client decodes the JSON response with the output schema (`z.decode`) → caller receives `z.output<OutputSchema>`.
- **Defined error data:** handler factory receives `z.output<DataSchema>`, server encodes it and client decodes it with the `data` schema.

## Codec safety rule

Because responses are encoded, output schemas and defined-error `data` schemas must be **codec-safe**:
- Plain schemas (`z.string()`, `z.number()`, `z.boolean()`, `z.object()`, `z.array()`)
- Checks and overwrites (`z.string().trim()`, `z.string().toLowerCase()`)
- Symmetrical codecs via `z.codec(wireSchema, targetSchema, { decode, encode })`

Unidirectional `.transform()` calls in output or error-data schemas cannot be encoded and cause the server to return 500 `INTERNAL_SERVER_ERROR`.

## Asynchronous schemas

Schemas run synchronously, which is faster. Set `async: true` when a refinement, transform or codec of the operation returns a promise:

```ts
operation({
  async: true,
  input: z.object({ code: z.string().refine(async (code) => hasValidChecksum(code)) }),
  output: z.object({ percent: z.number() }),
});
```

Without it the call fails: on the client with a `TypeError`, or with it as the `cause` of `INTERNAL_SERVER_ERROR`; on the server with a logged 500. When the promise rejects, Node.js also reports an unhandled rejection. The input schema runs on the client too, so keep database checks in the handler.

## Date handling with `z.codec`

To pass JavaScript `Date` instances between server handlers and client callers:

```ts
import { operation } from "@nexload-sdk/payload-operations";
import { z } from "zod";

export const dateCodec = z.codec(z.iso.datetime(), z.date(), {
  decode: (isoString) => new Date(isoString),
  encode: (dateObj) => dateObj.toISOString(),
});

export const getOrder = operation({
  input: z.object({ orderId: z.string() }),
  output: z.object({
    orderId: z.string(),
    createdAt: dateCodec, // Handler returns Date; wire sends ISO string; client receives Date
  }),
});
```

`z.void()` represents a successful operation with no value and maps to an empty 204 response.

Do not clone or freeze Zod schemas. The package preserves schema identity while freezing its own operation and tree wrappers.
