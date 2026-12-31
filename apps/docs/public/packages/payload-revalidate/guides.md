# Production Guides & Recipes

Sender setup, hook composition, expiry, prebuilt pages, visibility rules, delivery, receiver security, testing, and limitations.

**Topic:** guides
**Package:** `@nexload-sdk/payload-revalidate` v2.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-revalidate/guides/
## Sender setup

Create a single `revalidator` instance in your Payload server and share it across collections, globals, and jobs:

```ts
import { createRevalidator, type Revalidator } from "@nexload-sdk/payload-revalidate";

// `next build` of the CMS loads this file too, and needs no secret or URL.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
const secret = process.env.WEB_REVALIDATION_SECRET;

if (!secret && !isBuild) throw new Error("WEB_REVALIDATION_SECRET is required");

// Next.js gives `instrumentation.ts` a copy of this file of its own. Both copies use one sender, so a `flush()` there waits
// for the changes that the routes saved.
const shared = globalThis as { revalidator?: Revalidator };

export const revalidator = (shared.revalidator ??= createRevalidator({
  enabled: !isBuild,
  url: process.env.WEB_URL,
  secret,
}));
```

A Payload CMS is a Next.js app, and `next build` loads its config with this file. Without the `isBuild` check the build stops when its environment has no secret or no `WEB_URL`. During the build the revalidator is off, so a write in the build sends nothing.

Next.js bundles `instrumentation.ts` and the routes apart, so each has a copy of this file. Without `globalThis` a shutdown handler in `instrumentation.ts` would flush a second, empty revalidator: `flush()` gives `true` at once, and the changes of the routes are lost. With several revalidators, for example one for each web app, give each one a name of its own on `globalThis`. Under one name the second file gets the first revalidator, and its own `url` is ignored. A shutdown flushes all of them at the same time.

