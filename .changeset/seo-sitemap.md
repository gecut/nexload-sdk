---
"@nexload-sdk/seo": major
---

Fail the sitemap when a source fails, read the sources at the same time, and pass the signals of Next.js through.

| | Before | After |
| --- | --- | --- |
| A sitemap source fails | the entries of the other sources are returned, one `warn` | `createSitemap` throws `Sitemap sources failed: <names>` with the error as `cause` |
| `notFound()`, `redirect()` or `connection()` in a source | a failed source | reaches Next.js |
| Reads of the sources | one source after the other | all sources at the same time, the pages of one source one after the other |

A cached or prerendered sitemap keeps what `createSitemap` returns. Before, Next.js could store a sitemap with missing pages as a complete one. Now the error keeps the old entry, or fails `next build`.

What to do:

- Let the default stand for a sitemap that is cached or prerendered. Only for a sitemap that is made for each request, you can bring the old way back:

  ```ts
  createSitemap({ site, sources }); // before: skips a failed source
  createSitemap({ site, sources, onSourceError: "skip" }); // after: the same
  ```

- An alert on `seo.sitemap.source_failed` sees nothing with the default. Watch the failed requests of `/sitemap.xml`, or the errors in `onRequestError`.
- If `next build` now fails because the CMS is not reachable, put `await connection()` in the route.
- Give each read a timeout. A source that never answers holds the whole sitemap.
- If your CMS cannot take the reads of all sources at once, put them in one source.
- Update `@nexload-sdk/logger` to the major of this release together with this package.

Above 50,000 entries, `seo.sitemap.size_warning` says that the sitemap is over the limit.
