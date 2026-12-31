# payload-revalidate — Optimization

Production choices for @nexload-sdk/payload-revalidate.

**Topic:** optimization
**Package:** `@nexload-sdk/payload-revalidate` v2.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-revalidate/optimization/
## Keep hooks non-blocking

Hooks add targets to the batch of the transaction and never wait for a request. Install `afterCommitPlugin()`, so a long transaction keeps its batch and a rollback sends nothing. Never call `flush()` or `send()` in a hook: without the plugin `flush()` holds up the save for 5 s, and `send()` posts before the commit and throws on failure. For a raw SQL write use `enqueue(req, { tags })`.

## Expire only what must not be shown once more

A tag in `expire` makes the next visitor wait, and once it has expired it does so at each later change. The tags of a removed or renamed document expire without a rule. Add a price or a stock tag to `Rules.expire`, and leave large lists on the default. Give shared tags no bare ID or slug of another thing: `tenant:1:catalog` expires when document `1` is deleted or renamed.

## Set partialPrefetching for prebuilt pages

A page from `generateStaticParams` that reads `params` inside `<Suspense>` can keep its build content after an expiry when `partialPrefetching` is unset. Set `partialPrefetching: true` in `next.config`, or see the other way out in [Prebuilt pages](../guides/#prebuilt-pages).

## Batch bulk updates

With `afterCommitPlugin()` one transaction gives one batch. When one shared tag can stand for thousands of documents, pass `context: { skipRevalidate: true }` and call `await revalidator.send({ tags })` once after the commit.

## Scope tags across locales

Because a save in one locale can stale other locales via non-localized fields, emit tags across `ctx.locales` using a non-localized identifier such as `doc.id` (a rename in any locale expires such a tag, so the page of the old slug goes), and share a single `as const` `CACHE_TAGS` map between Payload and Next.js.

## Keep enough versions

After draft saves the hook reads the last published version to find the old tags. Set `versions.maxPerDoc` well above the number of drafts that you save between two publishes. The warning `revalidate.version.pruned` shows that it was too small.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/index.ts) · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-revalidate/SKILL.md).
