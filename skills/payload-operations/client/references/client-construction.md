# Client construction

## Two client options

### Option A: Pure operations client (`@nexload-sdk/payload-operations/client`)

Zero dependency on `@payloadcms/sdk`. Ideal for frontends, microservices, and client bundles that only call custom operations:

```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";

const client = createOperationsClient({
  baseURL: "https://cms.example.com/api",
  basePath: "/operations",
  operations,
});

const result = await client.inventory.checkStock({ sku: "ITEM-1" });
```

### Option B: Integrated CMS client (`@nexload-sdk/payload-operations/cms`)

Shares transport and credentials between custom operations and the native `PayloadSDK`. Requires optional peer `@payloadcms/sdk`:

```ts
import { createCMSClient } from "@nexload-sdk/payload-operations/cms";

const cms = createCMSClient<Config, typeof operations>({
  operations,
  basePath: "/operations",
  payload: {
    baseURL: "https://cms.example.com/api",
    baseInit: { credentials: "include" },
  },
});

// Native Payload SDK
const posts = await cms.payload.find({ collection: "posts" });

// Typed Custom Operations
const stock = await cms.operations.inventory.checkStock({ sku: "ITEM-1" });
```

## Base paths and URLs

Set `basePath` to the same value as in `createPayloadEndpoints` (defaults to `"/operations"`). Payload removes its API route before it looks for an endpoint, so the route belongs in `baseURL` (`https://cms.example.com/api`) and never in `basePath`. The native SDK needs this `baseURL` too. Do not append a query or hash to `baseURL`, and put no username or password in it: the client throws a `TypeError` at creation. Send a token in `baseInit.headers`.

When every call rejects with `NOT_FOUND`, status 404 and `defined: false`, check this pair first. Then check that `basePath` does not start with a collection slug.

In `createCMSClient`, `cms.payload` remains the exact public `PayloadSDK<Config>` instance. `cms.operations` and `client` are real immutable trees mirroring the contract, not dynamic proxies. Supplying `Config` requires the operation type argument as well.

Operation call options omit `method` and `body`; the package owns both. `baseInit.headers` and the headers of a native SDK call can be a plain object, a `Headers` instance or a list of entries. A value that is not valid, such as a token with a line break, fails the call with a `TypeError` that names the header and not its value.
