# Production Guides & Recipes

Advanced multi-resource contract patterns, Payload server endpoints with RBAC, transport plugins, safe error matching, Next.js server actions, and troubleshooting.

**Topic:** guides
**Package:** `@nexload-sdk/payload-operations` v2.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-operations/guides/
## Multi-Resource Operations Tree

In real-world applications, operations should be grouped by domain resources instead of maintaining a flat list. `@nexload-sdk/payload-operations` supports arbitrary tree nesting:

```ts
import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations";
import { z } from "zod";

const dateCodec = z.codec(z.iso.datetime(), z.date(), {
  decode: (s) => new Date(s),
  encode: (d) => d.toISOString(),
});

export const cmsOperations = defineCMSOperations({
  auth: {
    login: operation({
      input: z.object({ email: z.string().email(), password: z.string().min(8) }),
      output: z.object({ token: z.string(), userId: z.string() }),
      errors: {
        INVALID_CREDENTIALS: { status: 401, message: "Invalid email or password." },
      },
    }),
    me: operation({
      input: z.void(),
      output: z.object({ email: z.string().email(), id: z.string() }),
    }),
  },

  inventory: {
    checkStock: operation({
      input: z.object({ sku: z.string() }),
      output: z.object({ available: z.number().int(), sku: z.string() }),
    }),
    reserve: operation({
      input: z.object({ sku: z.string(), quantity: z.number().int().positive() }),
      output: z.object({ reservationId: z.string(), expiresAt: dateCodec }),
      errors: {
        OUT_OF_STOCK: {
          status: 409,
          message: "Insufficient quantity available.",
          data: z.object({ available: z.number().int().nonnegative() }),
        },
      },
    }),
  },

  orders: {
    create: operation({
      input: z.object({
        items: z.array(z.object({ sku: z.string(), quantity: z.number().int() })),
      }),
      output: z.object({ orderId: z.string(), totalCents: z.number() }),
      errors: {
        OUT_OF_STOCK: {
          status: 409,
          message: "Insufficient quantity available.",
          data: z.object({ available: z.number().int().nonnegative() }),
        },
        PAYMENT_FAILED: {
          status: 402,
          message: "Payment declined by payment processor.",
          data: z.object({ gatewayCode: z.string() }),
        },
      },
    }),
  },
});
```

***

## Role-Based Access Control (RBAC) & Overrides

`access.default` is **strictly required** by `createPayloadEndpoints`. If missing, it throws `TypeError: createPayloadEndpoints requires access.default.` at configuration time.

You can specify default permissions and override them on a per-operation basis:

```ts
import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";
import { cmsOperations } from "./contract";

export const operationEndpoints = createPayloadEndpoints({
  operations: cmsOperations,
  access: {
    // Required default rule: Must be authenticated
    default: ({ req }) => Boolean(req.user),

    // Granular overrides
    overrides: {
      auth: {
        login: () => true, // Publicly accessible
      },
      inventory: {
        checkStock: () => true, // Public read check
      },
      orders: {
        // Only administrators can perform bulk admin operations
        create: ({ req }) => req.user?.collection === "users",
      },
    },
  },
  handlers: { /* ... handlers matching cmsOperations ... */ },
});
```

* When access returns `false` for an unauthenticated request, the endpoint returns **HTTP 401 Unauthorized**.
* When access returns `false` for an authenticated request with insufficient rights, it returns **HTTP 403 Forbidden**.

An access function must not read the request body. After `req.json()` or `req.text()` the package cannot read it again, so the call fails with 500 and the log names the cause. A rule that depends on the input, such as the owner of an order, belongs in the handler. `req.clone()` works, but it buffers the body without `maxBodyBytes`.

### Request Body Size Limiting (`maxBodyBytes`)

`createPayloadEndpoints` limits incoming request bodies via `maxBodyBytes` (defaults to `1_048_576` bytes / 1 MiB):

* Validates the incoming `Content-Length` header upfront to reject oversized requests before buffering.
* Streams the request body while counting bytes, aborting if the limit is exceeded.
* Oversized requests return **HTTP 413 Payload Too Large** (`PAYLOAD_TOO_LARGE`).

One operation can have a limit of its own. `overrides` has the shape of the operations, and the rest get `default`. Leave an operation out to give it the default; `undefined` is refused:

```ts
createPayloadEndpoints({
  operations: cmsOperations,
  access,
  handlers,
  maxBodyBytes: {
    default: 1_048_576,
    overrides: { orders: { create: 5_242_880 } },
  },
});
```

