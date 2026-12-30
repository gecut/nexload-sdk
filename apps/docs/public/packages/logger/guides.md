# Production Guides & Recipes

Configure the logger per runtime and use request context, trace headers, redaction, and error serialization.

**Topic:** guides
**Package:** `@nexload-sdk/logger` v5.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/logger/guides/
## Configure Once per Runtime

Call `configureLogger` in the Node.js or Bun service entry point. Configure a browser bundle separately at its startup if it needs custom settings. The lazy logger uses environment fallbacks before configuration. `SERVICE_NAME` defaults to `unknown`, `RELEASE` supplies the release, and `LOG_LEVEL` defaults to `info` in production and `debug` elsewhere.

The configuration is stored once per JavaScript realm, under `globalThis[Symbol.for("@nexload-sdk/logger/state")]`. Every copy of the package in the same process shares it: copies loaded with `import` or `require()`, two installed copies, and copies inlined into separate Next.js server bundles. One `configureLogger` call therefore applies to route handlers, server components and libraries alike. A different runtime (Edge, browser, a worker thread) has its own realm and needs its own call.

A second configuration call returns the existing logger and emits a warning with event `logger.reconfigure.ignored`. Use `force: true` when you intentionally need to replace it.

### Next.js Instrumentation

Configure the logger in `instrumentation.ts`. Each server runtime (Node.js, Edge) initializes its own logger when Next.js invokes `register`; inside one runtime every bundle sees the same configuration.

```ts
export async function register() {
  const { configureLogger } = await import("@nexload-sdk/logger");
  configureLogger({ service: "shop-web", release: process.env.RELEASE });
}
```

### Errors That Reach the Framework

Export `onRequestError` from `instrumentation.ts` to log the errors that no code of yours handled.

```ts
import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { logger } = await import("@nexload-sdk/logger");

  logger.error(
    { err, event: "web.request.failed", method: request.method, route: context.routePath },
    "Request failed",
  );
};
```

Log `context.routePath`, the pattern of the route. `request.path` holds the values from the URL. Next.js calls this function outside `withLogContext`, so the line has no request bindings. A wrapper that logs an error and throws it again gives a second line for it, so let only one of the two log the error.

Next.js also prints such an error itself, with its whole text, and this output does not go through the logger. Catch a failed query in your handler, log it there, and respond, so that its parameters do not reach that output.

### Next.js with `cacheComponents`

A log call or `resolveTraceId()` in a Server Component does not end the prerender of the page. You need no `connection()`, `"use cache"` or `Suspense` only for a log line.

```tsx
import { logger } from "@nexload-sdk/logger";

const log = logger.child({ module: "home" });

export async function Offers() {
  const startedAt = performance.now();
  const offers = await loadOffers();

  if (!offers) {
    log.warn({
      event: "home.offers.degraded",
      durationMs: performance.now() - startedAt,
      outcome: "failure",
    }, "Offers are not available");
    return null;
  }

  return <OfferList offers={offers} />;
}
```

* The line appears when Next.js renders the page, for example in the output of `next build`. It does not appear for each request, and it can appear more than once in a build.
* A page that catches a failed read, logs it and shows a fallback, as in this example, can be stored with this fallback until it is rendered again. If that must not happen, let the read throw, or render the section at request time.
* Next.js 16.5 does not run `instrumentation.ts` in `next build`. There the logger uses the environment defaults, so set `SERVICE_NAME` in the build environment if these lines need a service.
* `Date.now()`, `new Date()` and `crypto.randomUUID()` in your own code still end the prerender. Measure a duration with `performance.now()`.
* Call `configureLogger` at startup, not inside a render or a request. The logger reads the clock in the async context of that call.

***

## Request Context and Trace Propagation

Resolve the trace ID at the request boundary and attach it to a request scope. Node's async context carries bindings through awaited calls. Nested scopes merge bindings, with inner values taking precedence.

```ts
import { logger, resolveTraceId, traceHeaders, withLogContext } from "@nexload-sdk/logger";

const log = logger.child({ module: "inventory" });

export async function GET(request: Request) {
  const requestId = crypto.randomUUID();
  const traceId = resolveTraceId(request.headers);

  return withLogContext({ requestId, traceId }, async () => {
    const startedAt = performance.now();
    const upstream = await fetch("https://inventory.example.com/availability", {
      headers: traceHeaders(),
    });
    log.info({
      event: "inventory.request.completed",
      status: upstream.status,
      durationMs: performance.now() - startedAt,
      outcome: upstream.ok ? "success" : "failure",
    }, "Inventory request completed");
    return upstream;
  });
}
```

