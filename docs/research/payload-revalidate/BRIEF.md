# Brief: `@nexload-sdk/payload-revalidate` — idea round

You are a senior reviewer. Read this brief, then the docs named in "Project goal". Run the
`superpowers:brainstorming` mindset (understand the why first, then ideas), but do NOT ask
the user questions: produce ideas directly. Read-only: do not edit any file.

## Project goal (from the docs)

Read `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` (sections "The Nexload Modular Monolith
Connection" and "Why the SDK Exists"), `docs/README.md`, and `AGENTS.md`.
Summary: nexload-sdk extracts reusable primitives and operational components that were
duplicated or tightly coupled across apps of the Nexload modular monolith
(`apps/web` Next.js App Router with Cache Components, `apps/api` Bun + oRPC, `apps/cms`
Payload CMS + PostgreSQL). Packages are independently installable, work in any
Node/Bun/Next/Payload project, and compose well inside the Nexload architecture. Logging must
use `@nexload-sdk/logger` (never `console.*`). Existing related packages: `payload-hooks`
(logging/audit hooks), `payload-preset`, `payload-operations`, `payload-schema`,
`healthcheck-next`, `healthcheck-payload`.

## Problem

Every Payload + Next.js project re-implements "a doc changed in the CMS, so revalidate the
affected pages/tags on the web app". The three local implementations have drifted apart and
carry bugs. Goal of the package: a project wires this in about 10 lines, safe and correct by
default.

## Evidence (verified in source, `~/Codes`)

### choobinooo.ir (fullest implementation)
- Sender `revalidateWeb(data)` in `packages/core/src/utilities/revalidate-web/index.ts`.
  Body `{ tag?, tags?, path?, paths?: {path, type?: "layout"|"page"}[], type?, timestamp, nonce }`.
  HMAC-SHA256 hex in header `x-choobinoo-signature` over canonical JSON
  (`packages/cache-factory/src/revalidation.ts`). Env `CHOOBINOO_INTERNAL_WEB_URL`,
  `CHOOBINOO_WEB_REVALIDATION_SECRET`. 3 attempts, backoff `100 * 2 ** attempt` ms, retry on
  network error or 408/429/5xx. **fetch has no timeout** (verified).
- Wrapper `catalogRevalidationHook(subject)` / `revalidateCatalogMutation({subject, logger})`
  in `revalidate-web/catalog.ts`; catches and `logger.warn`s.
- Awaited in product/category hooks and the `syncCatalogFacetCounts` job; fire-and-forget
  (`void (async () => ...)()`) in review afterChange.
- Skip flag: `req.context._disableHooks` (set by bulk job, which then sends one request).
- Tags are coarse constants (`catalog`, `products`, `categories`, `tags`, `faqs`,
  `testimonials`, `product-types`, `landing`, `custom-order`, `sitemap`) in
  `packages/cache-factory/src/tags.ts`. No per-doc tag, no previousDoc slug handling, no draft
  handling.
- Receiver `apps/web/src/app/api/revalidate/route.ts`: 503 if secret unset, in-memory rate
  limit 60/min, timing-safe HMAC with ±5 min skew, in-memory nonce replay set (max 1000),
  max 20 tags/paths, safe tag/path checks, `revalidateTag(tag, "max")`,
  `revalidatePath(path, type)`, returns `{ ok, revalidated }`.

### faralist.com (not Payload; BullMQ worker)
- Sender `apps/worker/src/jobs/revalidation.job.ts`: body `{ target: "shell"|"catalog", slug,
  path }`, `Authorization: Bearer CATALOG_REVALIDATION_SECRET`, `AbortSignal.timeout(10000)`,
  no retry, throws on !ok. Sends a second request for `oldSlug` on slug change. Also deletes
  Redis keys `faralist:cache:cat:v1:<slug>`. Uses `console.warn`.
- Receiver `apps/catalog/src/app/api/internal/revalidate/route.ts`: timing-safe Bearer,
  1024-byte body cap (413), zod validation, path-only `revalidatePath`, returns 202.

### nexload-e-commerce (reference Nexload architecture)
- **No sender in `apps/cms`** (verified); only env `WEB_INVALIDATION_URL`,
  `WEB_REVALIDATION_SECRET` (default `"development-only-change-me"`, also in web env).
- Receiver `apps/web/src/app/api/revalidate/route.ts`: headers `x-invalidation-timestamp`,
  `x-invalidation-nonce`, `x-invalidation-signature`; HMAC-SHA256 base64url of
  `${timestamp}.${nonce}.${body}`; ±60 s skew; in-memory replay cache; timing-safe.
  Body = `cacheInvalidationEventSchema` (`packages/contracts/src/cms/index.ts`):
  `{ action: created|updated|deleted, entity: category|content|product, id?, slug?,
  affectedParents: string[] }`. Receiver derives tags: `catalog`, `products` (product),
  `${entity}:${slug}`, plus affectedParents. `revalidateTag(tag, "max")`. Web uses
  `"use cache"` + `cacheTag`.

### Cross-project risks
- Two incompatible HMAC wire formats.
- In-memory nonce/rate-limit stores are per-replica (ineffective with several web pods).
- No fetch timeout (choobinoo) blocks Payload saves when web is slow.
- Weak default secret (e-commerce).

## Proposed solution (approved direction by the user)

Approach A: the sender (CMS) sends final tags/paths; the receiver is generic.
Package `@nexload-sdk/payload-revalidate`, two subpaths: root (sender, Node/Payload) and
`/next` (receiver, `next` as optional peer). Out of scope: queues, Redis, rate limiting,
nonce store.

```ts
// 1. sender, once
export const revalidator = createRevalidator({
  url: env.WEB_INTERNAL_URL, secret: env.WEB_REVALIDATION_SECRET, logger,
  // defaults: timeout 3s, retry 2x on 408/429/5xx, endpoint /api/revalidate
});

// 2. collection hooks: afterChange + afterDelete
hooks: {
  ...revalidator.hooks({
    tags: ({ doc }) => ["products", `product:${doc.slug}`],
    paths: ({ doc }) => [`/shop/${doc.slug}`],
  }),
}
// auto: also called with previousDoc (slug change => old + new tags), delete sends doc tags,
// drafts skipped (only published or published->unpublished), fire-and-forget by default.

// 3. globals
hooks: { ...revalidator.globalHooks({ tags: ["layout"], paths: [{ path: "/", type: "layout" }] }) }

// 4. bulk: skip then one call
await payload.update({ ..., context: { skipRevalidate: true } });
await revalidator.send({ tags: ["products", "categories"] }); // awaited, throws

// 5. receiver
export const POST = createRevalidateHandler({ secret: env.WEB_REVALIDATION_SECRET, logger });
// HMAC + timestamp ±60s, body <= 8KB, <= 50 tags, safe patterns,
// revalidateTag(tag, "max"), revalidatePath(path, type)

// 6. web: "use cache"; cacheTag("products", `product:${slug}`)
// 7. web down: doc still saves; WARN log with collection, id, tags, attempts, error
// 8. optional README pattern: shared tag map in a contracts package
```

## Your task

Propose **complementary ideas** that bring this package closer to the project goal. For
EACH idea give:

1. **Name** (short).
2. **Need / reasoning (mandatory):** which concrete need it serves, with evidence from the
   data above or the docs (cite project/file). No evidence => drop the idea.
3. **Usage example:** a short code snippet in the style above showing how a consumer uses it.
4. **Cost / risk:** what it adds to surface or complexity; does it break "minimal"?
5. **Verdict:** must-have for v1, later, or reject — and why.

Also list **ideas you considered and rejected**, with one line why each. Look for gaps:
correctness edge cases (locale, relationships/parents, trash/soft-delete, versions, autosave,
publish scheduling, transactions/rollback), DX (typing tags, testing, dev mode without web,
dry-run), ops (observability, health, multi-replica), security (secret rotation, key ids),
and fit with other nexload-sdk packages. Keep it under 1200 words. Output markdown.