A body that is not empty needs the media type `application/json`. Parameters such as `charset=utf-8` are allowed; `application/jsonp` or `text/json` gives 415.

***

## Endpoints & Tests

`createPayloadEndpoints` returns two Payload endpoints for the whole set, one `POST` and one `OPTIONS`. Their path names every operation, for example `/operations/:operation(auth/login|auth/me|inventory/checkStock)`. The name in the URL arrives as `req.routeParams.operation`; a handler gets it as `operation.name`, with dots.

Do not look for an operation by the path of its endpoint. In a test, let Payload route the request:

```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { handleEndpoints } from "payload";

import config from "../src/payload.config";
import { cmsOperations } from "../src/operations/contract";

const client = createOperationsClient({
  baseURL: "http://localhost/api",
  fetch: (url, init) => handleEndpoints({ config, request: new Request(url, init) }),
  operations: cmsOperations,
});

const stock = await client.inventory.checkStock({ sku: "TSHIRT-1" });
```

***

## Database Transactions & Local API Handlers

Handlers receive the incoming `req: PayloadRequest`, giving you direct access to `req.payload` for database queries:

> \[!NOTE]
> **Database Transactions & Local API Invariants:**
>
> * **No automatic transactions:** Operations do not automatically begin or commit database transactions. If your operation requires transactional integrity, manage transactions explicitly using Payload's transaction API.
> * **Local API `overrideAccess: true`:** By default, Payload 3 `req.payload` Local API calls run with `overrideAccess: true`. If collection-level access control must be enforced for the current user, pass `{ overrideAccess: false, req }` in each Local API call.

```ts
handlers: {
  orders: {
    create: async ({ input, errors, req }) => {
      // 1. Validate permissions and inventory
      const outOfStockItems: string[] = [];

      for (const item of input.items) {
        const stockRecord = await req.payload.find({
          collection: "inventory",
          where: { sku: { equals: item.sku } },
          limit: 1,
          req,
        });

        if ((stockRecord.docs[0]?.quantity ?? 0) < item.quantity) {
          outOfStockItems.push(item.sku);
        }
      }

      if (outOfStockItems.length > 0) {
        throw errors.OUT_OF_STOCK({
          data: { available: 0 },
        });
      }

      // 2. Persist order with caller user context
      const newOrder = await req.payload.create({
        collection: "orders",
        data: {
          items: input.items,
          customer: req.user?.id,
          status: "confirmed",
        },
        req,
      });

      return {
        orderId: String(newOrder.id),
        totalCents: 5000,
      };
    },
  },
}
```

***

## Codec Wire Model & Serialization

`@nexload-sdk/payload-operations` uses a bidirectional Zod codec architecture on the wire:

* **Handler output is encoded:** The handler returns `z.output<output>`. The server encodes this output with the output schema (`z.encode`). Unknown keys on `z.object` schemas are automatically stripped, preventing database internals or secret properties from leaking to callers (`z.looseObject` or `.passthrough()` enables passing extra keys as an explicit opt-in).
* **Client decodes:** The client decodes the JSON response with the output schema (`z.decode`), reconstructing rich types like `Date`.
* **Defined errors are encoded/decoded identically:** Defined error `data` schemas are encoded on the server and decoded on the client in the same way.
* **Client sends original input:** The client pre-validates input (rejecting invalid calls upfront with 422 `INPUT_VALIDATION_FAILED`), then serializes and sends the caller's original input value (`z.input`). Defaults and transforms execute once on the server. The caller's input must be JSON-serializable.

### Codec Safety Rule for Outputs

Because outputs are encoded, output schemas and defined-error `data` schemas must be **codec-safe**:

* Standard types (`z.string()`, `z.number()`, `z.boolean()`, `z.object()`, `z.array()`)
* Checks and overwrites (`z.string().trim()`, `z.string().toLowerCase()`)
* Symmetrical codecs (`z.codec(wireSchema, targetSchema, { decode, encode })`)

> \[!CAUTION]
> Unidirectional `.transform()` calls in output or error schemas cannot be encoded. Returning such a schema from a handler causes the server to fail with **500 INTERNAL\_SERVER\_ERROR**. Always use `z.codec` for transformations in output schemas.

### Asynchronous schemas

Schemas run synchronously, which is faster. When a refinement, transform or codec in the input, the output or the error data of an operation returns a promise, set `async: true`:

```ts
export const redeemCoupon = operation({
  async: true,
  input: z.object({ code: z.string().refine(async (code) => hasValidChecksum(code)) }),
  output: z.object({ percent: z.number() }),
});
```