### Edge and Browser

`withLogContext` calls the callback directly, and `getLogContext()` returns an empty object. Browser output uses pino browser records; server `pretty` and `destination` settings do not apply. In a production bundle the default level is `info` and errors have no `stack`. Your bundler must replace `process.env.NODE_ENV` for this, as Next.js and Vite do. Without a bundler the build is in development mode: the default level is `debug`, and errors have a `stack`. Bind IDs with `logger.child({ requestId, traceId })` and forward the trace explicitly with `{ [TRACE_HEADER]: traceId }`.

***

## Redaction

```ts
import { configureLogger } from "@nexload-sdk/logger";

configureLogger({
  service: "shop-api",
  redact: { paths: ["customer.address.zip", "users[*].phone"] },
});
```

### Path Coverage

The default censor is `[REDACTED]`. Default key patterns cover `password`, `token`, `secret`, `apiKey`, `authorization`, `cookie`, `otp`, `phone`, `mobile`, and `merchant` at the top level and one level below it. The defaults also cover `req.headers.authorization`, `req.headers.cookie`, `headers.authorization`, `headers.cookie`, `body`, and `req.body`.

The defaults apply to the fields of a call, the bindings of `child()` and `withLogContext()`, the `base` fields, and, on Node.js and Bun, an object that `%j` writes into the message. They also apply to what the `toJSON` of a class instance reads and returns. The default redaction does not change your objects. A `URL`, a `Buffer`, or a `Date` is written in its JSON form.

Deeper fields need a path: `user.phone` is censored, but `user.profile.phone` and `users[0].phone` are not. Your paths extend the defaults unless you set `replaceDefaults: true`. A path applies to what the `toJSON` of an instance reads and returns, at each depth, so `users[*].phone` also censors the documents of an ORM in a list.

In the browser and Edge build, a console prints the content of a `Headers`, `Request`, `Response`, `FormData`, `URLSearchParams` or `Map`, while JSON writes `{}`. If such an object is a field and holds a default key, or if one of your paths goes into it, the console gets a plain object with the censored content instead: up to 1000 entries, or `method` or `status`, `url` and `headers`, without the values of `authorization`, `cookie` and `set-cookie`. This is also so if the path finds nothing. A path that goes into another object of the runtime makes a list of a `Set`, and the own properties, mostly `{}`, of a `Blob` or a stream. Otherwise the console gets the object itself.

A class with its own console output, such as the `ResponseCookies` of Next.js, can fail if a path like `*.*.iban` goes into a `Map` that it holds. The logger then writes `logger.write.failed` instead of the line. Log chosen cookies, not the whole object.

The package censors the default keys itself, and pino censors your paths. A path that starts with a wildcard, such as `*.iban`, makes pino copy every value of every line. Prefer a path with a name. See [Optimization](../optimization/) for the cost.

Keep log fields limited to IDs and safe metadata, and keep secrets out of message strings. Log chosen fields of a request, not the request: a Node.js `IncomingMessage` under `req` is written with all its public properties, and its `rawHeaders` list holds the headers in clear text. In an Edge function, a console also prints a `Request` that is deeper in a field.

***

## Errors

Pass the error under `err`, or pass an `Error` as the first argument. Log it once at the boundary that handles it. Let errors propagate to that boundary when the caller handles them.

```ts
import { logger } from "@nexload-sdk/logger";

const log = logger.child({ module: "orders" });

export function orderFailure(err: unknown) {
  log.error({ err, event: "order.request.failed" }, "Order request failed");
  return new Response("Unable to process order", { status: 500 });
}
```

### Serialized Fields

The serializer never throws. It copies only these fields, because other properties of an error can hold user data.

| Field | Content |
|---|---|
| `type` | The `name` of the error |
| `message` | At most 500 characters. For a failed query of Drizzle, the text ends before `params:`, so the line has no query values |
| `code` | A constant name such as `ECONNREFUSED`, or a five-character SQLSTATE such as `23505` |
| `stack` | Only outside production, also without query parameters |
| `cause` | At most two nested causes |
| `errors` | The first three errors of an `AggregateError` |

