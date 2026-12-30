# Endpoint assembly

Pass the same contract to `createPayloadEndpoints`. The handler object mirrors every namespace and operation exactly; missing, extra, inherited, non-function, or malformed leaves fail during endpoint creation. Access overrides mirror only leaves that need a different policy and may be partial.

```ts
createPayloadEndpoints({
  operations,
  handlers,
  access: { default: CMSOperationAccess, overrides?: ... }, // required
  basePath?: string,      // default "/operations"
  maxBodyBytes?: number | { default?, overrides? }, // default 1_048_576 (1 MiB)
  onSettled?: (event) => void, // once for each call
  logFailures?: boolean,  // default true; false needs onSettled
});
```

## Request body limits (`maxBodyBytes`)

`createPayloadEndpoints` limits incoming request bodies via `maxBodyBytes` (defaults to `1_048_576` bytes / 1 MiB):
- Checks incoming `Content-Length` header upfront to reject oversized requests before buffering.
- Streams the request body while counting bytes, aborting if the limit is exceeded.
- Oversized requests return HTTP 413 `PAYLOAD_TOO_LARGE`.

Give a single operation its own limit instead of a second endpoint set. `overrides` has the shape of the operations:

```ts
maxBodyBytes: { default: 1_048_576, overrides: { returns: { create: 21_000_000 } } }
```

## Routing and responses

Payload removes its API route (`/api`) before it matches, so `basePath` must not contain it: `/operations` on the server answers at `https://cms.example.com/api/operations/...`. A `basePath` that starts with a collection slug is never reached, because Payload then looks only at the endpoints of that collection. Configure the client with the same `basePath`.

The set is one POST endpoint and one OPTIONS endpoint for CORS preflight. Their path is a pattern with every operation, for example `/operations/:operation(orders/create|orders/cancel)`. Two sets can share a base path. Do not search the endpoints by the path of an operation. In a test, let Payload route the request:

```ts
import { handleEndpoints } from "payload";

const response = await handleEndpoints({ config, request: new Request(url, init) });
```

Empty parsed output returns 204 with no body. Other success returns JSON 200 with encoded output. All responses pass through Payload's CORS header helper.
