---
"@nexload-sdk/payload-revalidate": major
---

A document that is deleted, unpublished, trashed or renamed leaves its old URL on the next request, when the tags of its page hold its `id` or `slug`. Before, the old page could stay until the cache time ended. Localized slugs need tags with the `id`, tags from other fields need a rule, and prebuilt pages need a setting: all are below.

| | Before | After |
| --- | --- | --- |
| Removed document, or the old URL after a rename | Stayed until its `revalidate` time | Gone on the next request, which waits for the new page. For a slug from `generateStaticParams` it depends on `partialPrefetching`, see below |
| Tags in the receiver | `revalidateTag(tag, "max")` for every tag | `{ expire: 0 }` for the tags that expire, `"max"` for the others |
| `/shop/[slug]` without a `type` | Was sent and did nothing | Dropped with a warning in a hook, `TypeError` in `send()` |

These tags expire without a rule: the ones that name the `id` or `slug` of a removed document, or the `id` or old slug of a renamed one. `product:12` names `12`, and `product:121` does not. All others stay on `"max"`.

**Check your localized slugs.** A rule gets the slug of the request locale only, but a publish over a draft and the restore of a version can change the slugs of all locales. Tags with the `id` expire then, and tags with the slug of another locale do not. Build the tags of all locales from the `id`: ``locales.map((locale) => `product:${locale}:${doc.id}`)``.

**Check your shared tags.** A tag such as `tenant:1:catalog` names the ID `1`. It expires when document `1` is deleted or renamed, and the next visitor of each page with that tag waits. Join such parts: `tenant1:catalog`.

**Check the source of your URLs.** If a tag comes from another field than `id` or `slug`, name it in the new rule `expire`:

```ts
// before
revalidator.hooks("products", { tags: ({ doc }) => [`item:${doc.code}`] });
// after
revalidator.hooks("products", {
  tags: ({ doc }) => [`item:${doc.code}`],
  // Covers a removed product and a changed code. The next visitor then waits at each change.
  expire: ({ doc }) => [`item:${doc.code}`],
});
```

**Add a `type` to a route pattern:**

```ts
paths: ["/shop/[slug]"]; // before
paths: [{ path: "/shop/[slug]", type: "page" }]; // after
```

**Deploy order: either order works, web first is better.** An old CMS with a new web app works as before. A new CMS with an old web app works too: the old receiver ignores the new field `expire`, so a removed page stays until its cache time ends. The new behaviour starts when both sides run the new version, and each side can be rolled back alone.

**One step has an order, for pages with `generateStaticParams`.** With `cacheComponents: true`, a prebuilt page that reads `params` inside `<Suspense>` keeps its build content after an `expire` when `partialPrefetching` is unset. With version 1 it was old for one more read. If your web app has such pages, do one of the two before the new CMS version starts to send `expire`:

- Deploy the web app with `partialPrefetching: true` in `next.config`. The old page is then shown at most once.
- Or leave the option unset, and let the rules of the new CMS version return the typed pattern next to the tag: `paths: [{ path: "/product/[slug]", type: "page" }]`.

Do not combine the two. The typed pattern with `partialPrefetching: true` gives HTTP 500 on a page that reads `params` at the top. The section "Prebuilt pages" in the README has the measured results.

New:

- `Rules.expire` and `Targets.expire` name more tags to expire at once, such as a price. They add to the default.
- `ctx.removed` is `true` when no version of the document is public after the write.
- The receiver remembers the last 1,000 expired tags of the process, because a later `"max"` on the same tag would show the old entry again.
- The answer of the receiver lists the expired tags, and its log entries have `expireCount`. New reasons for a `400`: `invalid_expire` and `unreadable_body`. A body that fails while it is read no longer throws out of the handler.