Without it, the call fails with `Operation "coupons.redeem" has an asynchronous schema. Set async: true in operation().` You find this text on the client as a `TypeError`, or as the `cause` of a `CMSOperationError`, and on the server in the failure log. The input schema also runs on the client, so do not query a database in it.

### Handling Dates with `z.codec`

To pass JavaScript `Date` instances between server handlers and client callers:

```ts
import { operation } from "@nexload-sdk/payload-operations";
import { z } from "zod";

export const dateCodec = z.codec(z.iso.datetime(), z.date(), {
  decode: (isoString) => new Date(isoString),
  encode: (dateObj) => dateObj.toISOString(),
});

export const getEvent = operation({
  input: z.object({ id: z.string() }),
  output: z.object({
    id: z.string(),
    scheduledAt: dateCodec, // Handler returns Date; wire sends ISO string; client receives Date
  }),
});
```

***

## Client Transport Plugins

The client uses an extensible middleware pipeline (`CMSClientPlugin`) that wraps every fetch request for both custom operations and native Payload SDK methods:

### 1. Built-in Timeout Plugin

Ends a call that takes too long. The time covers the whole call, the response body included:

```ts
import { createCMSClient } from "@nexload-sdk/payload-operations/cms";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";

const cms = createCMSClient({
  operations: cmsOperations,
  payload: { baseURL: "https://cms.example.com/api" },
  plugins: [
    timeoutPlugin({ timeout: 5_000 }), // 5-second timeout
  ],
});
```

A function chooses the time for each request. `operation` is missing for a native Payload SDK call:

```ts
timeoutPlugin({
  timeout: ({ operation }) => (operation?.name === "orders.create" ? 20_000 : 5_000),
});
```

The time is a positive integer of at most `2_147_483_647`, the longest that a timer can hold. An operation that runs out of time rejects with `TIMEOUT` (`isTimeoutError`). A native SDK call rejects with the native `TimeoutError`. When the caller aborts the call, it rejects with the caller's own reason, also while the body loads. The timer of an operation ends with the call; until then it keeps a Node.js process alive.

### 2. Custom Authorization Bearer Plugin

Automatically attaches JWT tokens to outgoing requests:

```ts
import { defineClientPlugin } from "@nexload-sdk/payload-operations/client";

export const authBearerPlugin = (getToken: () => string | null) =>
  defineClientPlugin({
    name: "auth-bearer",
    wrapTransport: (next) => (request) => {
      const token = getToken();
      if (!token) return next(request);

      const headers = new Headers(request.init.headers);
      headers.set("Authorization", `Bearer ${token}`);

      return next({
        ...request,
        init: { ...request.init, headers },
      });
    },
  });
```

### 3. Distributed Tracing & Metrics Plugin

Log each request and tell operation calls from native Payload SDK calls:

```ts
import { logger } from "@nexload-sdk/logger";
import { defineClientPlugin } from "@nexload-sdk/payload-operations/client";

const log = logger.child({ module: "cms-client" });

export const tracingPlugin = defineClientPlugin({
  name: "tracing",
  wrapTransport: (next) => async (request) => {
    const startedAt = performance.now();
    const response = await next(request);

    log.info({
      durationMs: performance.now() - startedAt, // until the headers, not the body
      event: "cms.request.answered",
      operation: request.operation?.name,
      outcome: response.ok ? "success" : "failure",
      status: response.status,
    }, "CMS request answered");

    return response;
  },
});
```

A failed `fetch` rejects, and the caller of the operation handles and logs it. Do not log it here a second time.

#### Until the end of the call

`next` resolves when the headers arrive. A plugin that holds something for the whole call registers a callback with `request.onSettled`. It runs once after the body, for a success, a failure, a timeout and an abort:

```ts
export const inFlightPlugin = (gauge: { add: (value: number) => void }) =>
  defineClientPlugin({
    name: "in-flight",
    wrapTransport: (next) => (request) => {
      // Nothing tells the end of a native SDK call, so it has no onSettled.
      if (request.onSettled) {
        gauge.add(1);
        request.onSettled(() => gauge.add(-1));
      }

      return next(request);
    },
  });
```

A callback that throws makes a successful call fail, so handle errors inside it. A call that failed keeps its own error. Pass the rest of the request on with `{ ...request, init }`, so that the next plugin gets `onSettled` too.

### 4. Pure Operations Client (Without Payload SDK)

If your frontend or BFF only calls custom operations and does not need the native Payload SDK:

