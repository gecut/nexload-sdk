# Overview & Quick Start

Type-safe custom application operations for Payload CMS with shared Zod contracts and client SDK.

**Topic:** overview
**Package:** `@nexload-sdk/payload-operations` v3.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-operations/
**Package:** `@nexload-sdk/payload-operations`

**Workspace version:** `3.0.0`

Typed custom operations for Payload CMS with the native Payload REST SDK.

[npm](https://www.npmjs.com/package/@nexload-sdk/payload-operations) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/payload-operations)

`@nexload-sdk/payload-operations` defines a single shared Zod contract, mounts it as secure Payload CMS REST endpoints, and exposes matching, fully typed RPC client methods beside the native `PayloadSDK`.

Use it for application commands, domain actions, and multi-step workflows that do not fit Payload's default collection CRUD API. Keep ordinary document reads and writes on `cms.payload`; put project-owned business operations under `cms.operations`.

***

## 10-Second Code Snippet

```ts
import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations";
import { createCMSClient } from "@nexload-sdk/payload-operations/cms";
import { z } from "zod";

// 1. Define shared contract
export const operations = defineCMSOperations({
  inventory: {
    check: operation({
      input: z.object({ sku: z.string() }),
      output: z.object({ available: z.number().int() }),
    }),
  },
});

// 2. Consume from frontend or server action with full type inference
const cms = createCMSClient({
  operations,
  payload: { baseURL: "https://cms.example.com/api" },
});

const stock = await cms.operations.inventory.check({ sku: "TSHIRT-BLK-M" });
const available: number = stock.available; // typed by the output schema
```

***

## What You Get

* **Single Source of Truth**: Define input, output, and domain error schemas once; TypeScript infers both client and server types automatically.
* **Hierarchical Operation Trees**: Group operations logically (`auth.login`, `orders.create`, `inventory.reserve`) without flat route chaos.
* **Zod Schemas at Both Ends**: Input transforms and defaults, a check on the client before anything is sent, and an output that holds only the declared keys. Asynchronous schemas work with `async: true`.
* **Discriminated Domain Errors**: Explicit error definitions with typed data payloads, status codes, and deterministic client pattern matching. Any other failure keeps its real HTTP status.
* **Errors That Survive a Cache**: `toResult` returns declared errors as plain data from a `"use cache"` function and never lets an outage into the cache.
* **Observation on the Server**: `onSettled` reports the name, duration, status and code of every call.
* **Native Payload Integration**: Handlers receive the authentic `PayloadRequest`, providing full access to `req.payload.find`, `req.payload.create`, and user session context.
* **Shared Transport Pipeline**: A unified fetch client with plugin support (timeouts, custom Bearer authentication, distributed tracing) shared between custom operations and the official Payload SDK.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/payload-operations payload @payloadcms/sdk zod
```

With alternative package managers:

```bash
# npm
npm install @nexload-sdk/payload-operations payload @payloadcms/sdk zod

# bun
bun add @nexload-sdk/payload-operations payload @payloadcms/sdk zod
```

### Compatibility Requirements

| Package / Runtime | Supported Range | Notes |
|---|---|---|
| **Node.js** | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | Required for server runtime and AbortSignal support |
| **Payload CMS** | `>=3.95.0 <4.0.0` | Server endpoints & Local API engine |
| **`@payloadcms/sdk`** | `>=3.95.0 <4.0.0` | Optional peer dependency (required for `./cms`) |
| **Zod** | `>=4.6.0 <5.0.0` | Contract schema validation |

Keep `payload` and `@payloadcms/sdk` pinned to compatible versions. The package is ESM-only and side-effect free.

***

## Core Concepts & Architecture

### 1. The Contract Model (`@nexload-sdk/payload-operations/contract`)

The contract is a shared, platform-neutral module containing only Zod schemas and metadata. It has **zero dependencies on Payload server internals**, making it 100% safe to import in browser bundles, Next.js Server Components, mobile clients, and worker threads.

### 2. Dual Boundary Validation & Codec Wire Model

* **Client Boundary**: Validates input before sending a network request. If invalid, fails immediately with `INPUT_VALIDATION_FAILED` without unnecessary HTTP traffic. The client sends the original JSON-serializable input (`z.input`), ensuring defaults and transforms execute once, on the server.
* **Server Boundary**: Re-validates the original input inside the Payload endpoint before executing the handler, protecting backend business logic. The handler returns `z.output<output>`. The server encodes it with the output schema, dropping unknown keys so internal or secret fields never leak (`z.looseObject` allows extras as an explicit opt-in). Output and error-data schemas must be codec-safe (e.g. `z.codec` for dates). The client decodes the JSON response with the same schema.

### 3. Server Endpoints Mount (`@nexload-sdk/payload-operations/server`)

`createPayloadEndpoints` transforms your contract into Payload-compatible `Endpoint` definitions:

* One `POST` endpoint that answers for every operation of the set (e.g. `/api/operations/inventory/reserve`).
* One `OPTIONS` endpoint to support CORS pre-flight across frontend origins.
* Required access control: `access.default` is required (e.g. `({ req }) => Boolean(req.user)`), throwing a `TypeError` at config time if omitted. Granular per-operation access overrides can be specified in `access.overrides`.
* Request body limits: Incoming request bodies are bounded by `maxBodyBytes` (defaults to 1 MiB / `1_048_576`), rejecting oversized payloads with 413 `PAYLOAD_TOO_LARGE`. One operation can have a larger or smaller limit through `maxBodyBytes.overrides`.

***

## Quick Start: End-to-End Implementation

### Step 1: Define the Shared Contract

Create `src/operations/contract.ts` (shared between client and server):

```ts
import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations";
import { z } from "zod";

export const cmsOperations = defineCMSOperations({
  orders: {
    create: operation({
      input: z.object({
        sku: z.string().min(1),
        quantity: z.number().int().positive(),
      }),
      output: z.object({
        orderId: z.string(),
        createdAt: z.string(),
        totalAmount: z.number(),
      }),
      errors: {
        OUT_OF_STOCK: {
          status: 409,
          message: "Selected product is out of stock.",
          data: z.object({ available: z.number().int().nonnegative() }),
        },
      },
    }),
  },
});
```

### Step 2: Implement Handlers in Payload Config

In `src/payload.config.ts`, mount the operations into Payload's `endpoints` array:

```ts
import { buildConfig } from "payload";
import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";
import { cmsOperations } from "./operations/contract";

const operationEndpoints = createPayloadEndpoints({
  operations: cmsOperations,
  basePath: "/operations", // the default; Payload adds its API route, "/api"
  access: {
    // Required: access.default is mandatory
    default: ({ req }) => Boolean(req.user),
  },
  handlers: {
    orders: {
      create: async ({ input, errors, req }) => {
        // Query database via Payload Local API
        const item = await req.payload.find({
          collection: "inventory",
          where: { sku: { equals: input.sku } },
          limit: 1,
        });

        const stock = item.docs[0]?.stock ?? 0;
        if (stock < input.quantity) {
          throw errors.OUT_OF_STOCK({ data: { available: stock } });
        }

        // Create order document
        const order = await req.payload.create({
          collection: "orders",
          data: {
            sku: input.sku,
            quantity: input.quantity,
            customer: req.user?.id,
          },
        });

        return {
          orderId: String(order.id),
          createdAt: new Date().toISOString(),
          totalAmount: input.quantity * 25,
        };
      },
    },
  },
});

export default buildConfig({
  // Mount custom operations endpoints
  endpoints: [...operationEndpoints],
  // ... collections, db adapter, etc.
});
```

### Step 3: Instantiate and Call from Client

In your frontend application or Next.js App Router. `baseURL` includes Payload's API route, and `basePath` is the same as on the server:

```ts
import { isDefinedError, safe } from "@nexload-sdk/payload-operations";
import { createCMSClient } from "@nexload-sdk/payload-operations/cms";
import { cmsOperations } from "./operations/contract";

const cms = createCMSClient({
  operations: cmsOperations,
  basePath: "/operations",
  payload: {
    baseURL: "https://cms.example.com/api",
    baseInit: { credentials: "include" },
  },
});

export async function submitOrder() {
  const [error, order, isDefined] = await safe(
    cms.operations.orders.create({
      sku: "ITEM-100",
      quantity: 2,
    })
  );

  if (isDefined && isDefinedError(error, "OUT_OF_STOCK")) {
    alert(`Only ${error.data.available} items left in stock.`);
    return;
  }

  if (error || !order) {
    alert("Unexpected order failure.");
    return;
  }

  alert(`Order ${order.orderId} is confirmed.`);
}
```

***

## Next Steps

* Explore [Production Guides & Recipes](./guides/) for multi-resource trees, plugins, transactions, and Next.js Server Actions.
* View the complete [API Reference & Signatures](./api/) for all exported types and functions.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
