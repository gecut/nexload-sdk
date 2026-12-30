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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/next/index.ts#L13)

### `createRevalidator`

```ts
createRevalidator(options: RevalidatorOptions) => Revalidator
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Creates a Payload revalidator that normalizes, chunks, and POSTs cache invalidations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/revalidator.ts#L743)

### `createTestRevalidator`

```ts
createTestRevalidator(options?: Partial<RevalidatorOptions>) => { revalidator: Revalidator; calls: WireBatch[]; clear(): void; }
```

**Exported from:** `@nexload-sdk/payload-revalidate/testing`

Creates an in-memory test revalidator that records dispatched batches.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/testing.ts#L8)

### `signRevalidateRequest`

```ts
signRevalidateRequest(input: { body: string; secret: string; timestamp?: number; }) => { timestamp: string; signature: string; }
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Signs a revalidation request body with an HMAC-SHA256 base64url signature.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L24)

### `verifyRevalidateRequest`

```ts
verifyRevalidateRequest(input: { body: string; timestamp: string | null; signature: string | null; secret: string | readonly string[]; now?: number; }) => boolean
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Verifies a revalidation request signature and timestamp window using timing-safe comparison.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/wire.ts#L41)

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
  /**
   * The public document. A relation in it can be an ID or a document, because it has the depth of the caller, and
   * `select` of the caller can leave out fields: put the ones that a rule reads in `forceSelect`.
   */
  doc: D;
  /** The document before the write. Its relations are IDs. */
  previousDoc?: D;
  locale: TypedLocale | null;
  locales: TypedLocale[];
  operation: "create" | "update" | "delete";
  /** True when no version of the document is public after this write. */
  removed: boolean;
  req: PayloadRequest;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L34)

### `PathTarget`

```ts
type PathTarget = string | { path: string; type?: "layout" | "page" };
```

**Exported from:** `@nexload-sdk/payload-revalidate`

A dynamic route pattern such as `/shop/[slug]` needs a `type`: Next.js ignores it without one.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L16)

### `ReceiverOptions`

```ts
type ReceiverOptions = (
  | { secret: string | readonly string[]; allowUnsigned?: never }
  | { allowUnsigned: true; secret?: never }
) & { logger?: Logger };
```

**Exported from:** `@nexload-sdk/payload-revalidate/next`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/next/handler.ts#L16)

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
  /**
   * Adds targets to the batch of the current transaction, for example after a raw SQL write. Returns
   * at once and never throws. Invalid targets are dropped with a warning. Does nothing when
   * `req.context.skipRevalidate` is `true`. Without `afterCommitPlugin()` pass the request that
   * commits the transaction, and commit within 5 seconds.
   */
  enqueue(req: PayloadRequest, targets: Targets): void;
  send(targets: Targets): Promise<void>;
  /**
   * Waits until all is delivered, `timeoutMs` at most (default: `5_000`). Resolves to `true` when
   * nothing waits and nothing was given up meanwhile, and to `false` otherwise.
   *
   * Without this call a process stays alive while the targets of a change wait for their next attempt. After a `flush()` that
   * reached `timeoutMs` this wait no longer holds it, so it can end, and what still waits is lost with it. A request without
   * an answer holds it for at most the `timeoutMs` of the revalidator. In a process that goes on the attempts go on too, and
   * the next change keeps the process alive again. A change that was made before, in a transaction that ends later, does not.
   */
  flush(options?: { timeoutMs?: number }): Promise<boolean>;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L106)

### `RevalidatorOptions`

```ts
type RevalidatorOptions = {
  url: string | undefined;
  secret?: string | undefined;
  enabled?: boolean;
  logger?: Logger;
  endpoint?: string;
  timeoutMs?: number;
  /** How many times a failed request is sent again, when the error is temporary. Default: `2`. */
  retries?: number;
  /**
   * How long hooks and `enqueue()` keep trying to deliver, in milliseconds, after `retries` are used
   * up. `send()` does not use it, because its caller waits. Default: `60_000`.
   */
  retryForMs?: number;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L61)

### `Rules`

```ts
type Rules<D> = {
  tags?: string[] | ((ctx: Ctx<D>) => string[]);
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[]);
  /**
   * More tags to expire at once. The tags that name the `id` or `slug` of a removed document, or the
   * `id` or old slug of a renamed one, expire without this rule.
   */
  expire?: string[] | ((ctx: Ctx<D>) => string[]);
  isPublic?: (doc: D) => boolean;
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L50)

### `Targets`

```ts
type Targets = {
  tags?: string[];
  paths?: PathTarget[];
  /** Tags to expire at once. They need not be in `tags`. */
  expire?: string[];
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L20)