```ts
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";

const client = createOperationsClient({
  baseURL: "https://cms.example.com/api",
  basePath: "/operations",
  operations: cmsOperations,
  plugins: [timeoutPlugin({ timeout: 5_000 })],
});

const stock = await client.inventory.checkStock({ sku: "TSHIRT-1" });
```

`baseURL` must not contain a username or password, also not in `createCMSClient`: the client is then refused at creation with a `TypeError`, because `fetch` refuses such a URL on every call and quotes it in the error. Send a token in `baseInit.headers`. A header with a value that is not valid, such as a token with a line break, fails the call with a `TypeError` that names the header and not its value.

### 5. Headers of Native SDK Calls

`baseInit.headers` and the headers of a single `cms.payload` call can be a plain object, a `Headers` instance or a list of entries. A header of the call replaces the base header of the same name, in any letter case.

***

## Safe Error Pattern-Matching

Instead of messy `try/catch` blocks, use the `safe()` tuple utility. It differentiates declared business errors from catastrophic framework failures:

```ts
import { logger } from "@nexload-sdk/logger";
import { isDefinedError, isTimeoutError, safe } from "@nexload-sdk/payload-operations";

const log = logger.child({ module: "reservations" });

export async function reserve(sku: string) {
  const [error, reservation, isDefined] = await safe(
    cms.operations.inventory.reserve({ sku, quantity: 1 })
  );

  // 1. Domain errors, typed by the contract
  if (isDefined && isDefinedError(error, "OUT_OF_STOCK")) {
    return { available: error.data.available, status: "out-of-stock" };
  }

  // 2. Timeout of the client, or HTTP 408
  if (isTimeoutError(error)) {
    log.warn({ err: error, event: "inventory.reservation.timed_out", outcome: "failure" }, "Reservation timed out");
    return { status: "try-again" };
  }

  // 3. Everything else: network failure, 5xx, malformed response
  if (error !== null || !reservation) {
    log.error({ err: error, event: "inventory.reservation.failed", outcome: "failure" }, "Reservation failed");
    return { status: "failed" };
  }

  // 4. Success, typed by the output schema
  return { reservationId: reservation.reservationId, status: "reserved" };
}
```

`safe()` returns a tuple for every failure except one kind: the errors that Next.js throws to steer a render, for example for `redirect()`, `notFound()` or a stopped prerender. It rejects with those, because Next.js must get them.

### Errors of a call

A call rejects with a `CMSOperationError` in these cases. `defined` is `true` only for an error of the contract:

| What happened | `code` | `status` | `defined` |
| --- | --- | --- | --- |
| The handler threw a declared error | the code of the contract | its status | `true` |
| The input does not fit its schema. The client checks it before it sends, the server again before the handler | `INPUT_VALIDATION_FAILED`, with `data.issues` | 422 | `false` |
| JSON cannot hold the input, for example a `bigint`. Nothing is sent | `BAD_REQUEST` | 400 | `false` |
| The package answered with a framework error, such as a denied access | `UNAUTHORIZED`, `FORBIDDEN`, `PAYLOAD_TOO_LARGE`, … | the HTTP status | `false` |
| Something else answered, for example a proxy or Payload for an unknown route | the code of the HTTP status | the HTTP status | `false` |
| The time ran out | `TIMEOUT` | 408 | `false` |
| A 2xx body is not JSON or does not fit the output schema | `INTERNAL_SERVER_ERROR` | 500 | `false` |

The codes of an answer that did not come from the package:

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

`status` keeps the real number, and `cause` holds the body or the parse error.

> \[!CAUTION]
> A code with `defined: false` is not a business answer. A wrong `baseURL` gives `NOT_FOUND` for every operation, and a proxy can answer 401. Check `isDefinedError(error, "ORDER_NOT_FOUND")`, not `error.code`.

Three failures are not a `CMSOperationError`: a network failure rejects with the error of `fetch`, an abort with the reason of the caller's signal, and an asynchronous input schema without `async: true` with a `TypeError`.

***

## Next.js App Router Integration (Server Actions)

Consume operations seamlessly in Next.js Server Actions with zero hydration overhead:

```ts
"use server";

import { cms } from "@/lib/cms";
import { isDefinedError, safe } from "@nexload-sdk/payload-operations";
import { revalidatePath } from "next/cache";

export async function placeOrderAction(formData: FormData) {
  const sku = String(formData.get("sku"));
  const quantity = Number(formData.get("quantity"));

  const [error, order, isDefined] = await safe(
    cms.operations.orders.create({
      items: [{ sku, quantity }],
    })
  );

  if (isDefined) {
    if (isDefinedError(error, "PAYMENT_FAILED")) {
      return { ok: false, error: "Payment was declined by payment gateway." };
    }
  }

  if (error || !order) {
    return { ok: false, error: "An unexpected error occurred." };
  }

  revalidatePath("/orders");
  return { ok: true, orderId: order.orderId };
}
```

