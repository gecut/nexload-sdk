# @nexload-sdk/seo

## 2.0.0

### Major Changes

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 5c645a5: Support `cacheComponents: true` in the documented routes, and read the site URL at request time.

  The code of the package did not need `dynamic`, but the examples exported it, and Next.js 16 refuses it with `cacheComponents: true`. Before:

  ```ts
  export const dynamic = "force-dynamic";

  export default async function robots() {
    return createRobots({ site: await getSite() });
  }
  ```

  After, with and without `cacheComponents`:

  ```ts
  import { connection } from "next/server";

  export default async function robots() {
    await connection();
    return createRobots({ site: await getSite() });
  }
  ```

  What to do:

  - Replace `dynamic` by `await connection()` in `app/sitemap.ts` and `app/robots.ts`. A page calls it in `generateMetadata` and in the component that renders the JSON-LD, inside `<Suspense>`.
  - Read `SITE_URL` inside a function, after `connection()`, and not at module level. `next build` then needs neither the site URL nor the CMS, and one image serves the URL of the server that runs it.
  - Cache the CMS reads in your own functions with `"use cache"`, `cacheTag` and `cacheLife`. The package holds no cache directive.
  - Send the 404 of an unknown address and the 308 of an old one from `proxy.ts`. A streamed page has the status 200 before it knows the answer. Set `Cache-Control: no-store` on both, or a CDN keeps the 404 after the page is published.

  The README, the guides and the `seo` skill have the full recipes. They were built and run with Next.js 16.5.3 in both modes.

- 5c645a5: Check the names in `freshness` at the start, show the page URL in the search preview, and read less in the hooks.

  |                                                                    | Before                                       | After                                                                                                   |
  | ------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
  | Unknown name in `freshness`, such as `"titel"` or `"content.body"` | accepted, and `contentUpdatedAt` never moves | Payload does not start: `[nexload-seo] collection "posts" has no top-level field "titel" for freshness` |
  | A `join` or `virtual` field in `freshness`                         | accepted, and `contentUpdatedAt` never moves | Payload does not start: the document does not store the field                                           |

  ```ts
  freshness: ["title", "content.body"]; // before
  freshness: ["title", "content"]; // after: names of top-level fields, a named tab or `meta`
  ```

  What to do:

  - Start the CMS once with the new version before you deploy it, and correct the names that it refuses.
  - `path` now also runs for the search preview of the admin, on the data of an unfinished form. If it throws, the preview shows no URL. So it must have no side effects.

  The search preview shows the URL of the page, made from `siteUrl` and `path`. Before, it had none.

  An autosave reads five columns of the public row in place of the whole document. A refused write no longer leaves the values of the document in `req.context`.

- 5c645a5: Keep the given or original date of imported and older documents.

  |                                                                           | Before                       | After                                        |
  | ------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------- |
  | `publishedAt` or `contentUpdatedAt` in a call with `overrideAccess: true` | replaced by the current time | kept, if no date is stored                   |
  | `publishedAt` or `contentUpdatedAt` from another caller                   | ignored                      | ignored                                      |
  | A published document that is older than the plugin                        | `publishedAt` stays `null`   | gets its `createdAt` at the next public save |

  **Documents that are older than the plugin.** Nothing changes at the upgrade. A published document without `publishedAt` gets its `createdAt` at its next public save. Until then, the sitemap has no `lastmod` for it, and the JSON-LD no `datePublished`. To fill all of them at once, run this script with the new CMS:

  ```ts
  // Or the date of your old system. It must return a date for every post, or the loop does not end.
  const originalDate = (post: { createdAt: string }) => post.createdAt;

  for (;;) {
    const { docs } = await payload.find({
      collection: "posts",
      where: {
        and: [
          { publishedAt: { exists: false } },
          { _status: { equals: "published" } },
        ],
      },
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
  await payload.create({
    collection: "posts",
    data: { ...post, publishedAt: post.date, _status: "published" },
  });
  ```

  Remove `publishedAt` and `contentUpdatedAt` from trusted calls that send them without a reason. Before, they had no effect.

