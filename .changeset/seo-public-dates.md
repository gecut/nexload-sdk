---
"@nexload-sdk/seo": major
---

Keep the given or original date of imported and older documents.

| | Before | After |
| --- | --- | --- |
| `publishedAt` or `contentUpdatedAt` in a call with `overrideAccess: true` | replaced by the current time | kept, if no date is stored |
| `publishedAt` or `contentUpdatedAt` from another caller | ignored | ignored |
| A published document that is older than the plugin | `publishedAt` stays `null` | gets its `createdAt` at the next public save |

**Documents that are older than the plugin.** Nothing changes at the upgrade. A published document without `publishedAt` gets its `createdAt` at its next public save. Until then, the sitemap has no `lastmod` for it, and the JSON-LD no `datePublished`. To fill all of them at once, run this script with the new CMS:

```ts
// Or the date of your old system. It must return a date for every post, or the loop does not end.
const originalDate = (post: { createdAt: string }) => post.createdAt;

for (;;) {
  const { docs } = await payload.find({
    collection: "posts",
    where: { and: [{ publishedAt: { exists: false } }, { _status: { equals: "published" } }] },
    depth: 0,
    limit: 100,
    overrideAccess: true,
  });
  if (docs.length === 0) break;
  for (const post of docs) {
    await payload.db.updateOne({
      collection: "posts",
      id: post.id,
      // `updatedAt: null` keeps the stored value. Without it, the database sets the current time.
      data: { publishedAt: originalDate(post), updatedAt: null },
      returning: false,
    });
  }
}
```

- Do not use `payload.update` for this. It starts from the newest version, so a pending draft would replace the published content and the page would go offline.
- For a collection without drafts, leave out the `_status` filter.
- No hook runs, so revalidate the cached pages afterwards. The admin shows the date after the next save of the document.
- `updatedAt: null` is tested on Postgres and SQLite, not on MongoDB.

The script does not select three groups:

- **Documents that you imported with version 1.** They have the time of the import as both dates. A stored date is never replaced, also not by `payload.update` with `overrideAccess: true`. Use the same `payload.db.updateOne` call with a filter of your own, for example the time range of the import, and put both dates in `data`.
- **Documents that were already unpublished when the plugin came.** Their next publish sets the current time. To keep the old date, write `publishedAt` and `contentUpdatedAt` in the same way.
- **Documents in the trash.** `payload.find` leaves them out. Add `trash: true` to the call.

An import can now give the date:

```ts
// The Local API has `overrideAccess: true` by default. Before, both dates were the time of the import.
await payload.create({ collection: "posts", data: { ...post, publishedAt: post.date, _status: "published" } });
```

Remove `publishedAt` and `contentUpdatedAt` from trusted calls that send them without a reason. Before, they had no effect.
