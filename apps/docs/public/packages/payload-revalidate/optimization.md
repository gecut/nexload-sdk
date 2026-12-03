# payload-revalidate — Optimization

Production choices for @nexload-sdk/payload-revalidate.

**Topic:** optimization
**Package:** `@nexload-sdk/payload-revalidate` v1.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-revalidate/optimization/
## Keep hooks non-blocking

Hooks enqueue targets per transaction and return immediately. Never call `flush()` or `send()` inside a collection or global hook; `flush()` deadlocks until the 5000 ms wait cap expires, and `send()` posts before transaction commit and throws on failure.

## Batch bulk updates with skipRevalidate

For bulk updates or deletes, pass `context: { skipRevalidate: true }` to suppress per-document hooks and the 5000 ms transaction wait cap, then call `await revalidator.send({ tags, paths })` once after the owning transaction commits.

## Scope tags across locales

Because a save in one locale can stale other locales via non-localized fields, emit tags across `ctx.locales` using a non-localized identifier such as `doc.id`, and share a single `as const` `CACHE_TAGS` map between Payload and Next.js.

## Avoid maxPerDoc: 1 on versioned collections

Recovering the prior published snapshot when `previousDoc` is a draft requires at least two retained versions. Keep `versions.maxPerDoc` above `1` on collections and globals that use drafts.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-revalidate/src/index.ts) · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-revalidate/SKILL.md).
