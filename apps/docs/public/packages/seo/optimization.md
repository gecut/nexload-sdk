# seo — Optimization

Production choices for @nexload-sdk/seo.

**Topic:** optimization
**Package:** `@nexload-sdk/seo` v2.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seo/optimization/
## Size of a sitemap

One sitemap file may hold at most 50,000 URLs. `createSitemap` logs `seo.sitemap.size_warning` from 45,000 entries on and does not split. For more, write one route for each part, each with its own sources, and name all files with `createRobots({ site, sitemaps: [...] })`.

`createSitemap` reads its sources at the same time and the pages of one source one after the other. So two slow collections as two sources are faster than one source for both. The slowest source decides how long the sitemap takes, so give each read a timeout.

## Page size of a sitemap source

A source with more than 1,000 pages fails, and by default a failed source fails the sitemap. In your `/api/seo/sitemap/:source` endpoint, `limit: 100` gives room for 100,000 documents. A limit of 10 makes many requests, and one query with `limit: 5000` can run into a timeout.

## Cached reads

The recipes read the CMS in functions with `"use cache"`, a tag and `cacheLife("hours")`. The routes themselves wait for a request with `connection()`. So `/sitemap.xml` and `/robots.txt` have the site URL of the running server, and a request costs no CMS read while the entries are fresh. Revalidate the tags after a change with `@nexload-sdk/payload-revalidate`; the [guides](./guides/#cache-ownership) list them.

If you put the whole sitemap in one `"use cache"` function, keep the default `onSourceError`. `"skip"` would store a partial list for the whole lifetime of the entry.

## One lookup for each page

`generateMetadata` and the page both need the route and the settings. With `cacheComponents`, the cached functions of the recipe share the entry. Without it, wrap them in `cache` from `react`, because a `fetch` with a `signal` is not deduplicated. Use `resolveMetadata` in `generateMetadata` and `resolveJsonLd` in the page, so that each half is built once.

## Writes in the CMS

* An autosave or another draft save reads five columns of the public row, not the whole document.
* A public save reads the full row, because `path` and `freshness` can use any field. It writes a second time only if a `freshness` field changed.
* List in `freshness` only fields that a reader sees. Each name costs a comparison and can move `lastModified` in the sitemap.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/README.md) · [Integration guide](https://github.com/gecut/nexload-sdk/blob/main/docs/packages/seo/README.md) · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/seo/SKILL.md).