When `enabled` is not `false` and `url` is `undefined` or empty, `createRevalidator` throws `TypeError` at creation time. The same holds for a `url` that is not an `http` or `https` URL or that has a username or password in it: `fetch` refuses such a URL each time, and its error would write the whole URL to the log. The `TypeError` does not name the value. Because `secret` is optional on the sender, a missing or empty `WEB_REVALIDATION_SECRET` silently sends unsigned requests that a signed receiver rejects with `401` (hooks only log the failure), so in signed mode throw on the server when it is missing, as above. Omit `secret` only when the receiver uses `allowUnsigned: true`. Set `enabled: false` to disable revalidation without removing hooks (hooks, `enqueue()` and `send()` then do nothing, `flush()` gives `true`, and one debug log is emitted at creation).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `url` | `string \| undefined` | — | Base URL of the Next.js app, `http` or `https`, without a username or password (required when `enabled !== false`) |
| `secret` | `string` | `undefined` | Shared HMAC-SHA256 secret (omit only with `allowUnsigned: true` behind a private network) |
| `enabled` | `boolean` | `true` | When `false`, nothing is sent |
| `logger` | `Logger` | `@nexload-sdk/logger` default | Custom logger instance; a child `{ module: "payload-revalidate" }` is created |
| `endpoint` | `string` | `"/api/revalidate"` | Receiver path appended to `url` |
| `timeoutMs` | `number` | `3000` | Time limit of one request in milliseconds, above `0` and at most `2147483647` |
| `retries` | `number` | `2` | How many times a request is sent again after a temporary error: a network error, a timeout, `408`, `429` or `5xx` |
| `retryForMs` | `number` | `60000` | How long hooks and `enqueue()` keep trying after `retries` are used up. `send()` does not use it. See [Delivery](#delivery-and-flush) |

## Collection and global hooks

Hooks find out what the write changed for the public, add the targets to the batch of the transaction, and return. They never wait for an HTTP request, and a web app that is down never fails a save.

One error does fail the save: a read of the hook itself that fails inside a transaction. The database has then rolled the transaction back, or will refuse its commit, so a save that reports success would be lost. Payload reports the original error. Without a transaction the data is already stored, so the error is only logged as `revalidate.hook.failed`. An error in a rule is always only logged.

Spread `hooks(slug, rules)` alongside your existing collection hooks:

```ts
import type { CollectionConfig } from "payload";
import { revalidator } from "../lib/revalidator";

const productHooks = revalidator.hooks("products", {
  tags: ({ doc }) => ["products", `product:${doc.slug}`],
  paths: ({ doc }) => [`/shop/${doc.slug}`],
});

export const Products: CollectionConfig = {
  slug: "products",
  hooks: {
    afterChange: [myExistingAfterChangeHook, ...productHooks.afterChange],
    afterDelete: [...productHooks.afterDelete],
  },
  // ...fields
};
```

Use `globalHooks(slug, rules)` for Payload globals:

```ts
import type { GlobalConfig } from "payload";
import { revalidator } from "../lib/revalidator";

const settingsHooks = revalidator.globalHooks("site-settings", {
  tags: ["site-settings"],
  paths: [{ path: "/", type: "layout" }],
});

export const SiteSettings: GlobalConfig = {
  slug: "site-settings",
  hooks: {
    afterChange: [...settingsHooks.afterChange],
  },
  // ...fields
};
```

### Locale-scoped tags

`Ctx` provides `locales` (all configured locale codes, or `[]` when localization is off) and `locale` (the active request locale, default locale when omitted, or `null` when localization is off; `"all"` is passed through as-is, in which case localized fields on `doc` are locale maps). Because a save in one locale can stale other locales via non-localized fields, emit tags across `locales`:

```ts
const productHooks = revalidator.hooks("products", {
  tags: ({ doc, locales }) => [
    "products",
    ...locales.map((l) => `product:${l}:${doc.id}`),
  ],
});
```

A tag with the `id` also covers the page of an old slug: a rename expires it, also when the slug changed in another locale than the one of the save. A tag with the slug does not cover the other locales, because the rule gets only the slug of the request locale. If you look up the other slugs in the rule, name the old ones in `expire` yourself.

Keep tag builders in a shared `as const` `CACHE_TAGS` object so Payload hooks and Next.js `"use cache"` / `cacheTag()` calls stay aligned.

### What a rule receives

* **A relation is an ID or a document.** `doc` has the depth of the caller, and `previousDoc` has IDs. Accept both:

  ```ts
  const categoryId = typeof doc.category === "object" ? doc.category?.id : doc.category;
  ```

* **`select` removes fields.** A caller that saves with `select` gives the hook only the selected fields. Put `_status`, `deletedAt`, `updatedAt` and `slug`, as far as the collection has them, and every other field that a rule or `isPublic` reads in `forceSelect`:

  ```ts
  forceSelect: { _status: true, deletedAt: true, updatedAt: true, slug: true },
  ```

  Without it the hook can take a hidden document for a public one, and a result without a slug counts as a rename, so the tags with the `id` or the old slug expire at each such write. The hook warns with `revalidate.document.stripped` when `_status` or `slug` is missing. It cannot see that a delete left out the slug, or that a rule reads another field.

* **A restored version** comes from Payload with the values of all locales, and the rule gets the ones of the request locale. This covers top-level fields. A localized field inside a group, an array or a block is still an object with one value for each locale.

### Paths

* A path is the URL that a visitor opens, such as `/shop/red-chair`, or the pattern of the route, such as `/shop/[slug]`. A pattern needs a `type` (`"page"` or `"layout"`), because Next.js ignores it without one. A hook drops a pattern without a `type` with a warning, and `send()` throws a `TypeError`.
* The pattern is the folder in `app`, so route groups count: `/(site)/shop/[slug]`.
* Query strings and fragments are not supported. A character outside the safe set, `?` and `#` included, is percent-encoded as part of the path.
* With Cache Components prefer tags. A tag reaches each page that used the data.

## What expires at once

The receiver has two ways to apply a tag:

| | Next.js call | Next visitor |
| --- | --- | --- |
| Changed data | `revalidateTag(tag, "max")` | gets the old page once more, while Next.js builds the new one |
| Expired data | `revalidateTag(tag, { expire: 0 })` | waits for the new page |

`"max"` alone would keep a removed document or an old slug public: a loader that throws for a missing document stores nothing, so its old entry is never replaced. These tags therefore expire without a rule:

| Change | Expires |
| --- | --- |
| Delete, unpublish, trash, or hidden by `isPublic` | the tags that name the `id` or `slug` of the last public document |
| Rename, in any locale | the tags that name the `id` or the old slug of the request locale |
| Unpublish of a global | the tags that name the slug of the global |

A tag names a value when the value stands between separators (`: / . _ -`) or at an end of the tag. `product:12` names `12`, and `product:121` does not. All other tags of the rule, such as `products`, use `"max"`, so a list can show a removed document once more.

### `Rules.expire` and `Targets.expire`

`expire` in the rules adds tags to this default. It never turns the default off. A tag that is only in `expire` is sent too. Use it for data that must never be shown once more, such as a price:

```ts
const productHooks = revalidator.hooks("products", {
  tags: ({ doc }) => ["products", `product:${doc.slug}`],
  expire: ({ doc, removed }) => [
    `price:${doc.id}`,
    // A removed product leaves the lists at once too. Their next visitor waits.
    ...(removed ? ["products"] : []),
  ],
});
```

`ctx.removed` is `true` when no version of the document is public after the write.

Name the tags yourself in two cases:

* **The URL comes from another field than `id` or `slug`,** such as a `code`. The default does not know this name. Add ``expire: ({ doc }) => [`item:${doc.code}`]``. The rule runs for the new and for the last public document, so it covers a new code too. The next visitor then waits at each change.
* **A write with `locale: "all"`.** A localized `slug` is then an object, so tags with the slug are not found. Tags with the `id` are, also after a rename.

`send()` and `enqueue()` take `expire` as well: `revalidator.send({ expire: ["price:12"] })`.

### What the receiver remembers

In Next.js a later `"max"` on an expired tag cancels the expiry, and an entry from before it would be shown again. So the receiver remembers the last 1,000 expired tags of the process and uses `{ expire: 0 }` for them each time. Two things follow:

* After a tag has expired once, the next visitor waits at each later change of that tag.
* **Keep bare IDs and slugs of other things out of shared tags.** `tenant:1:catalog` expires when document `1` is deleted or renamed, and `shop:products` when a document with the slug `shop` goes. Then every page with that tag waits. `tenant1:catalog` does not name the ID `1`.

After a removal of more than 1,000 documents, a later `"max"` on one of the first tags can show its old entry until the `revalidate` time of that entry.

### What a `200` means

`200` means that Next.js accepted the change. Next.js applies it after the response.

The default cache of `"use cache"` lives in the memory of one process. With several replicas of the web app, use a shared cache handler, or one revalidator for each replica. The memory of expired tags is also one for each process.

## Prebuilt pages

A page that is not built ahead follows the rules above: a removed document is gone on the next request. For a slug from `generateStaticParams` it depends on the page and on `partialPrefetching` in `next.config`. This was measured on Next.js 16.5.3 with `cacheComponents: true`, with one new server for each case and five reads after the `200`. A changed document gives the same result as a removed one. A server that has already handled other changes can give a better result, so do not rely on one that you see there.

| Page reads `params` | `partialPrefetching` | `"max"` | `expire` | `expire` and the literal path | `expire` and the typed pattern |
| --- | --- | --- | --- | --- | --- |
| at the top | unset | old once | new at once | new at once | new at once |
| inside `<Suspense>` | unset | old once | **old on all five reads** | **old on all five reads** | new at once |
| at the top | `true` | old once | old once | old once | **HTTP 500 on all five reads** |
| inside `<Suspense>` | `true` | old once | old once | old once | new at once |

If your app has pages with `generateStaticParams`, do one of the two:

* **Set `partialPrefetching: true`, and do not send the typed pattern.** The old page is shown at most once. This is the default advice, and Next.js recommends the option for new projects.
* **Leave the option unset, and return the typed pattern next to the tag:** `paths: [{ path: "/product/[slug]", type: "page" }]`. This also refreshes the other pages of the pattern. Remove the pattern before you set `partialPrefetching: true`.

## Visibility and `isPublic`

By default, `isPublic(doc)` returns `doc.deletedAt == null && doc._status !== "draft"` (collections without drafts count as public unless trashed).

| Change | Resolved snapshots |
| --- | --- |
| Draft save or autosave, over a live or an unpublished doc | none |
| Create published, publish, restore from trash | new doc |
| Update of a public doc (incl. rename, category move) | new doc and previous doc |
| Unpublish, trash, hard delete of a public doc | last public doc, with `removed: true` |
| Restored version | as a publish or a draft save, whichever it is |

Rules run once per resolved snapshot with `doc` set to that snapshot; results are unioned and deduplicated.

When `previousDoc` is a draft (for example, publishing after a renamed draft or unpublishing after saving a draft), the hook reads the last published version in the same transaction. A publish over a draft and the restore of a version can change the slugs of all locales, so with a localized `slug` the hook also reads the stored slugs before and after the write. Payload deletes the oldest versions above `maxPerDoc` (`max` for a global). Each draft save adds one, and autosaves in a row share one. When `maxPerDoc` is smaller than the number of draft saves since the last publish, that version is gone and the old pages keep their cache. The hook then warns with `revalidate.version.pruned`. A document with a full history that was never public gives the same warning, because nothing stored tells the two apart. Set `maxPerDoc` well above the number of drafts that you save between two publishes, or `0` for no limit.

### Custom `isPublic` and `localizeStatus`

Override `isPublic` in `Rules` for flag-based visibility (such as `isActive`) or collections with `localizeStatus: true` (where `_status` is a per-locale map rather than a string):

```ts
const postHooks = revalidator.hooks("posts", {
  isPublic: (doc) => doc.deletedAt == null && doc.isActive === true,
  tags: ({ doc }) => [`post:${doc.slug}`],
});
```

## Raw SQL and `enqueue()`

A hook does not see a raw SQL write. `enqueue(req, targets)` adds targets to the batch of the transaction of `req`:

```ts
import { sql } from "@payloadcms/db-postgres";

// `req` has an open transaction, as in a hook or after initTransaction(req).
const transactionID = await req.transactionID;
const session = transactionID && req.payload.db.sessions?.[transactionID];

if (!session) {
  throw new Error("The stock update needs an open transaction");
}

const db = session.db as typeof req.payload.db.drizzle;

await db.execute(sql`update products set stock = stock - 1 where id = ${id}`);
revalidator.enqueue(req, { tags: [`stock:${id}`] });
```

It returns at once and never throws. Invalid targets are dropped with a warning, `context.skipRevalidate` turns it off, and a rollback discards the targets with the rest of the batch.

Use it in place of a request from `runAfterCommit()`:

```ts
runAfterCommit(req, `stock:${id}`, () => revalidator.send({ tags })); // before: the commit waits for the request
revalidator.enqueue(req, { tags }); // after
```

Without `afterCommitPlugin()` a batch belongs to the request object, not to the transaction. Then pass the same `req` to nested calls, namely the one that commits, and commit within 5 seconds.

## Bulk jobs and `send()`

A bulk write needs nothing special with `afterCommitPlugin()`: one transaction gives one batch. To replace the tags of thousands of documents by one shared tag, skip the hooks and call `send()` after the commit:

```ts
await payload.update({
  collection: "products",
  where: { category: { equals: categoryId } },
  data: { discountPercent: 10 },
  context: { skipRevalidate: true },
});

await revalidator.send({
  tags: ["products", `category:${categorySlug}`],
});
```

`send()` posts at once and does not wait for a transaction. It throws a `TypeError` for an invalid target, and the error of the first request that failed for good.

**Never call `send()` inside an open transaction,** for example in a hook or in a job step that shares `req`. The web app would load the data from before the commit again, and a failed request would fail the save. Call it when a top-level Local API call has returned, or after `await commitTransaction(req)` when you opened the transaction with `initTransaction`. Inside a transaction use `enqueue()`.

## Delivery and `flush()`

Each revalidator sends the batches of hooks and `enqueue()` one request at a time. Batches that arrive while a request is open are merged, so a target that many saves name is sent once. A tag that expires in one of them expires. The save never waits for this.

* **Temporary errors.** The next attempt comes after 200 ms, and each pause doubles up to 5 s. Other targets go first. A target is given up when it is older than `retryForMs` and has failed more than `retries` times. It is also given up when the web app has not answered for `retryForMs` since the target came and more than `retries` requests failed in that time. So the default survives a restart of the web app of up to a minute. An exception is a change that needs more than a minute to send: the request under way can use up its attempts in a short outage. `retryForMs: 0` leaves only `retries`, as in version 1.
* **Permanent errors,** such as `401` or `400`, are not tried again.
* **Bound.** At most 50,000 targets wait. Above that the oldest ones are dropped with `revalidate.batch.dropped` and `reason: "queue_full"`. One large change that starts while nothing waits is not cut.
* **`send()` does not use this queue** and has `retries` alone, because its caller waits. For an awaited call that must survive a restart, set a higher `retries`: `8` waits for about 20 s when the connection is refused.
* **No durable delivery.** What waits lives in memory. A process that ends loses it.

`flush({ timeoutMs })` waits until all of it is delivered, 5 s at most by default. It gives `true` when nothing waits and nothing was given up meanwhile, and `false` otherwise. Call it at the end of a script, in a shutdown handler or in a test:

```ts
if (!(await revalidator.flush({ timeoutMs: 20_000 }))) {
  // The pages keep their old content until the cache time ends.
}

await payload.destroy();
```

A process that never calls `flush()` stays alive until everything is delivered or given up, so for about 60 s when the web app is down. After a `flush()` that reached its limit it can end by itself, and what still waits is lost with it. A process that goes on keeps trying. `flushAfterCommit()` of `@nexload-sdk/payload-hooks` does not wait for these requests. Call it before `flush()`, because a callback can add targets: see [Shutdown order](https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md), also for a CMS in `next start`.

**Never call `flush()` from a hook.** With the plugin it does not wait for the batch of the open transaction, so it says nothing about it. Without the plugin the commit waits for the hook while `flush()` waits for the commit. The save then takes 5 s longer, and the batch can be dropped.

### Exact commit timing with `afterCommitPlugin`

| Setup | When the batch is sent | Long transactions | Rollback | Nested calls |
| --- | --- | --- | --- | --- |
| `afterCommitPlugin()` installed (default in `nexloadPreset()`) | After the commit | No limit | Batch is discarded | One batch for each transaction |
| Plugin not installed | When polling sees the transaction end | Batch is dropped after 5 s with `revalidate.batch.dropped` | Batch is sent anyway | One batch for each request object |

Install the plugin from `@nexload-sdk/payload-hooks` for production:

```ts
import { afterCommitPlugin } from "@nexload-sdk/payload-hooks";

export default buildConfig({
  plugins: [afterCommitPlugin()],
  // ...
});
```

## Receiver (signed and unsigned)

Mount `createRevalidateHandler` at `app/api/revalidate/route.ts` in your Next.js App Router app (Node.js runtime; do not set `runtime = "edge"`). Use signed mode when the web app is public or on another host:

```ts
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

let handler: ReturnType<typeof createRevalidateHandler> | undefined;

// `next build` loads this file, so the secret is read when the first request comes.
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.WEB_REVALIDATION_SECRET;

  if (!secret) throw new Error("WEB_REVALIDATION_SECRET is required");

  handler ??= createRevalidateHandler({ secret });

  return handler(request);
}
```

A server without the secret answers `500` and changes nothing, and the CMS logs the failed request. Do not call `createRevalidateHandler({ secret })` at the top of the file: `next build` loads it, and the build stops when its environment has no secret.

During secret rotation, pass `secret: [newSecret, oldSecret]`; the receiver accepts a valid signature from any listed key.

For private Docker-internal deployments where `/api/revalidate` is blocked at the public reverse proxy, no secret is read, so the handler can be the export:

```ts
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

export const POST = createRevalidateHandler({ allowUnsigned: true });
```

`createRevalidateHandler` throws `TypeError` at creation if neither `secret` nor `allowUnsigned: true` is provided (including `secret: undefined`), or if both are specified.

The receiver validates in order before calling `revalidateTag` or `revalidatePath`:

1. `POST` method (`405`)
2. `content-type: application/json` (`415`)
3. Request body present (`400`) and `<= 8192` bytes UTF-8 (`413`, enforced while streaming)
4. HMAC signature and `±60` s timestamp window when signed (`401`)
5. Valid JSON schema, `1..50` targets, and safe tag/path patterns (`400`)

A batch with even one invalid target is rejected with `400` and triggers zero cache calls. The same holds for an `expire` list with a tag that is not in `tags`.

### Limits of the reading side

* Next.js takes at most 128 tags in one `cacheTag()` call, and 256 characters in one tag. It leaves out the others with a warning in its log, and they never revalidate the entry.
* Keep `/api/revalidate` out of the `matcher` of `proxy.ts`. A redirect to a login or a locale is not followed, and the request counts as failed.

## Proxy blocking for unsigned mode

In `allowUnsigned: true` mode, anyone who can reach `/api/revalidate` can trigger cache invalidation. Block public access to `/api/revalidate` at your reverse proxy while keeping the internal container URL reachable from Payload:

```yaml
# Traefik
http:
  routers:
    web-block-revalidate:
      rule: "Host(`example.com`) && PathPrefix(`/api/revalidate`)"
      priority: 100
      service: block-service
      middlewares:
        - deny-revalidate
  middlewares:
    deny-revalidate:
      ipAllowList:
        sourceRange:
          - "127.0.0.1/32"
```

```nginx
# Nginx
location ^~ /api/revalidate {
  return 403;
}
```

```txt
# Caddy
example.com {
  @revalidate path /api/revalidate /api/revalidate/*
  respond @revalidate 403

  reverse_proxy web:3000
}
```

Verify that a public `POST https://example.com/api/revalidate` returns `403` or `404` while the CMS container can still reach the internal service URL.

## Testing

Use `createTestRevalidator` from `@nexload-sdk/payload-revalidate/testing` to capture dispatched `WireBatch` objects in memory with zero network calls, then await `revalidator.flush()`:

```ts
import { createTestRevalidator } from "@nexload-sdk/payload-revalidate/testing";

const { revalidator, calls, clear } = createTestRevalidator();
// Run the operations, then:
await revalidator.flush();
// calls: [{ tags: ["products", "product:chair"], paths: [], expire: ["product:chair"] }]
```

`expire` is there after a removal, a rename or an own `expire` rule. A fake of your own needs all methods of `Revalidator`: `hooks`, `globalHooks`, `enqueue`, `send` and `flush`.

## Limitations

* **Pruned versions:** The tags of a published version that `maxPerDoc` has deleted are lost. See [Visibility](#visibility-and-ispublic).
* **`localizeStatus` collections:** `_status` reaches the hooks as a string for a normal single-locale request (localized fields are flattened) and as a per-locale map when the request locale is `"all"`. A custom `isPublic` must handle both shapes (string: compare to `"published"`; map: check the locale(s) you care about). It is not guaranteed that the hook finds the right snapshots and the last published version there. A tag with the `id` alone does not help, because a write without a public snapshot sends nothing. After you unpublish, or publish a renamed draft, in such a collection, send the old targets yourself: `enqueue(req, { tags, expire })` inside the transaction, or `send()` after its commit.
* **`timestamps: false`:** The hook compares `updatedAt` to tell a draft save from an unpublish. Without it, a draft save of an unpublished document sends its old targets.
* **No durable delivery:** What waits lives in memory. See [Delivery](#delivery-and-flush).
* **One target:** Each `createRevalidator` posts to a single `url`. Create one for each web app, each under its own name on `globalThis`.
* **5 seconds without `afterCommitPlugin()`:** A batch whose transaction stays open for more than 5 seconds after the hook ran is dropped with `revalidate.batch.dropped`. Sending early could fill the cache with data from before the commit. Install [the plugin](#exact-commit-timing-with-aftercommitplugin).
