# Payload revalidate: CMS hooks to Next.js cache invalidation (design)

Status: draft for approval (builder check done; four gaps settled as synthesizer's calls).
Date: 2026-11-26. Source discussion: brainstorming session plus two idea rounds
(`docs/research/payload-revalidate/BRIEF.md`, `IDEAS.md`, `BRIEF-2.md`, `IDEAS-2.md`).

## Intent

Every Payload + Next.js project re-implements "a document changed in the CMS, so refresh the
affected pages and cache tags in the web app". Three local projects did it three ways, and the
copies drifted and carry bugs:

- **choobinooo.ir**: full sender and receiver, HMAC in `x-choobinoo-signature`, retries, but
  `fetch` has no timeout and some hooks await it, so a slow web stalls admin saves. Tags are
  coarse constants; no slug-change or draft handling.
- **faralist.com**: BullMQ worker, Bearer auth, path-only, handles `oldSlug`, uses `console.warn`.
- **nexload-e-commerce**: HMAC receiver with a different wire format
  (`${timestamp}.${nonce}.${body}`), but **no sender** in the CMS, and a placeholder default
  secret.

The value of the package is **correct invalidation by default**, not saved lines. The silent
mistakes it prevents:

- invalidating before the database transaction commits, so the web re-caches old data
  (verified: Payload 3.86 runs `afterChange`, `afterDelete` and `afterOperation` before
  `commitTransaction`, `collections/operations/updateByID.js:152,165`);
- missing the old slug on rename, the old category on a move, or a soft delete (trash goes
  through update with `deletedAt`, not `afterDelete`, `utilities/update.js:57,156`);
- firing on draft autosave;
- a slow or down web blocking or failing CMS saves;
- 50 requests for one bulk edit, or a 400 when a merged batch exceeds the receiver cap;
- two incompatible signing formats; logs outside `@nexload-sdk/logger`.

Target: wiring in about 10 lines per project.

## Goals

- One sender (`createRevalidator`) that produces Payload collection and global hooks, typed from
  Payload's generated types by slug alone.
- Hooks never block or fail a save; delivery happens after the transaction settles.
- One batch per transaction, deduplicated and chunked to the receiver limits.
- One Next.js route handler (`createRevalidateHandler`) that verifies, validates, and calls
  `revalidateTag` / `revalidatePath`.
- One wire format shared by sender and receiver, tested with Unicode (Persian) targets.
- Secret optional, but the unsigned mode is an explicit choice.
- Logging through `@nexload-sdk/logger` with trace propagation.

## Non-goals

- No queue, Redis, outbox, durable delivery or cross-request debounce. Durable delivery belongs
  to the planned outbox module (`docs/research/recurring-patterns/SYNTHESIS.md`, #9).
- No rate limiter and no nonce/replay store (per-replica stores do not work; revalidation is
  idempotent).
- No collection-wide plugin and no auto-registration in `@nexload-sdk/payload-preset`: only the
  collection knows which public reads depend on it.
- No tag registry helper; a plain `as const` map in a shared contracts package is enough
  (README pattern).
- No multi-target fan-out (`url: string[]`) in v1; only faralist needs it.
- No relationship traversal or locale fallback rules inside the package; the consumer's resolver
  owns them.

## Anti-goals

- A save that fails or slows because the web is down.
- A cache refreshed with pre-commit data.
- A missing secret env var silently turning the receiver into a public endpoint.

## Constraints

- Payload `>=3.85.0 <4.0.0` (workspace catalog `^3.85.0`), verified against 3.86.
- Next.js App Router with `revalidateTag(tag, "max")` and `revalidatePath(path, type)`
  (verified against 16.2.12). Peer range `next >=16.0.0 <17`: all three consumer projects run
  Next 16 (choobinoo 16.2.9, nexload-e-commerce 16.2.9, faralist 16.3.8), and the two-argument
  `revalidateTag` is Next 16. No Next 15 shim. The workspace only has `next@15.4.11` as a
  devDependency of `payload-schema`; this package adds Next 16 as its own devDependency
  (catalog entry if the catalog allows two majors, otherwise a direct range). (Synthesizer's call.)
- Sender runs in Node (Payload server). Receiver runs in the Next.js Node runtime.
- `next` is an optional peer used only by the `/next` subpath; the root must not import it.
- Logging via `@nexload-sdk/logger` (repo rule); no `console.*`.
- Build with `@nexload-sdk/bundler` like other packages; ESM + CJS exports.

## Approaches

Considered in brainstorming:

1. **Sender sends final tags and paths; generic receiver.** (chosen) Tag rules live next to the
   collection that owns the data. Receiver needs no configuration and works for any project.
   Risk: web trusts tag names from the CMS; bounded by caps and safe-pattern checks.
2. **Sender sends an entity event; receiver maps it to tags** (nexload-e-commerce today). Web
   owns its tag names, but the package must publish an event schema and every project writes a
   mapper on the web side. More surface for the same result.
3. **Collection-wide plugin configured in `payload.config.ts`.** One wiring spot, but couples the
   config to every collection's slug shape and loses slug-based type inference
   (`CollectionConfig.slug` is `string`).

The user chose approach 1.

For CMS-side coalescing (round 2): per-transaction batching chosen; time-window debounce rejected
(adds 250–1000 ms staleness on every write, per-replica, lost on exit); Payload Jobs / outbox
rejected for this package (1–60 s lag, doubled writes, belongs to the outbox module).

For receiver auth (round 2): explicit unsigned mode chosen; mandatory secret rejected by the user
(Docker-internal deployments need none); inferring privacy from host, port or forwarded headers
rejected (Next.js itself sets `x-forwarded-host` and `x-forwarded-for` on every request,
`next/dist/server/base-server.js:574,577`; `Host` is spoofable).

## Decided design

### Package

`@nexload-sdk/payload-revalidate` in `packages/payload-revalidate`.

| Export | Runtime | Contents |
| --- | --- | --- |
| `.` | Node / Payload | `createRevalidator`, types, wire-format helpers (`signRevalidateRequest`, `verifyRevalidateRequest`) |
| `./next` | Next.js route | `createRevalidateHandler` |
| `./testing` | tests | `createTestRevalidator` |

Dependencies: `@nexload-sdk/logger`. Peers: `payload` (required for root), `next` (optional,
`./next` only).

### Sender

```ts
export const revalidator = createRevalidator({
  url: env.WEB_INTERNAL_URL,          // e.g. http://web:3000
  secret: env.WEB_REVALIDATION_SECRET, // optional; signs when set
  enabled: true,                       // false: hooks are no-ops (seed, migrations, CI)
  logger,                              // optional; defaults to @nexload-sdk/logger child
  // defaults: endpoint "/api/revalidate", timeoutMs 3000, retries 2 on network/408/429/5xx
});
```

Methods:

```ts
hooks<S extends CollectionSlug>(slug: S, rules: Rules<DataFromCollectionSlug<S>>): {
  afterChange: CollectionAfterChangeHook[]
  afterDelete: CollectionAfterDeleteHook[]
}
globalHooks<S extends GlobalSlug>(slug: S, rules: Rules<DataFromGlobalSlug<S>>): {
  afterChange: GlobalAfterChangeHook[]
}
send(targets: { tags?: string[]; paths?: PathTarget[] }): Promise<void> // awaited, throws
flush(): Promise<void>                                                  // drains, never throws

type PathTarget = string | { path: string; type?: "layout" | "page" }
type Rules<D> = {
  tags?: string[] | ((ctx: Ctx<D>) => string[])
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[])
  isPublic?: (doc: D) => boolean
}
type Ctx<D> = {
  doc: D               // the public snapshot being resolved
  previousDoc?: D
  locale: TypedLocale
  locales: TypedLocale[]
  operation: "create" | "update" | "delete"
  req: PayloadRequest
}
```

Typing: `doc` is inferred from the slug literal through Payload's `DataFromCollectionSlug` /
`DataFromGlobalSlug`; `locale` is `TypedLocale`. Without generated `payload-types.ts`, slugs are
`string` and `doc` is `JsonObject & TypeWithID`; code compiles without inference.

Hooks return plain arrays so consumers compose them with existing hooks (requirement):

```ts
const r = revalidator.hooks("products", {
  tags: ({ doc, locale }) => ["products", `product:${locale}:${doc.slug}`],
  paths: ({ doc }) => [`/shop/${doc.slug}`],
});
export const Products: CollectionConfig = {
  slug: "products",
  hooks: { afterChange: [syncFacets, ...r.afterChange], afterDelete: r.afterDelete },
  fields: [/* … */],
};
```

### Which snapshots are resolved (visibility)

Default `isPublic(doc)`: `doc.deletedAt == null && doc._status !== "draft"` (collections without
drafts count as public unless trashed). Override with `isPublic` for flag-based collections
(`isActive`).

| Change | Resolved snapshots |
| --- | --- |
| Draft save or autosave, including over a live doc | none |
| Create published, publish, restore from trash | new doc |
| Update of a public doc (incl. rename, category move) | new doc and previous doc |
| Unpublish, trash, hard delete of a public doc | last public doc |

Draft save over a live doc vs. unpublish (synthesizer's call): Payload does not pass the
`draft` flag to `afterChange`, and both cases arrive as previous `published`, new `draft`. They
differ in storage: a draft save skips the main-row write (`isSavingDraft`,
`collections/operations/utilities/update.js:29,236`), an unpublish writes the main row. In that
ambiguous case only, the hook reads the main row with `req.payload.db.findOne` (same `req`, so
same transaction, no draft): main `_status === "published"` means a draft save, resolve nothing;
otherwise it is an unpublish, resolve the previous doc. One extra read, only on that transition.
Collections with `localizeStatus` (per-locale `_status` maps) are not handled by the default
predicate in v1; consumers pass `isPublic`. README states this.

Rules run once per resolved snapshot with `doc` set to that snapshot; results are unioned and
deduplicated. This covers old slug and old parent category. `previousDoc` is normalized to
`undefined` on create (Payload passes `{}`, `create.js:285`) and on delete. Runtime checks
`collection.slug === slug` (or `global.slug`) before calling rules.

Locales (synthesizer's call): the package never re-reads documents per locale. `Ctx` carries
`locale` (the request locale; the default locale when omitted; `null` when localization is off;
`"all"` passed through as is, in which case localized fields of `doc` are locale maps, and the
README says so) and `locales` (all configured locale codes, `[]` without localization). A save in
one locale can stale other locales through non-localized fields, so rules that build
locale-scoped tags should emit them for `locales`, and the README example does exactly that:

```ts
tags: ({ doc, locales }) => locales.map((l) => `product:${l}:${doc.slug}`)
```

Projects whose slug is not localized can use locale-free tags and ignore both fields.

Skip flag: `req.context.skipRevalidate === true` makes the hooks no-ops for that operation.

### Delivery: per-transaction batching

- Hooks only resolve and collect targets, then return. They never await the network and never
  throw into the save.
- Batches are keyed by `(req, transactionID)` in an internal `WeakMap`. The first hook in a
  transaction starts one detached waiter; it flushes once `req.transactionID` is cleared (both
  `commitTransaction` and `killTransaction` delete it). After a rollback, a send is harmless:
  the cache rebuilds from unchanged data.
- No transaction (`disableTransaction`, adapters without transactions): flush on the next
  microtask.
- Wait cap 5 s: on timeout, drop the batch and log a warning (an early send could refill stale
  data).
- `runJobs` isolates `req.transactionID` per job (`queues/operations/runJobs/index.js`); keying by
  `req` identity keeps parallel jobs apart. With `bulkOperationsSingleTransaction`, each
  per-document transaction flushes on its own.
- Every flush and every `send()` goes through one sender: deduplicate, split into chunks of at
  most 50 targets and 8 KiB UTF-8 body, POST each chunk with timeout and retries.
- Bulk jobs that want one request use `context: { skipRevalidate: true }` and then
  `await revalidator.send(...)`.
- `flush()` awaits all waiters and in-flight sends (loop until empty), bounded by the wait cap;
  used by tests, CLI scripts and Next.js `after()` / `waitUntil`.

Worked example (calculated, not measured): bulk edit of 50 products in one transaction yields one
batch of about 51 unique tags, sent as 2 POSTs instead of 50, with no added delay.

### Wire format

```
POST {url}{endpoint}
content-type: application/json
x-revalidate-timestamp: <unix seconds>
x-revalidate-signature: <base64url HMAC-SHA256 of `${timestamp}.${rawBody}`>   (signed mode only)
x-trace-id: <from traceHeaders()>

{ "tags": ["products", "product:fa:میز"], "paths": [{ "path": "/shop/%D9%85%DB%8C%D8%B2", "type": "page" }] }
```

Base: nexload-e-commerce format, minus the nonce (no replay store; timestamp window ±60 s bounds
replay). Signature covers the exact raw body bytes. Paths are sent percent-encoded as Next.js
expects; tags are sent as UTF-8 strings.

### Receiver

```ts
// apps/web/src/app/api/revalidate/route.ts
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

export const POST = createRevalidateHandler({ secret: env.WEB_REVALIDATION_SECRET });
// or, Docker-internal with the route blocked at the public proxy:
export const POST = createRevalidateHandler({ allowUnsigned: true });
```

```ts
type ReceiverOptions =
  ({ secret: string | readonly string[]; allowUnsigned?: never }
   | { allowUnsigned: true; secret?: never })
  & { logger?: Logger }
```

- Neither `secret` nor `allowUnsigned` (including `secret: undefined` from a missing env var):
  throw at handler creation.
- `secret` array: accept any listed key (rotation overlap). Timing-safe comparison.
- Checks in order, all before any cache call: method POST, JSON content type, body ≤ 8 KiB
  measured in bytes (413), signature and timestamp ±60 s when signed (401), schema and ≤ 50
  targets (400), every tag and path matches the safe pattern (400). A batch with one invalid
  target revalidates nothing.
- Then `revalidateTag(tag, "max")` for each tag and `revalidatePath(path, type)` for each path.
- Response `200 { revalidated: { tags, paths } }`. Sender treats 400/401/413 as non-retryable.
- Logs with `resolveTraceId(req.headers)`.

Security: in `allowUnsigned` mode anyone who reaches the route can force cache churn and push
load onto the database. The README must show how to block `/api/revalidate` at Traefik, Nginx and
Caddy, and how to check that a public POST returns 403/404 while the CMS still reaches the
internal URL.

### Logging

`@nexload-sdk/logger` child `{ module: "payload-revalidate" }`. Events:
`revalidate.batch.flushed`, `revalidate.request.sent`, `revalidate.request.retried`,
`revalidate.request.failed`, `revalidate.batch.dropped`, `revalidate.request.rejected`
(receiver), `revalidate.request.handled` (receiver). Fields: `collection`/`global`, `id`,
`tagCount`, `pathCount`, `attempt`, `durationMs`, `outcome`, errors under `err`. Sender adds
`traceHeaders()` to outbound requests.

`enabled: false`: one debug log at creation; hooks and `send()` do nothing.

### Testing (gates v1)

- `./testing`: `createTestRevalidator()` returns `{ revalidator, calls, clear }`, same API,
  records batches instead of sending; follows `@nexload-sdk/logger/testing`.
- Wire contract fixture: sender output verifies in the receiver with a Persian tag and an encoded
  Persian path; an 8 KiB limit measured in bytes; a valid target followed by an invalid one
  produces zero cache calls.
- Database-backed integration tests (SQLite, plus Postgres where the repo has a fixture): the
  receiver reads through an independent connection and sees committed data; a forced rollback
  sees the original data; nested writes in one transaction produce exactly one batch; slug
  rename sends old and new tags; draft save and autosave over a live doc send nothing; unpublish
  sends the previous doc's tags; trash sends the last public tags.
- `transactionID` may be a `Promise` while the transaction starts (`utilities/initTransaction.js:17`);
  the waiter awaits it before polling for its removal.
- `flush()` called from inside a hook of a still-open transaction cannot complete that batch
  (the commit waits on the hook). It returns after the wait cap with a warning; README says never
  call `flush()` from a hook. A test covers the bounded return. (Synthesizer's call.)

### Docs

Package `README.md` and `docs/packages/payload-revalidate` guide in the same change: setup,
collection and global examples, composition with existing hooks, bulk job pattern, Docker vs
public deployment, proxy block snippets, shared tag map pattern, runtime constraints
(Node sender, Next.js receiver, `next` optional peer). Update
`docs/architecture/PROJECT-KNOWLEDGE-BASE.md` package inventory.

## Companion work in the same effort: Persian search

User decision (2026-11-28): ship with the payload-revalidate implementation, but in the packages
that own it (`@nexload-sdk/persian` and `@nexload-sdk/payload-fields`), not in
`payload-revalidate`. Its own plan tasks, its own changesets. Evidence and reasoning:
[SYNTHESIS-ROUND3.md](../../research/recurring-patterns/SYNTHESIS-ROUND3.md#a-persian-search).

Need: a query typed with Arabic Yeh/Kaf, Persian or Arabic-Indic digits, ZWNJ or a space finds
the same rows, and `%`, `_`, `\` in user input match literally.

Verified facts:

- Payload Postgres 3.85 (`@payloadcms/drizzle/dist/queries`): `like` splits the value on `' '`
  and ANDs one `ILIKE '%word%'` per word (`parseParams.js:183-184`); `contains` is one
  `ILIKE '%value%'` (`sanitizeQueryValue.js:203-213`). Neither escapes `%`, `_`, `\`, and the
  word count is unbounded. PostgreSQL's default LIKE escape character is `\`, so a value escaped
  with `\` works through Payload operators without an `ESCAPE` clause. SQLite has no default
  escape character, so the literal-wildcard guarantee is Postgres-only; README says so.
- `toSearchKey` bug (run from source): `"میز ‌ تحریر"` gives `"میز   تحریر"`, and `"‌"`
  gives `" "`. Whitespace is collapsed and trimmed before ZWNJ turns into a space.

### `@nexload-sdk/persian/text`

- Fix `toSearchKey`: collapse whitespace and trim after diacritic removal and ZWNJ to space.
  Patch release; changeset says stored keys built with the old output must be rebuilt.
- `escapeLikePattern(value: string): string`: prefixes `\`, `%`, `_` with `\`. No wildcards
  added. For raw SQL the caller writes `LIKE $1 ESCAPE '\'`.
- `toSearchQuery(input, { maxTokens = 8 }?): string`: `toSearchKey`, split on spaces, drop
  duplicates, keep the first `maxTokens`, escape each token, join with `' '`. Returns `""` for
  blank input (the caller skips the filter). Made for Payload `like`.
- `toSearchIndexText(...values): string`: `toSearchKey` of each value, joined with `' '`. For each
  token that held a ZWNJ in the source it also appends the joined form, so `می‌توان` indexes as
  `می توان میتوان` and a query typed without the half-space still matches. Index side only.

### `@nexload-sdk/payload-fields`

- `searchKeyField({ name, sources, localized? }): TextField`: hidden, read-only in admin,
  `index: true`. `beforeChange` writes `toSearchIndexText` of the source fields, reading
  `data[source] ?? originalDoc?.[source]` so a partial update never blanks the key, and
  overwrites any client-supplied value. Lives in `payload-fields` (Payload persistence), not in
  `payload-schema` (it must stay out of Zod create/update DTOs).

### Stays in projects (documented in README, not code)

- `pg_trgm` extension and `GIN (<column> gin_trgm_ops)` index migration (Payload `index: true`
  creates only a B-tree, which does not serve `%word%`).
- Backfill: deploy column and hook first, backfill in bounded restartable batches per locale,
  verify missing and stale keys, then switch reads (expand, migrate, verify).
- Ranking, cross-collection denormalization, tenant and publication filters.

### Usage

```ts
// collection
fields: [{ name: "title", type: "text" }, searchKeyField({ name: "searchKey", sources: ["title", "sku"] })]

// query
const q = toSearchQuery(input)
if (q) where.and.push({ searchKey: { like: q } })
```

### Tests (gate)

Unit: Yeh/Kaf, Persian and Arabic-Indic digits, ZWNJ next to spaces, ZWNJ-only input, literal
`%`, `_`, `\`, token cap. Integration on the existing SQLite and Postgres fixtures: a partial
update keeps the key, a client-supplied key is overwritten, `like` with an escaped `%` matches
only a literal `%` on Postgres.

## Left to the builder

- Exact safe patterns for tags and paths (must accept Persian letters and digits, reject control
  characters and whitespace).
- Retry backoff timing and jitter.
- Internal module layout and file names.
- How `locales` is read from `req.payload.config.localization`.
- How to reuse the SQLite and Postgres fixtures in `packages/payload-schema/tests/integration/`;
  SQLite is required, Postgres where the fixture runs in CI.
- Changeset content.