### Reading operations in `"use cache"`

An error that leaves a `"use cache"` function loses its class, code and data in production, so code outside cannot tell a missing product from an outage. Call `toResult` inside the cached function. The directive needs `cacheComponents: true` in `next.config.ts`. A declared error becomes plain data, and every other error is thrown:

```tsx
import { toResult } from "@nexload-sdk/payload-operations";
import { cacheLife, cacheTag } from "next/cache";
import { notFound } from "next/navigation";

import { cms } from "@/lib/cms";

async function getProduct(slug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(`product:${slug}`);

  // Throws a timeout or a 5xx, so an outage is never cached.
  return toResult(cms.operations.catalog.getProduct({ slug }));
}

export default async function ProductPage({ params }: PageProps<"/products/[slug]">) {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (!product.ok) {
    notFound(); // PRODUCT_NOT_FOUND is the only error of this operation
  }

  return <h1>{product.data.title}</h1>;
}
```

* The result is `{ ok: true, data }` or `{ ok: false, error: { code, data, message, status } }`. `error.code` narrows `error.data`.
* Pass the call itself to `toResult`. An async function around the call loses the types of its errors.
* Do not use `safe()` for this: its tuple holds the error object, and it also returns outages, which the cache would keep.
* A declared error is cached like any other result. Revalidate the tag when the document appears.

***

## Observability of Operations

An unexpected failure answers `500 INTERNAL_SERVER_ERROR` with a generic body. This covers a handler or an access function that throws, an error that the contract does not declare, and an output that fails its schema or that JSON cannot hold. Each failure is logged once through `req.payload.logger.error`:

| Field | Value |
| --- | --- |
| `event` | `payload_operations.operation.failed` |
| `operation` | The operation name |
| `outcome` | `"failure"` |
| `err` | The original failure. For an operation error that the caller must not see, an `Error` with its code and status and the original as `cause`, without its `data` |

The message is `Operation failed`. With `payloadLoggerPlugin()` or `nexloadPreset()` the entry goes through `@nexload-sdk/logger`. Expected outcomes are not logged: input validation errors, denied access, defined errors, and other 4xx responses. If the logger is missing or throws, the response does not change.

### Observe every call with `onSettled`

`onSettled` runs once for each call of an operation, also for a refused one. A preflight is not a call:

```ts
import { logger } from "@nexload-sdk/logger";
import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";

const log = logger.child({ module: "cms-operations" });

export const operationEndpoints = createPayloadEndpoints({
  operations: cmsOperations,
  access,
  handlers,
  logFailures: false, // this observer logs the failures itself
  onSettled: ({ code, durationMs, error, operation, status }) => {
    const fields = { code, durationMs, event: "cms.operation.settled", operation: operation.name, status };

    if (code === "INTERNAL_SERVER_ERROR") {
      log.error({ ...fields, err: error, outcome: "failure" }, "CMS operation failed");
    } else {
      log.info({ ...fields, outcome: code === undefined ? "success" : "failure" }, "CMS operation settled");
    }
  },
});
```

| Field of the event | Value |
| --- | --- |
| `operation` | `name`, `path` and `definition` of the operation |
| `req` | The `PayloadRequest`. Its body is already read |
| `status` | The HTTP status of the response |
| `code` | The error code of the response, missing on success |
| `durationMs` | From the start of the access check to the finished response |
| `error` | Missing on success. For `INTERNAL_SERVER_ERROR` the same value as `err` above. For another code the error of the response with its `data` |

* Log `error` only for `INTERNAL_SERVER_ERROR`. For another code it holds `data`, which can be private; `code` and `status` say enough.
* Without `logFailures: false` the package still logs each failure. `logFailures: false` needs `onSettled`, so that no failure is lost.
* The response does not wait for a promise that the observer returns. On a serverless host, hand slow work to the platform, for example with `after()` of Next.js.
* An observer that throws or rejects is logged as `payload_operations.observer.failed` and does not change the response.

***

## Troubleshooting & Common Pitfalls

### 1. `INPUT_VALIDATION_FAILED` (No Network Request Sent)

Input validation happens on the client before the request is dispatched. If your client method throws or rejects immediately, check the Zod schema requirements (e.g. required string length, email regex, integer bounds).

