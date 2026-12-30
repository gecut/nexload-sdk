# Migrate from v1 to v2

The entries and the names stay. What changes is what a failed sitemap source does, how URLs, names and dates are written, and how redirects are stored. The `redirects` collection gets a new column.

## Order

1. Update Node.js, Payload, Next.js and React to the ranges in the `package.json` of the package. Update the other `@nexload-sdk/*` packages, above all `logger`, to the majors of the same release.
2. CMS: do "CMS" below. Create the database migration, start the CMS once on a copy of the database, then deploy: run the migration first, then start the new CMS.
3. Web app: do "Web app" below and run `next build` without `SITE_URL` and `CMS_URL`.
4. Run the scripts of "Scripts" with the new CMS.
5. Check the result. See "Check".

The web app and the CMS can be deployed in any order. The JSON of the endpoints only gained optional fields.

## CMS

| | Before | After |
| --- | --- | --- |
| Unknown name, `join` or `virtual` field in `freshness` | accepted, the date never moves | Payload does not start |
| `redirects: true` | no field of its own | hidden checkbox `seoAutomatic` in `redirects` |
| `from` of a redirect | stored as typed | stored as the lookup key |
| `toRedirectKey("/blog/c%23")`, the same for `%3F` and an encoded space at the end | `/blog/c#` | `/blog/c%23` |
| `toRedirectKey("/a//")` | `/a/` | `/a` |
| A redirect to a deleted page, or one that the plugin wrote for another page, on the old path of a rename | kept | replaced |
| `type` required in `redirects` | each rename is refused | `"308"`, else `"301"` |
| `publishedAt` in a create with `overrideAccess: true` | replaced by the current time | kept |
| A published document that is older than the plugin | `publishedAt` stays `null` | gets its `createdAt` at the next public save |

- `freshness` takes names of top-level fields: `"content"`, not `"content.body"`.
- SQL columns: `redirects.seo_automatic`, and `_redirects_v.version_seo_automatic` if the collection has versions. Both are nullable booleans with the default `false`. Each query on `redirects` names the column, so the migration must run before the new CMS takes traffic. The old CMS works with it.
- Remove `publishedAt` and `contentUpdatedAt` from trusted calls that send them without a reason.
- Answer custom redirects in `/api/seo/route`, before `missing`:

  ```ts
  if (row?.to?.type === "custom" && row.to.url) {
    return Response.json({ kind: "redirect", location: row.to.url });
  }
  ```

## Web app

| | Before | After |
| --- | --- | --- |
| A sitemap source fails | the other sources are returned, one `warn` | `createSitemap` throws `Sitemap sources failed: <names>`; `onSourceError: "skip"` brings the old way back |
| `notFound()`, `redirect()` or `connection()` in a source | a failed source | reaches Next.js |
| `export const dynamic = "force-dynamic"` in the documented routes | required | `await connection()` |
| `/shop/a,b` in canonical, sitemap and JSON-LD | `/shop/a%2Cb` | `/shop/a,b` |
| Absolute image URL | encoded again | as written |
| `canonicalUrl: "/a/"` on `/a` | not in the sitemap, no JSON-LD | the page itself |
| `Product.name` | the meta title | the title of the document |
| Names in JSON-LD without settings | `""` | the host name |
| Custom robots rule for `*` | only the group `*` | every group that no preset blocks |

- Copy the routes from [Integration](integration.md), section 2. Read `SITE_URL` in a function, after `connection()`.
- Keep `onSourceError` at its default for a cached or prerendered sitemap. An alert on `seo.sitemap.source_failed` then sees nothing: watch the failed requests of `/sitemap.xml`.
- If `*` closes the site in the settings and a crawler with a rule of its own may still read it, add the path `/` to `allow` in that rule.
- Update tests that hold an encoded canonical or the meta title as product name.

## What to delete

| Old code | Replacement |
| --- | --- |
| Code that adds a brand, an identifier or a rating to the JSON-LD string | `brand`, `gtin`, `mpn`, `aggregateRating` and more in the product entity |
| Code that adds `openGraph.locale` to the metadata again | `toSeoSite(settings, { url, locale: "fa_IR" })` |
| `resolveSeo` in `generateMetadata` and again in the page | `resolveMetadata` and `resolveJsonLd` |
| `export const dynamic`, `revalidate` or `fetchCache` in the SEO routes | `await connection()` |
| A direct database write that sets `publishedAt` after an import | the date in the `payload.create` call |

## Scripts

Run them once, after the migration, with the config of the new CMS.

### Public dates

The script in [Integration](integration.md), section 3, fills `publishedAt` of the published documents that have none. Two groups of version 1 need the direct write with a filter of your own and both dates in `data`:

- Documents that you imported with version 1 have the time of the import as both dates, and a stored date is never replaced.
- Documents that were already unpublished when the plugin came get the time of their next publish.

### Redirects

Rows from before the upgrade have no mark, so they count as manual, also those that the plugin wrote. A rename keeps such a row and logs `seo.redirect.preserved` (`warn`) if it leads to another page.

First look at each row that has a literal `?` or `#`, or that ends in a space. Version 1 stored an encoded one like this, and such a row no longer matches:

```ts
const { docs } = await payload.find({ collection: "redirects", depth: 0, pagination: false, overrideAccess: true });
const toCheck = docs.filter(({ from }) => /[?#]|\s$/.test(from));
```

If the character belongs to the path, write it encoded, such as `/blog/c%23` or `/blog/a%20`. If the space is a typing error, do nothing: the script removes it. If it starts a query or a fragment, do nothing either: the script drops that part. Delete a row that has only a query or a fragment and no path, such as `/?p=12` or `https://<your site>/?p=12`: it matches no request, and the script neither changes nor names it.

Then store each `from` as the lookup key:

```ts
import { ValidationError } from "payload";

const { docs } = await payload.find({
  collection: "redirects",
  // A save makes a row a manual one, so leave out the rows that the plugin has marked. They have the key already.
  where: { seoAutomatic: { not_equals: true } },
  depth: 0,
  pagination: false,
  overrideAccess: true,
});
const refused = [];

for (const { id, from, updatedAt } of docs) {
  // `payload.update` starts from the newest version, so a pending draft would replace the live row.
  const newest = await payload.findByID({ collection: "redirects", id, draft: true, depth: 0, overrideAccess: true });
  if (newest.updatedAt !== updatedAt) {
    refused.push({ id, from, reason: "The row has a pending draft" });
    continue;
  }
  try {
    await payload.update({ collection: "redirects", id, data: { from }, depth: 0, overrideAccess: true });
  } catch (err) {
    // A second row with the same key, or a row whose page is gone. Change or delete it by hand.
    if (!(err instanceof ValidationError)) throw err;
    refused.push({ id, from, reason: err.message });
  }
}

payload.logger.info({ event: "seo.redirect.normalized", total: docs.length, refused }, "Redirects normalized");
```

`refused` names the rows that stay as they are. Of two rows with one key, delete one. A row whose page is gone needs a new target, or delete it. If the collection has drafts, a row with a pending draft stays too: publish the draft, which also stores the key, or revert it and run the script again.

## Check

- `next build` passes without `SITE_URL` and `CMS_URL`, and lists `/sitemap.xml` and `/robots.txt` as `ƒ`.
- `/robots.txt` names the site URL of the running server.
- `/sitemap.xml` has as many URLs as before, plus pages with a trailing slash in their canonical.
- An old path answers 308 to the right page, and a custom redirect does too. An unknown path answers 404.
- Rename a published test document twice. Both old paths lead to it.
- The log has no `seo.redirect.preserved` with `reason: "other-document"` that you did not expect.
