# `@nexload-sdk/payload-revalidate` — round 2 synthesis (2026-11-26)

Sources: Codex (`gpt-6.2-astra`, low) and Antigravity (Gemini 4 Hydrogen, xhigh), both given
[BRIEF-2.md](./BRIEF-2.md). Claims checked against Payload 3.86 and Next.js 16.2 source.

## Verified facts

- `create` passes `previousDoc: {}` (`collections/operations/create.js:285,300`); delete has none.
- `DataFromGlobalSlug` exists (`globals/config/types.d.ts:10`) next to `DataFromCollectionSlug`,
  `CollectionSlug`, `GlobalSlug`, `TypedLocale`.
- Bulk `update` opens one transaction for all documents (`collections/operations/update.js:30,240`)
  unless the adapter sets `bulkOperationsSingleTransaction` (then per document, `:143-192`).
- `runJobs` isolates `req.transactionID` per job via `isolateObjectProperty`
  (`queues/operations/runJobs/index.js`).
- Next.js sets `x-forwarded-host` and `x-forwarded-for` on every request
  (`next/dist/server/base-server.js:574,577`). Rejecting requests by forwarded headers is
  therefore unusable (Antigravity T2 defense rejected).

## Decisions

### T1 — typed on Payload generated types (v1, both agree)

```ts
hooks<S extends CollectionSlug>(slug: S, rules: Rules<DataFromCollectionSlug<S>>): {
  afterChange: CollectionAfterChangeHook[]; afterDelete: CollectionAfterDeleteHook[]
}
globalHooks<S extends GlobalSlug>(slug: S, rules: Rules<DataFromGlobalSlug<S>>): {
  afterChange: GlobalAfterChangeHook[]
}
type Rules<D> = {
  tags?: string[] | ((ctx: Ctx<D>) => string[])
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[])
  isPublic?: (doc: D) => boolean
}
type Ctx<D> = { doc: D; previousDoc?: D; locale: TypedLocale; operation: "create" | "update" | "delete"; req: PayloadRequest }
```

- Runtime guards `collection.slug === slug` (config arrays erase slug identity).
- `previousDoc` normalized to `undefined` on create and delete.
- `locale: "all"` expands to configured locales; omitted uses default; `null` without localization.
- Without generated `payload-types.ts`: slugs are `string`, `doc` is `JsonObject & TypeWithID`;
  compiles, no inference.

### T2 — optional secret with explicit unsigned mode (v1)

Codex design kept: discriminated union, no silent fallback.

```ts
type ReceiverAuth =
  | { secret: string | readonly string[]; allowUnsigned?: never }
  | { allowUnsigned: true; secret?: never }
```

- Missing both throws at handler creation (catches a lost env var).
- Body and target caps apply in both modes.
- Unsigned mode requires blocking `/api/revalidate` at the public proxy; README gives
  Traefik/Nginx/Caddy snippets and a "public POST returns 403/404" check.
- Sender: `secret` optional; when set, signs. No minimum length or placeholder check (user
  decision: secret is not mandatory policy).

### T3 — per-transaction batching (v1); debounce and durable queue rejected

- Internal `WeakMap<req, Map<transactionID, Batch>>`. Hooks only collect targets and return.
  One detached waiter per transaction flushes after `req.transactionID` clears, deduped and
  chunked (≤ 50 targets / ≤ 8 KiB UTF-8 per POST).
- No transaction: flush on next microtask.
- Wait cap (5 s): drop and warn (early send could refill stale data).
- Zero new public options.
- Example: bulk edit of 50 products in one transaction = 1 batch, ~51 unique tags,
  2 POSTs instead of 50, no added stale window.
- Time-window debounce: rejected (adds 250–1000 ms stale window, per-replica, lost on exit;
  explicit `skipRevalidate` + `send()` covers bulk jobs).
- Payload Jobs / outbox: not in this package (belongs to planned outbox module).

### T4 — forced by T3

- `revalidator.flush(): Promise<void>` drains waiters and in-flight sends, never throws. Used by
  tests, CLI scripts, and serverless `waitUntil`/`after()`. (Antigravity)
- DB-backed integration tests gate v1: commit visibility, rollback visibility, batch count,
  bounded wait so an accidentally awaited hook fails fast. (Codex)