### 2. Endpoint Responds with 401 or 403

`access.default` is required. The default access policy determines baseline permissions for all operations. If access returns `false` and `req.user` is absent, the endpoint returns **401 Unauthorized**. If `req.user` is present, it returns **403 Forbidden**. To make an operation publicly accessible, add an explicit override:

```ts
access: {
  default: ({ req }) => Boolean(req.user),
  overrides: {
    auth: { login: () => true },
  },
}
```

### 3. Route Returns 404 Not Found

The client rejects with `NOT_FOUND`, status 404 and `defined: false`.

* The `basePath` of `createPayloadEndpoints` must not contain Payload's API route. Payload removes `/api` before it looks for an endpoint, so use `"/operations"` or leave it out.
* The client uses the same `basePath`, and its `baseURL` ends with the API route: `"https://cms.example.com/api"`.
* The `basePath` must not start with the slug of a collection. For `/orders/...` Payload then looks only at the endpoints of the `orders` collection.
* Make sure you spread `...operationEndpoints` into Payload's `endpoints` array in `payload.config.ts`.
* `baseURL` has no query string, no hash, no username and no password.

### 4. Browser CORS Pre-flight (`OPTIONS`) Failure

`createPayloadEndpoints` adds an `OPTIONS` endpoint that answers for every operation. Ensure your Payload server has CORS headers configured for your client origin:

```ts
// payload.config.ts
export default buildConfig({
  cors: ["https://myfrontend.com"],
  csrf: ["https://myfrontend.com"],
  endpoints: [...operationEndpoints],
});
```

### 5. Domain Error Was Downgraded to Internal Error

Only an error that the contract declares reaches the caller. Every other error becomes `INTERNAL_SERVER_ERROR`, also a `CMSOperationError` with a code such as `BAD_REQUEST` that the handler makes itself. The failure log says why, for example `Defined error "OUT_OF_STOCK" was refused: data is invalid at "available": …`. **Declare the error and use the handler's error factories**:

```ts
// Correct
throw errors.OUT_OF_STOCK({ data: { available: 5 } });

// Incorrect
throw new Error("Out of stock");
```

### 6. Endpoint Responds with 413 Payload Too Large

`createPayloadEndpoints` enforces `maxBodyBytes` (default 1 MiB / `1_048_576`). Requests exceeding this limit return `PAYLOAD_TOO_LARGE`. If your endpoint legitimately requires larger payloads, raise the limit of that operation:

```ts
createPayloadEndpoints({
  operations: cmsOperations,
  handlers,
  access,
  maxBodyBytes: { overrides: { orders: { create: 10_485_760 } } }, // 10 MiB
});
```

### 7. Server Responds with 500 During Response Encoding

If your handler output schema uses a unidirectional `.transform()`, the server cannot turn it into the JSON wire format and answers with a 500 `INTERNAL_SERVER_ERROR`. Replace unidirectional transforms in output schemas with `z.codec(wireSchema, targetSchema, { decode, encode })`. The same happens for a value that JSON cannot hold, such as a `bigint`, and for an asynchronous schema without `async: true`. The failure log names the cause.

***

## Migrating to 3.0