Without a message of your own, `msg` is this same safe message. An object with a string `message` is written like an `Error`, without a stack. Any other value becomes a type and a string message.

An `Error` under another top-level key, such as `{ error }`, is written in the same way. An `Error` deeper in the fields, such as `{ job: { error } }`, is not serialized: JSON writes its own properties, which can include query parameters. Pass errors at the top level, and do not write an error into a message string.

### Lines That Cannot Be Written

A log call never throws, so it needs no `try`/`catch`. If a line cannot be written, for example because a getter in its fields throws, the logger writes this line at the same level instead:

```json
{ "level": "info", "event": "logger.write.failed", "err": { "type": "Error", "message": "…" }, "msg": "Your message" }
```

An alert on `logger.write.failed` finds log calls that need a fix. If the destination itself throws, the line is lost. The [package README](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/README.md#lines-that-cannot-be-written) has the details.

***

## Testing

Both helpers come from `@nexload-sdk/logger/testing` and give parsed entries.

| Helper | Use it for | Parallel tests in one process |
|---|---|---|
| `captureLogs` | Code that imports the shared `logger` | No, it replaces the configuration of the process |
| `createTestLogger` | Code that takes a logger as an argument | Yes, it does not touch the shared logger |

### Capture the Shared Logger

```ts
import { captureLogs, type LogCapture } from "@nexload-sdk/logger/testing";
import { afterEach, beforeEach, expect, test } from "vitest";

let capture: LogCapture;

beforeEach(() => {
  capture = captureLogs({ service: "test", level: "info" });
});
afterEach(() => capture.restore());

test("logs the placed order", async () => {
  await placeOrder("123");
  expect(capture.entries[0]).toMatchObject({ event: "order.lifecycle.placed", orderId: "123" });
});
```

The capture gets the lines of `logger` and all its children, also of children that were made before. `restore()` puts back the configuration from before the capture. A `configureLogger()` call during a capture is ignored, and its warning is in `entries`. With `force: true` it applies until the end of the capture.

### Inject a Test Logger

```ts
import { createTestLogger } from "@nexload-sdk/logger/testing";

const { logger, entries, clear } = createTestLogger({ service: "test", level: "info" });

logger.success({ event: "order.lifecycle.placed", orderId: "123" }, "Order placed");

entries[0]?.event; // "order.lifecycle.placed"
clear();
```

***

## Libraries

A library that logs imports the shared logger and never calls `configureLogger`. The host application owns configuration, so the library's module children follow it. A library that needs the name of the running service reads it with `getLoggerService()`. Before the application configures the logger, calls use the environment fallbacks described above.

***

## Logging Architecture

Create one child per module. Log on request completion, outbound provider calls, job completion, and business state transitions. Aggregate loop results and log the summary once. Give each event a stable past-tense `domain.entity.action` name and a short message. Add `durationMs` and `outcome` to timed operations, and `attempt` to retry events.

Use `info` for lifecycle summaries, `success` for business milestones, `warn` for handled degradation, and `error` for unexpected failures. Reserve `fatal` for conditions that prevent the process from continuing. Use `debug` and `trace` for diagnostics. Skip logs for successful health checks.

See the [logger skill](https://github.com/gecut/nexload-sdk/tree/main/skills/logger) for boundary, field, and level rules.

***

## Migration from v5

A line now holds less: no query parameters, no own properties of an error under another key, and `info` without stacks from a production browser. The [migration guide](https://github.com/gecut/nexload-sdk/blob/main/skills/logger/references/migration-v5-v6.md) lists every change before and after, and what you can delete.

***

## Troubleshooting & Migration from v4

### 1. Global Setup and Children's Bindings

Replace `NexloadLogger` and `createGlobalLogger` with startup configuration and the shared `logger` export. Pass an object to `child`, such as `logger.child({ module: "orders" })`.

### 2. Renderers and Level Filters

Replace custom renderer APIs with `pretty` or `destination`. Update structured-log queries and filters to use lowercase output labels; the Node pretty stream displays uppercase labels. Existing uppercase `LOG_LEVEL` values are accepted.

### 3. Tests and Error Fields

Replace `@nexload-sdk/logger/log-test` with `createTestLogger` from `@nexload-sdk/logger/testing`. Review redaction coverage and pass errors under `err` or as the first argument.