### `WireBatch`

```ts
type WireBatch = {
  tags: string[];
  paths: WirePath[];
  /** Tags to expire at once; each is also in `tags`. Absent when empty. */
  expire?: string[];
};
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L27)

### `WirePath`

```ts
type WirePath = { path: string; type?: "layout" | "page" };
```

**Exported from:** `@nexload-sdk/payload-revalidate`

Public type exported by @nexload-sdk/payload-revalidate.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/types.ts#L18)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only. `require()` also loads it on the supported Node versions.
* **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
* **`@nexload-sdk/payload-revalidate`:** Runs in Node.js on the Payload CMS server (`payload >=3.95.0 <4.0.0`) and never imports `next` or `next/*`.
* **`@nexload-sdk/payload-revalidate/next`:** Needs `next >=16.4.5 <17.0.0`. Uses `next/cache` (`revalidateTag` with `{ expire: 0 }` for expired tags and `"max"` for the others, `revalidatePath`) and requires the Next.js Node.js runtime. Do not configure `runtime = "edge"`.
* **`@nexload-sdk/payload-revalidate/testing`:** Exports `createTestRevalidator(options?)` returning `{ revalidator, calls, clear }` for zero-network in-memory tests.

## Wire Format

Requests are sent as `POST {url}{endpoint}` with `content-type: application/json`, `x-revalidate-timestamp` (`TIMESTAMP_HEADER`), `x-revalidate-signature` (`SIGNATURE_HEADER`, base64url HMAC-SHA256 over `` `${timestamp}.${rawBody}` `` in signed mode), and `x-trace-id`. The body is `{ tags, paths, expire? }`. `expire` lists the tags that expire at once, each also in `tags`, and is absent when there is none. The receiver of version 1 ignores it. Limits: `MAX_TARGETS = 50` per request, `MAX_BODY_BYTES = 8192` UTF-8 bytes, and `TIMESTAMP_WINDOW_SECONDS = 60`.

## Logging Events

All logs use `@nexload-sdk/logger` with child bindings `{ module: "payload-revalidate" }`.

| Event | Side | Level | Meaning |
| --- | --- | --- | --- |
| `revalidate.client.disabled` | Sender | `debug` | `createRevalidator` created with `enabled: false` |
| `revalidate.batch.flushed` | Sender | `info`, `error` | Targets were delivered (`outcome: "ok"`), or given up (`outcome: "failed"`, with `err`) |
| `revalidate.batch.dropped` | Sender | `warn` | Targets were dropped before they were sent. `reason: "queue_full"`: more than 50,000 waited. `reason: "transaction_open"`: only without `afterCommitPlugin()`, the transaction stayed open for more than 5 s |
| `revalidate.flush.timeout` | Sender | `warn` | `flush()` reached its time limit. Delivery goes on for as long as the process runs |
| `revalidate.target.dropped` | Sender | `warn` | A hook or `enqueue()` got an invalid tag or path (`invalid`) |
| `revalidate.hook.failed` | Sender | `error` | A rule threw, or a read of the hook failed without a transaction |
| `revalidate.enqueue.failed` | Sender | `error` | `enqueue()` got an input that it cannot read, and sent nothing of it |
| `revalidate.version.pruned` | Sender | `warn` | The version history is full and holds no older published version, so old tags can be missing |
| `revalidate.version.uncounted` | Sender | `warn` | Without a transaction, the versions could not be counted (`err`). The targets are sent, and `revalidate.version.pruned` can be missing |
| `revalidate.document.stripped` | Sender | `warn` | The hook got a document without the fields in `missing`. Add them to `forceSelect` |
| `revalidate.request.sent` | Sender | `info` | The web app accepted a request |
| `revalidate.request.retried` | Sender | `warn` | A temporary error (`408`, `429`, `5xx`, network, timeout). The targets are sent again |
| `revalidate.request.failed` | Sender, Receiver | `error` | Sender: a permanent error, or no attempt is left. Receiver: `revalidateTag` or `revalidatePath` threw (`outcome: "cache_error"`, response `500` `{ error: "cache_error" }`) |
| `revalidate.request.handled` | Receiver | `info` | Next.js accepted the targets (`200`). `expireCount` is the number of tags that expired |
| `revalidate.request.rejected` | Receiver | `warn` | Request rejected (`400`, `401`, `405`, `413`, `415`). `outcome` is the reason, such as `invalid_expire` or `unreadable_body` |

An entry of the sender has `collection`, `global` and `id` only when they are equal for all its targets. A request carries the trace ID of its first change. When its changes have several, `traceIds` lists up to 10 of them.