- 5c645a5: Store `from` as the lookup key, point a reused path to its last page, and answer custom redirects.

  |                                                                                   | Before                                    | After                                                                 |
  | --------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------- |
  | `from` of a redirect                                                              | stored as typed, so `/old/` never matched | stored as `toRedirectKey` writes it: `/old`                           |
  | `toRedirectKey("/blog/c%23")`, the same for `%3F` and an encoded space at the end | `/blog/c#`                                | `/blog/c%23`                                                          |
  | `toRedirectKey("/a//")`                                                           | `/a/`                                     | `/a`                                                                  |
  | The old path has a redirect to a deleted page                                     | kept                                      | replaced                                                              |
  | The old path has a redirect that the plugin wrote for another page                | kept                                      | replaced                                                              |
  | The old path has a redirect to another page that a person wrote                   | kept, `info`                              | kept, `warn` `seo.redirect.preserved` with `reason: "other-document"` |
  | The `redirects` collection requires `type`                                        | each rename is refused                    | the plugin writes `"308"`, else `"301"`                               |
  | A custom redirect in the documented endpoint                                      | 404                                       | 308                                                                   |

  **Database.** With `redirects: true`, the `redirects` collection gets the hidden checkbox `seoAutomatic`. On SQL this adds:

  | Table                                               | Column                                                      |
  | --------------------------------------------------- | ----------------------------------------------------------- |
  | `redirects`                                         | `seo_automatic`, boolean, default `false`, nullable         |
  | `_redirects_v`, only if the collection has versions | `version_seo_automatic`, boolean, default `false`, nullable |

  Create the migration with `payload migrate:create` and run it before the new CMS takes traffic, because each query on `redirects` names the column. The old CMS works with the new column. A `redirects` collection that already has a field `seoAutomatic` stops the start.

  **Rows from before the upgrade.** They have no mark, so they count as manual, also those that the plugin wrote: a rename keeps them and logs the `warn` above. If the old path should lead to the new page, delete the row and write a new one.

  A `from` in another spelling is repaired at the next save of its row. To repair all of them, do this once after the migration.

  First look at each row that has a literal `?` or `#`, or that ends in a space. Version 1 stored an encoded one like this, and such a row no longer matches:

  ```ts
  const { docs } = await payload.find({
    collection: "redirects",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  const toCheck = docs.filter(({ from }) => /[?#]|\s$/.test(from));
  ```

  If the character belongs to the path, write it encoded, such as `/blog/c%23` or `/blog/a%20`. If the space is a typing error, do nothing: the script removes it. If it starts a query or a fragment, do nothing either: the script drops that part. So `/search?q=x` becomes a redirect from `/search`. Delete a row that has only a query or a fragment and no path, such as `/?p=12` or `https://<your site>/?p=12`: it matches no request, and the script neither changes nor names it.

  Then save the rows:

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
    const newest = await payload.findByID({
      collection: "redirects",
      id,
      draft: true,
      depth: 0,
      overrideAccess: true,
    });
    if (newest.updatedAt !== updatedAt) {
      refused.push({ id, from, reason: "The row has a pending draft" });
      continue;
    }
    try {
      await payload.update({
        collection: "redirects",
        id,
        data: { from },
        depth: 0,
        overrideAccess: true,
      });
    } catch (err) {
      // A second row with the same key, or a row whose page is gone. Change or delete it by hand.
      if (!(err instanceof ValidationError)) throw err;
      refused.push({ id, from, reason: err.message });
    }
  }

  payload.logger.info(
    { event: "seo.redirect.normalized", total: docs.length, refused },
    "Redirects normalized",
  );
  ```

  `refused` names the rows that stay as they are. Of two rows with one key, delete one. A row whose page is gone needs a new target, or delete it. If the collection has drafts, a row with a pending draft stays too: publish the draft, which also stores the key, or revert it and run the script again.

  **Endpoint.** Add the custom redirects to your `/api/seo/route`, before the last line:

  ```ts
  if (row?.to?.type === "custom" && row.to.url) {
    return Response.json({ kind: "redirect", location: row.to.url });
  }

  return Response.json({ kind: "missing" });
  ```

  **Deploy order.** You can deploy the web app and the CMS in any order. The JSON of the endpoints only gained optional fields.

- 5c645a5: Apply custom robots rules for `*` to every crawler, and name the files of a split sitemap.

  |                                       | Before                | After                                |
  | ------------------------------------- | --------------------- | ------------------------------------ |
  | A custom rule for `*` in the settings | only in the group `*` | in every group that no preset blocks |

  A crawler that has a group of its own ignores the group `*`. So `OAI-SearchBot`, or a crawler with a custom rule, did not see such a rule.

  ```text
  # settings: * disallow /private, Bingbot disallow /tmp
  User-Agent: Bingbot
  Disallow: /tmp          # before

  User-Agent: Bingbot
  Disallow: /private      # after
  Disallow: /tmp
  ```

  What to do:

  - Read `/robots.txt` after the upgrade if the settings have a custom rule for `*`.
  - If `*` closes the whole site and a crawler with a rule of its own may still read it, add the path `/` to `allow` in the rule of that crawler. Before, a rule with only `disallow: /tmp` left the rest open to it. This also goes for the AI search bots, which were open without a rule of their own: add a rule with `allow: /` for each of them that may still read the site.

  A named group gets an `allow` of the `*` rule only if it opens a part of a shared `disallow` and no `disallow` of the group itself covers it.

  New: `createRobots({ site, sitemaps: ["/sitemap.xml", "/products/sitemap.xml"] })`. Without `sitemaps`, it is `/sitemap.xml` as before. An empty list names no sitemap.

- 5c645a5: Fail the sitemap when a source fails, read the sources at the same time, and pass the signals of Next.js through.

  |                                                          | Before                                                    | After                                                                              |
  | -------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
  | A sitemap source fails                                   | the entries of the other sources are returned, one `warn` | `createSitemap` throws `Sitemap sources failed: <names>` with the error as `cause` |
  | `notFound()`, `redirect()` or `connection()` in a source | a failed source                                           | reaches Next.js                                                                    |
  | Reads of the sources                                     | one source after the other                                | all sources at the same time, the pages of one source one after the other          |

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

- 5c645a5: Name a product after its title, give a site without settings a name, and describe products, language and ratings.

  |                                                                       | Before         | After                                         |
  | --------------------------------------------------------------------- | -------------- | --------------------------------------------- |
  | `Product.name`                                                        | the meta title | the title of the document                     |
  | `Organization.name` and `WebSite.name` without a name in the settings | `""`           | the name of the other one, else the host name |

  ```ts
  toSeoDocument(product, {
    path: `/shop/${product.slug}`,
    entity: { kind: "product", sku, images, inStock, price }, // before
  });
  toSeoDocument(product, {
    path: `/shop/${product.slug}`,
    entity: {
      kind: "product",
      sku,
      images,
      inStock,
      price,
      brand: { name: product.brand },
      gtin,
      mpn,
      color: ["black"],
      size: "42",
      additionalProperty: [{ name: "season", value: "winter" }],
      aggregateRating: { value: 4.5, count: 12 },
    }, // after, all new fields are optional
  });
  ```

  What to do:

  - Check that the title of a product is the name that a buyer should see. The meta title stays the title of the search result.
  - Delete code that parses or edits the JSON-LD string to add a brand, an identifier or a rating.
  - Delete code that adds `openGraph.locale` to the metadata again. Pass the language to `toSeoSite`:

    ```ts
    toSeoSite(settings, { url }); // before
    toSeoSite(settings, { url, locale: "fa_IR" }); // after: openGraph.locale and inLanguage
    ```

  - Call `resolveMetadata(doc, site)` in `generateMetadata` and `resolveJsonLd(doc, site)` in the page. Each does one half, so a bad price is logged once. `resolveSeo` still returns both.

  An invalid `aggregateRating` is left out and logs `seo.schema.rating_skipped` (`warn`). A `count` of 0 is left out without a line.

- 5c645a5: Write URLs as they were given: keep the legal characters of a path, and take a canonical with a trailing slash for the page itself.

  |                                                     | Before                         | After                                         |
  | --------------------------------------------------- | ------------------------------ | --------------------------------------------- |
  | `/shop/a,b` in canonical, sitemap and JSON-LD       | `/shop/a%2Cb`                  | `/shop/a,b`; the same for `: @ ; = + $ &`     |
  | An absolute image URL, for example with a signature | encoded again                  | as written, only a lone `%` becomes `%25`     |
  | `canonicalUrl: "/a/"` on the page `/a`              | not in the sitemap, no JSON-LD | the page itself                               |
  | An image that starts with `//cdn.example.com`       | a path on the site             | keeps its host, with the protocol of the site |
  | A document image that is not a web URL              | no image at all                | the default image of the site                 |

  What to do:

  - Update tests and snapshots that hold an encoded canonical or sitemap URL. Search engines see a new spelling of these canonicals once.
  - Remove code that decodes the output of the package.
  - A page with a canonical that differs only by a trailing slash now appears in the sitemap. Set `noIndex` if it must stay out.

### Patch Changes

- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [0c0011f]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
  - @nexload-sdk/logger@6.0.0
  - @nexload-sdk/persian@2.0.0

## 1.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/logger@5.1.0
  - @nexload-sdk/persian@1.2.0

## 1.0.0

### Major Changes

- First stable release (1.0.0).

### Minor Changes

- 71db74b: Add `@nexload-sdk/seo`: portable SEO contracts, Next.js metadata, JSON-LD, sitemap and robots, and a Payload plugin with settings, public dates and automatic redirects.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [9349709]
- Updated dependencies [19bc082]
  - @nexload-sdk/logger@5.0.1
  - @nexload-sdk/persian@1.1.0