3.0 needs Payload 3.95, Zod 4.6 and a current Node.js patch; see [Compatibility Requirements](../#compatibility-requirements). The JSON on the wire is the same as in 2.x, so API and CMS can deploy in any order. Inside one application, update `@nexload-sdk/payload-operations`, `@nexload-sdk/payment` and `@nexload-sdk/sms` together: from 3.0 on, two installed copies accept each other's contracts, but a contract built with 2.x is refused.

#### 1. Asynchronous schemas need `async: true`

```ts
// Before: an async refinement, transform or codec just worked
redeem: operation({ input: asyncInput, output }),

// After: without async, the call fails with a clear message
redeem: operation({ async: true, input: asyncInput, output }),
```

Look for asynchronous refinements, transforms and codecs before you deploy. When one of them rejects and the operation has no `async: true`, Node.js reports an unhandled rejection, which ends a process that has no handler for it.

#### 2. Names that differ only in letter case are refused

`defineCMSOperations({ getUser, getuser })` throws. Payload ignores the letter case of a path, so the second operation was never reached.

#### 3. One endpoint for the whole set

```ts
// Before
const endpoint = endpoints.find((e) => e.path === "/operations/orders/create");
await endpoint.handler(req);

// After: let Payload route the request
await handleEndpoints({ config, request });
```

See [Endpoints & Tests](#endpoints--tests).

The trees of `handlers` and overrides are read by own keys only. A tree that inherits a rule, for example an instance of a class with methods, is refused at start.

#### 4. Undeclared errors of a handler stay on the server

```ts
// Before: the caller got BAD_REQUEST 400. After: a logged 500
throw new CMSOperationError({ code: "BAD_REQUEST", defined: false, message: "Bad coupon", status: 400 });

// After: declare COUPON_INVALID in the contract
throw errors.COUPON_INVALID();
```

This concerns `BAD_REQUEST`, `PAYLOAD_TOO_LARGE` and `UNSUPPORTED_MEDIA_TYPE`. Other undeclared codes were a 500 before.

#### 5. A failed call keeps its HTTP status

```ts
// Before: every answer that did not come from the package was INTERNAL_SERVER_ERROR 500
// After: a wrong route is NOT_FOUND 404, an unavailable server SERVICE_UNAVAILABLE 503

if (error.code === "NOT_FOUND") {} // wrong: also true for a wrong baseURL
if (isDefinedError(error, "NOT_FOUND")) {} // right: the contract declares it
```

A bare 408 is now a timeout for `isTimeoutError`. A declared error is accepted when only its message differs, and the client shows the message of its own contract. See [Errors of a call](#errors-of-a-call).

#### 6. `safe()` rejects with the errors of Next.js

`safe()` returned a tuple for the error of `redirect()` or `notFound()`, and the redirect was lost. Now it rejects with that error. Remove code that looked for such an error in the tuple and threw it again.

#### 7. Only `application/json`

The server no longer accepts other media types that start with this text, such as `application/jsonp`.

#### 8. Timeouts

`timeoutPlugin` refuses a time above `2_147_483_647`, which fired after 1 ms on Node.js. The timer now keeps the process alive until the call ends.

#### 9. Types

A handler of an operation without `errors` has no error factories. `errors.ANYTHING()` was allowed there by the types in a tree, and failed at runtime.

The new type `CMSOperationPromise` is the return type of a call. A package that emits declarations can now export a function such as `() => client.orders.create(input)` without an annotation.

#### Code that can go

| Before | Now |
| --- | --- |
| Two endpoint sets for one large body | `maxBodyBytes: { overrides }` |
| A wrapper around the handler tree for logs | `onSettled`, with `logFailures: false` when it logs failures |
| A plugin that wraps two `timeoutPlugin`s | `timeoutPlugin({ timeout: (request) => … })` |
| A `catch` in each `"use cache"` function | `toResult` |

***

## Migrating to 2.0

`@nexload-sdk/payload-operations` 2.0 introduces secure-by-default execution, strict boundary isolation, bidirectional codecs, and a lightweight standalone client.

### New in 2.0

* **Pure client entry (`@nexload-sdk/payload-operations/client`):** Standalone RPC client via `createOperationsClient` with zero runtime dependency on `payload` or `@payloadcms/sdk`.
* **Codec wire model:** Symmetrical output and defined-error encoding via `z.encodeAsync`, automatically dropping unknown `z.object` keys to prevent sensitive data leaks.
* **Bidirectional Date handling:** Full support for `Date` instances using `z.codec(z.iso.datetime(), z.date(), { decode, encode })`.
* **Request body limits:** Built-in `maxBodyBytes` (default 1 MiB) with fast-fail `Content-Length` checks and stream byte counting returning 413 `PAYLOAD_TOO_LARGE`.
* **Enforced access control:** `access.default` is required at config time; missing it throws `TypeError`.
* **Complete test coverage:** Full automated test suite for contract traversal, access evaluation, codec roundtrips, and SQLite integration.

### Breaking Changes & Migration Steps

#### 1. `createCMSClient` moved to `@nexload-sdk/payload-operations/cms`

The integrated client that wraps the native `PayloadSDK` now lives in its own `./cms` subpath:

Before (1.0):

```ts
// Exported from package root in 1.0 (removed from root in 2.0)
// import { createCMSClient } from "<package-root>";
```

After (2.0):

```ts
import { createCMSClient } from "@nexload-sdk/payload-operations/cms";
```

#### 2. `timeoutPlugin` moved to `@nexload-sdk/payload-operations/plugins/timeout`

The timeout plugin is no longer exported from the package root:

Before (1.0):

```ts
// Exported from package root in 1.0 (removed from root in 2.0)
// import { timeoutPlugin } from "<package-root>";
```

After (2.0):

```ts
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";
```

#### 3. `createOperationsClient` is public in `@nexload-sdk/payload-operations/client`

For clients that do not need the Payload REST SDK, import `createOperationsClient` from `./client`:

Before (1.0):

```ts
// In 1.0, only createCMSClient was available (requiring @payloadcms/sdk)
const cms = createCMSClient({
  operations,
  payload: { baseURL: "https://cms.example.com/api" },
});
```

After (2.0):

```ts
// Pure RPC client with zero @payloadcms/sdk dependency
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";

const client = createOperationsClient({
  baseURL: "https://cms.example.com/api",
  operations,
});
```

#### 4. Client sends original input value

Clients pre-validate input with `safeParseAsync` and then serialize and transmit the original input value (`z.input`). Defaults and transformations execute once on the server. Input values must be JSON-serializable:

Before (1.0):

```ts
// Client transformed values before transmission
const input = z.string().transform((val) => val.trim());
```

After (2.0):

```ts
// Transforms and defaults execute once on the server; caller passes original input
const input = z.string().trim();
```

#### 5. `access.default` is required in `createPayloadEndpoints`

Omitting `access.default` now throws a `TypeError` at config time instead of silently defaulting to `Boolean(req.user)`:

Before (1.0):

```ts
// access.default was optional
const endpoints = createPayloadEndpoints({
  operations,
  handlers,
});
```

After (2.0):

```ts
// access.default is strictly required
const endpoints = createPayloadEndpoints({
  operations,
  handlers,
  access: {
    default: ({ req }) => Boolean(req.user),
  },
});
```

#### 6. Handler return type is `z.output<output>` and is encoded

Handlers must return `z.output<output>`. The server encodes the result with `z.encodeAsync`, and unrecognized keys on `z.object` schemas are dropped:

Before (1.0):

```ts
// Handlers could return extra unmodeled fields that leaked to the client
handlers: {
  getUser: async () => ({
    id: "user-1",
    email: "user@example.com",
    passwordHash: "$2b$10$...", // leaked!
  }),
}
```

After (2.0):

```ts
// Handler returns z.output<output>; server encodes and drops unmodeled keys
handlers: {
  getUser: async () => ({
    id: "user-1",
    email: "user@example.com",
  }),
}
```

#### 7. Output and error-data schemas must be codec-safe

Unidirectional `.transform()` calls in output or error-data schemas cannot be encoded by `z.encodeAsync` (which causes a 500 error). Use `z.codec` instead:

Before (1.0):

```ts
// One-way transform in output schema
output: z.object({
  expiresAt: z.iso.datetime().transform((s) => new Date(s)),
})
```

After (2.0):

```ts
// Bidirectional codec using z.codec
const dateCodec = z.codec(z.iso.datetime(), z.date(), {
  decode: (s) => new Date(s),
  encode: (d) => d.toISOString(),
});

output: z.object({
  expiresAt: dateCodec,
})
```

#### 8. Zod floor raised to `>=4.1.0 <5.0.0`

Codec encoding and decoding require Zod 4.1+:

Before (1.0):

```json
"peerDependencies": {
  "zod": ">=4.0.0 <5.0.0"
}
```

After (2.0):

```json
"peerDependencies": {
  "zod": ">=4.1.0 <5.0.0"
}
```

#### 9. `@payloadcms/sdk` is an optional peer dependency

`@payloadcms/sdk` is only required if you import `@nexload-sdk/payload-operations/cms`:

Before (1.0):

```bash
# @payloadcms/sdk was a required peer dependency for all use cases
pnpm add @payloadcms/sdk
```

After (2.0):

```bash
# Install @payloadcms/sdk only if using createCMSClient from ./cms
pnpm add @payloadcms/sdk
```

#### 10. Request body size limit (`maxBodyBytes`)

Incoming request bodies exceeding `maxBodyBytes` (default 1 MiB) are now rejected with HTTP 413:

Before (1.0):

```ts
// Unbounded body reads could cause server out-of-memory errors
createPayloadEndpoints({ operations, handlers });
```

After (2.0):

```ts
// Bodies over maxBodyBytes (default 1_048_576 bytes) return 413 PAYLOAD_TOO_LARGE
createPayloadEndpoints({
  operations,
  handlers,
  access: { default: () => true },
  maxBodyBytes: 2_097_152, // Custom 2 MiB limit (optional)
});
```

***

## Migration from Legacy Custom Handlers

When migrating from ad-hoc Payload REST routes:

1. Move request/response validation logic into `operation({ input, output, errors })`.
2. Replace manual `new Response(JSON.stringify(...))` with standard async return values.
3. Remove manual `req.json()` calls; input is parsed and injected directly into `({ input })`.
