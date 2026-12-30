# API Reference & Compatibility

Public exports, wire format, logging events, and runtime constraints.

**Topic:** api
**Package:** `@nexload-sdk/payload-revalidate` v1.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-revalidate/api/
The inventory is generated from the package source exports across `.`, `./next`, and `./testing`.

## Functions

### `createRevalidateHandler`

```ts
createRevalidateHandler(options: ReceiverOptions) => (request: Request) => Promise<Response>
```

**Exported from:** `@nexload-sdk/payload-revalidate/next`

Creates a Next.js App Router POST handler that verifies and applies cache revalidation requests.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/next/index.ts#L12)

### `createRevalidator`

```ts
createRevalidator(options: RevalidatorOptions) => Revalidator
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Creates a Payload revalidator that normalizes, chunks, and POSTs cache invalidations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/revalidator.ts#L513)

### `createTestRevalidator`

```ts
createTestRevalidator(options?: Partial<RevalidatorOptions>) => { revalidator: Revalidator; calls: WireBatch[]; clear(): void; }
```

**Exported from:** `@nexload-sdk/payload-revalidate/testing`

Creates an in-memory test revalidator that records dispatched batches.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/testing.ts#L13)

### `signRevalidateRequest`

```ts
signRevalidateRequest(input: { body: string; secret: string; timestamp?: number; }) => { timestamp: string; signature: string; }
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Signs a revalidation request body with an HMAC-SHA256 base64url signature.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L22)

### `verifyRevalidateRequest`

```ts
verifyRevalidateRequest(input: { body: string; timestamp: string | null; signature: string | null; secret: string | readonly string[]; now?: number; }) => boolean
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Verifies a revalidation request signature and timestamp window using timing-safe comparison.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L39)

## Constants

### `MAX_BODY_BYTES`

```ts
MAX_BODY_BYTES: 8192
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public constant exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L7)

### `MAX_TARGETS`

```ts
MAX_TARGETS: 50
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public constant exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L6)

### `REVALIDATE_ENDPOINT`

```ts
REVALIDATE_ENDPOINT: "/api/revalidate"
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public constant exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L5)

### `SIGNATURE_HEADER`

```ts
SIGNATURE_HEADER: "x-revalidate-signature"
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public constant exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L10)

### `TIMESTAMP_HEADER`

```ts
TIMESTAMP_HEADER: "x-revalidate-timestamp"
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public constant exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L9)

### `TIMESTAMP_WINDOW_SECONDS`

```ts
TIMESTAMP_WINDOW_SECONDS: 60
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public constant exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L8)

## Types

### `Ctx`

```ts
type Ctx<D> = {
  doc: D;
  previousDoc?: D;
  locale: TypedLocale | null;
  locales: TypedLocale[];
  operation: "create" | "update" | "delete";
  req: PayloadRequest;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L23)

### `PathTarget`

```ts
type PathTarget = string | { path: string; type?: "layout" | "page" };
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L15)

### `ReceiverOptions`

```ts
type ReceiverOptions = (
  | { secret: string | readonly string[]; allowUnsigned?: never }
  | { allowUnsigned: true; secret?: never }
) & { logger?: Logger };
```

**Exported from:** `@nexload-sdk/payload-revalidate/next`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/next/handler.ts#L15)

### `Revalidator`

```ts
type Revalidator = {
  hooks<S extends CollectionSlug>(
    slug: S,
    rules: Rules<DataFromCollectionSlug<S>>,
  ): {
    afterChange: CollectionAfterChangeHook[];
    afterDelete: CollectionAfterDeleteHook[];
  };
  globalHooks<S extends GlobalSlug>(
    slug: S,
    rules: Rules<DataFromGlobalSlug<S>>,
  ): {
    afterChange: GlobalAfterChangeHook[];
  };
  send(targets: Targets): Promise<void>;
  flush(): Promise<void>;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L56)

### `RevalidatorOptions`

```ts
type RevalidatorOptions = {
  url: string | undefined;
  secret?: string;
  enabled?: boolean;
  logger?: Logger;
  endpoint?: string;
  timeoutMs?: number;
  retries?: number;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L38)

### `Rules`

```ts
type Rules<D> = {
  tags?: string[] | ((ctx: Ctx<D>) => string[]);
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[]);
  isPublic?: (doc: D) => boolean;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L32)

### `Targets`

```ts
type Targets = { tags?: string[]; paths?: PathTarget[] };
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L19)

### `WireBatch`

```ts
type WireBatch = { tags: string[]; paths: WirePath[] };
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L21)

### `WirePath`

```ts
type WirePath = { path: string; type?: "layout" | "page" };
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L17)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only. `require()` also loads it on the supported Node versions.
* **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
* **`@nexload-sdk/payload-revalidate`:** Runs in Node.js on the Payload CMS server (`payload >=3.95.0 <4.0.0`) and never imports `next` or `next/*`.
* **`@nexload-sdk/payload-revalidate/next`:** Needs `next >=16.4.5 <17.0.0`. Uses `next/cache` (`revalidateTag(tag, "max")`, `revalidatePath`) and requires the Next.js Node.js runtime. Do not configure `runtime = "edge"`.
* **`@nexload-sdk/payload-revalidate/testing`:** Exports `createTestRevalidator(options?)` returning `{ revalidator, calls, clear }` for zero-network in-memory tests.

## Wire Format

Requests are sent as `POST {url}{endpoint}` with `content-type: application/json`, `x-revalidate-timestamp` (`TIMESTAMP_HEADER`), `x-revalidate-signature` (`SIGNATURE_HEADER`, base64url HMAC-SHA256 over `` `${timestamp}.${rawBody}` `` in signed mode), and `x-trace-id`. Limits: `MAX_TARGETS = 50` per request, `MAX_BODY_BYTES = 8192` UTF-8 bytes, and `TIMESTAMP_WINDOW_SECONDS = 60`.

## Logging Events

All logs use `@nexload-sdk/logger` with child bindings `{ module: "payload-revalidate" }`: `revalidate.client.disabled` (`debug`), `revalidate.batch.flushed` (`info`), `revalidate.batch.dropped` (`warn`), `revalidate.target.dropped` (`warn`), `revalidate.hook.failed` (`error`), `revalidate.request.sent` (`info`), `revalidate.request.retried` (`warn`), `revalidate.request.failed` (`error`), `revalidate.request.handled` (`info`), and `revalidate.request.rejected` (`warn`).
