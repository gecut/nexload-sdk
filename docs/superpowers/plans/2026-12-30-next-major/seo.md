# seo for the next major Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `@nexload-sdk/seo` never lets Next.js store a partial sitemap as complete, writes correct URLs, dates, structured data and redirects, and works in an app with `cacheComponents: true`.

**Architecture:** The integration suite first moves into shared cases that run on SQLite and Postgres, so later changes are judged on both. Then the pure part (URLs, JSON-LD, sitemap, robots) and the Payload part (dates, hooks, redirects) change one topic at a time. The package holds no cache directive and imports nothing from `next` at run time; the app chooses request time with `connection()` and caching with its own `"use cache"` helpers.

**Tech Stack:** TypeScript 6.0.3, Next 16.5.3, React 19.3.1, Payload 3.97.0 with `plugin-seo` and `plugin-redirects` 3.97.0, `node:test`, esbuild through `@nexload-sdk/bundler`.

**Spec:** [`docs/superpowers/specs/2026-12-30-next-major-design.md`](../../specs/2026-12-30-next-major-design.md): sections 4, 5 "seo", 6, 7 and 8.

**Inputs outside the repository:** `/tmp/claude-0/s/201295697200/scratchpad/find/seo.json` (findings; `correctedFix` wins over `fix`) and `testgaps.json` (areas `seo`, `consumer`, `cross`) in the same folder.

## Global Constraints

- Work only in `/home/user/wt/seo` on `unit/seo`. Change only `packages/seo`, its docs (`docs/packages/seo`, the SEO parts of `docs/packages/PAYLOAD-SUITE.md` and `docs/skills/DOMAIN-SKILLS.md`, `apps/docs/src/content/docs/packages/seo`, `apps/docs/examples/seo*.ts`) and `skills/seo`. A defect elsewhere is a concern in the report, not an edit.
- Next peer `>=16.4.5 <17.0.0`; Payload peers `>=3.95.0 <4.0.0`; `engines.node` `^22.23.5 || ^24.22.3 || >=26.13.1`. ESM only. No new runtime dependency.
- The root entry imports neither `next` nor `payload`; `/next` never imports `payload`; `/payload` never imports `next`. `/next` keeps only type imports from `next`: `next/navigation` does not load in plain Node.js, and `next/navigation.js` does not build with Turbopack.
- Relative imports in `src` carry `.js`. Tests import from `dist`, and test scripts do not build. Run them through turbo:
  `HEAVY=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy`
  `$HEAVY pnpm exec turbo run test --filter=@nexload-sdk/seo --concurrency=2`
  One integration file, after a build: `cd packages/seo && $HEAVY node --test --test-force-exit test/integration/sqlite.test.mjs`. Prefix turbo, tsc, eslint, suites and `next build` with `$HEAVY`, never nested, with a long timeout.
- Postgres: `SEO_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_seo`. A test that boots Payload sets `typescript: { autoGenerate: false }` and calls `separateBootOutput()` first.
- Before a log call or a catch block, load `skills/logger/SKILL.md`: code that throws an error upward does not log it. Events are `domain.entity.action`.
- Never skip, weaken or delete a test to get green. Where a task changes an expected value, the task names the test and the reason.
- No edit of `version`, `CHANGELOG.md`, `pnpm-lock.yaml`, `turbo.json`, the workflows, `apps/docs/src/generated` or `apps/docs/public`. No push, no publish. enola is not installed here; skip its steps.
- Public repository: say what the code does; no names of real shops, people or hosts; plain, short English.
- One or more Conventional Commits per task, only its paths, message ending after a blank line with exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. An editor duplicates a published document: the copy must not inherit the date of the original, now that a given `publishedAt` is accepted. (Task 6)
2. A sitemap source wraps an error of Next.js in its own error with `cause`: the build must still see the signal of Next.js. (Task 4)
3. An editor opens a redirect that the plugin wrote, changes it and saves: from then on it is a manual rule, and no rename may replace it. (Task 8)
4. A `path` callback throws for a new document without a slug: the search preview shows no URL, and the form still works. (Task 7)
5. An unknown address under `cacheComponents`: a streamed page answers 200 with "not found" inside. A crawler must get a real 404. (Task 9)

## Findings map

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| seo-1, consumer-2 partial sitemap | 4 | seo-15 typed `from` values | 8 |
| seo-3 segment config in the docs | 9 | seo-16 custom targets in the route lookup | 8 |
| seo-4 site URL of the build | 9 | seo-17 re-encoded URLs | 2 |
| seo-5 `redirectTypes` | 8 | seo-18 canonical with a trailing slash | 2 |
| seo-6 reused slug, dead target | 8 | seo-19, consumer-13 product entity | 3 |
| seo-7 custom `*` rules | 5 | seo-20 metadata and JSON-LD apart | 3 |
| seo-8 product name | 3 | seo-21 empty names | 3 |
| seo-9 locale | 3 | seo-22 freshness names | 7 |
| seo-10 split sitemap in robots | 5 | seo-23 protocol-relative images | 2 |
| seo-12 serial sources | 4 | seo-24 bad image hides the default | 2 |
| seo-13 handoffs stay on `req.context` | 7 | seo-25 preview URL | 7 |
| seo-14 reads and query count | 7 | critic-seo-published-at-lost | 6 |

Research items: control-flow errors in `createSitemap` (4), XML escaped once (4). The clock in a prerender (seo-2) is fixed in the logger unit; seo-1 ships in the same release, because that fix makes a partial sitemap storable.

**Test gaps:** partial result, `>50,000` URLs, log lines and sources in a prerender (4, proof in 9); `redirectTypes`, extra required fields, dead and foreign targets, typed `from`, slug from a field hook without transactions, custom rows (8); leftover handoffs, a bulk update on one `req`, query counts, freshness names (7); robots `*` with other groups (5); trailing slash, `:@,`, protocol-relative, bad image with a default (2); empty names, title and meta title (3); null dates, given dates, backfill (6).

## Deferred

Design section 6 allows each: additive, not needed by the consumer today, and no defect needs it.

- **seo-19, several offers or a `ProductGroup` with `hasVariant`.** "Variants" of the design is delivered as variant attributes: `color`, `material` and `size` take one value or a list, and `additionalProperty` takes the rest. The verifier leaves the multi-offer form out until a page needs it. The same verifier drops a public escape function: with the new fields nobody needs one.
- **consumer-13, another currency for the Offer.** The conversion to IRR was chosen on purpose. The verifier leaves the change to the owner.
- **seo-12, second half: `totalPages` and parallel pages of one source.** Sources run in parallel (Task 4). Pages stay serial, which is gentle on the CMS; the verifier agrees.
- **seo-25, `generateTitle`, `generateDescription`, `generateImage`.** Only the URL can be derived without a new option.
- **seo-9, a locale field in the `seo-settings` global.** The locale is an option of `toSeoSite`; a new column has no user.
- **seo-4, a warning for a localhost site URL.** The verifier rejects it: `localhost` is a documented origin, and the recipe of Task 9 removes the cause.
- **`other` directives in robots rules** (Next 16.3): no need shown, and unchecked text from an admin would go into `robots.txt`.
- **The committed fixture app with `cacheComponents`** has its own unit. Task 9 proves the recipes in a throwaway app.

## File Structure

| Path in `packages/seo` | Responsibility |
| --- | --- |
| `src/url.ts` | paths, absolute URLs, canonical, redirect keys |
| `src/next/control-flow.ts` (new) | finds an error that Next.js uses to steer a render |
| `src/next/metadata.ts` (new) | `resolveMetadata` |
| `src/next/graph.ts` | `resolveJsonLd` and its nodes |
| `src/next/resolve.ts` | `resolveSeo`, which only joins both |
| `src/payload/dates.ts` (new) | which `publishedAt` and `contentUpdatedAt` a write gets |
| `src/payload/publication.ts` | hooks: classify, hand over, stamp |
| `src/payload/redirect-rows.ts` (new) | shape of the redirects collection: type, marker, normalized `from` |
| `src/payload/redirects.ts` | writes, keeps or replaces one row |
| `test/integration/cases.mjs` (new) | shared cases for both databases |

In the tasks, a path that starts with `src/` or `test/` is inside `packages/seo`.

---

### Task 1: The same integration cases on SQLite and Postgres

**Files:**
- Create: `test/integration/cases.mjs`
- Modify: `test/integration/{sqlite,postgres}.test.mjs`, `test/integration/fixture.mjs`

**Interfaces:**
- Produces: `runSeoCases(t, open): Promise<void>` in `cases.mjs`. `open(options?): Promise<{ payload, close(): Promise<void> }>` is written in each test file; `options` is `{ transactions?: boolean, build?: (db) => Promise<Config>, ...fixtureOptions }`, with `transactions` `true` and `build` `createSeoFixtureConfig` as defaults.
- Later tasks add their integration tests as `t.test` cases to `cases.mjs`, so both databases run them.

- [ ] **Step 1: Move the cases.** All tests of `sqlite.test.mjs` and the two of `postgres.test.mjs` go into `cases.mjs` with every assertion unchanged. The three boots of today (main, no redirects, no transactions) and the rollback boot use `open`. SQLite: `transactionOptions: {}` or none, a temp folder per boot. Postgres: `transactionOptions: false` for `transactions: false`, a schema `seo_<12 hex characters>` per boot, dropped in `close()` with `DROP SCHEMA ... CASCADE`; keep `PAYLOAD_FORCE_DRIZZLE_PUSH` and `releasePoolHandles`. The Postgres file still skips without `SEO_POSTGRES_URL`, because `test:integration` runs it on machines without a database.
- [ ] **Step 2: Run** both files with `SEO_POSTGRES_URL` set. Expected: PASS with the same case names on both. A difference is a finding: fix the package if it is wrong there, and name it in the report.
- [ ] **Step 3: Run** `node --test scripts/tests/tasks.test.mjs`. Expected: PASS without an edit of `turbo.json`.
- [ ] **Step 4: Commit**: `test(seo): run the same integration cases on SQLite and Postgres`

---

### Task 2: URLs stay as they were written

**Files:**
- Modify: `src/url.ts`, `src/next/resolve.ts`, `src/next/graph.ts`, `src/next/sitemap.ts`, `src/internal.ts`
- Test: `test/unit/url.test.mjs`, `test/unit/next-metadata.test.mjs`, `test/unit/next-jsonld.test.mjs`, `test/unit/next-sitemap.test.mjs`

**Interfaces:**
- Produces: `tryAssetUrl(siteUrl: string, value: string): string | undefined` in `url.ts`, for every image and logo. `tryAbsoluteUrl` stays for breadcrumbs.
- Unchanged signatures: `encodePath`, `toAbsoluteUrl`, `canonicalUrlOf`, `isSelfCanonical`, `toRedirectKey`.

- [ ] **Step 1: Write the failing tests**

```js
test("encodePath keeps the characters that a path may hold", () => {
  assert.equal(encodePath("/shop/a,b:c@d;e=f+g$h&i"), "/shop/a,b:c@d;e=f+g$h&i");
  assert.equal(encodePath("/shop/a%2Cb"), "/shop/a,b");
  assert.equal(encodePath("/a%2Fb"), "/a%2Fb");
  assert.equal(encodePath("/s?q=a%2Cb%26c"), "/s?q=a%2Cb%26c"); // the query keeps its escapes
});

test("toAbsoluteUrl keeps a full URL as the URL parser writes it", () => {
  const image = "https://img.example/sig/rs:fill:300:300/plain/s3://b/a.jpg@webp?x=a%2Cb";
  assert.equal(toAbsoluteUrl(site, image), image);
  assert.equal(toAbsoluteUrl(site, "https://img.example/f_auto,q_auto/کفش.jpg"), "https://img.example/f_auto,q_auto/%DA%A9%D9%81%D8%B4.jpg");
});

test("a protocol-relative image keeps its host, and a path never changes the host", () => {
  assert.equal(tryAssetUrl("https://shop.example", "//cdn.example/a.jpg"), "https://cdn.example/a.jpg");
  assert.equal(tryAssetUrl("https://shop.example", "https://"), undefined);
  assert.equal(new URL(toAbsoluteUrl("https://shop.example", "//x/y")).host, "shop.example");
});

test("a canonical that differs by one trailing slash is the page itself", () => {
  const page = { id: "1", path: "/a", title: "t", meta: { canonicalUrl: "/a/" } };
  assert.equal(isSelfCanonical(page, site), true);
  assert.equal(canonicalUrlOf(page, site), "https://shop.example/a");
  assert.equal(canonicalUrlOf({ ...page, path: "/a/", meta: { canonicalUrl: "https://shop.example/a" } }, site), "https://shop.example/a/");
  assert.equal(isSelfCanonical({ ...page, meta: { canonicalUrl: "/a/?p=2" } }, site), false);
  assert.equal(isSelfCanonical({ ...page, path: "/a,b", meta: { canonicalUrl: "https://shop.example/a%2Cb" } }, site), true);
});
```

  In the Next files: the sitemap holds `/a` for that page and its `jsonLd` is not `null`; `openGraph.images[0].url`, `twitter.images[0]`, the article image, the product image, `organization.logo` and the sitemap image of `//cdn.example/a.jpg` are `https://cdn.example/a.jpg`; a document image `https://` with a valid `site.defaultImage` gives the default image and the card `summary_large_image`.
- [ ] **Step 2: Run the unit suite.** Expected: these tests fail, all others pass.
- [ ] **Step 3: Implement.** After encoding, a path segment gets back `:`, `@`, `,`, `;`, `=`, `+`, `$` and `&`. An absolute URL returns `origin + pathname + search` of the parser, with each lone percent sign escaped. A breadcrumb of the site has the spelling of the canonical. `canonicalUrlOf` always runs the path of an override through `encodePath`, so both spellings compare equal, and returns the document's own path when they differ only by the trailing slash. The document image is resolved first, the default image if that gives `undefined`.
- [ ] **Step 4: Run.** Expected: PASS, no old assertion changed.
- [ ] **Step 5: Commit**: `fix(seo)!: keep legal characters in URLs and accept a canonical with a trailing slash`

---

### Task 3: Structured data and metadata

**Files:**
- Create: `src/next/metadata.ts`
- Modify: `src/types.ts`, `src/site.ts`, `src/next/{graph,resolve,index}.ts`
- Test: `test/unit/{core,next-metadata,next-jsonld}.test.mjs`

**Interfaces:**
- Produces, exported from `/next`:
  `resolveMetadata(doc: SeoDocument, site: SeoSite): Metadata`
  `resolveJsonLd(doc: SeoDocument, site: SeoSite, options?: { logger?: Logger }): string | null`
  `resolveSeo` keeps its signature and calls both.
- `toSeoSite(settings, options: { url: string; locale?: string })`; `SeoSite.locale?: string`, stored as given, absent when empty.
- The product entity, all new fields optional, exported as `SeoProductEntity` and part of `SeoEntity`:

```ts
{
  kind: "product"; sku: string; images: string[]; price?: Money; inStock: boolean;
  brand?: { name: string };
  gtin?: string; mpn?: string;
  color?: string | string[]; material?: string | string[]; size?: string | string[];
  additionalProperty?: Array<{ name: string; value: string }>;
  aggregateRating?: { value: number; count: number; best?: number };
}
```

- [ ] **Step 1: Write the failing tests**

```js
test("a product keeps its own name", () => {
  // title "Shoe X", meta.title "Buy cheap shoes | Free shipping"
  assert.equal(product.name, "Shoe X");
  assert.equal(metadata.title.absolute, "Buy cheap shoes | Free shipping | Shop");
});

test("a product carries brand, identifiers, attributes and rating", () => {
  assert.deepEqual(product.brand, { "@type": "Brand", name: "Acme </script>" }); // parsed; the raw text holds no "</script>"
  assert.equal(product.gtin, "04006381333931");
  assert.equal(product.mpn, "X-1");
  assert.deepEqual(product.color, ["black", "white"]);
  assert.equal(product.size, "42");
  assert.deepEqual(product.additionalProperty, [{ "@type": "PropertyValue", name: "season", value: "winter" }]);
  assert.deepEqual(product.aggregateRating, { "@type": "AggregateRating", ratingValue: 4.5, ratingCount: 12 });
});
```

  Further assertions:
  - `best: 10` adds `bestRating: 10`
  - `count: 0` gives no `aggregateRating` and no log; `value: NaN`, `value: 6` without `best`, `count: 1.5` and `count: -1` give none and one `warn` `seo.schema.rating_skipped` with `documentId`
  - empty strings, empty lists and a property with an empty `name` or `value` are left out; a product with only today's fields gives today's output
  - `toSeoSite(null, { url: "https://shop.example" })`: `Organization.name` and `WebSite.name` are `"shop.example"`; with only `siteName`, or only `organization.name`, both take that one
  - `locale: "fa_IR"` and `locale: "fa-IR"` both give `openGraph.locale === "fa_IR"` and `inLanguage === "fa-IR"` on `WebSite` and `Article`; `"fa"` gives `"fa"` in both; without a locale no such key exists
  - `resolveSeo(doc, site)` deep-equals `{ metadata: resolveMetadata(doc, site), jsonLd: resolveJsonLd(doc, site) }`
  - `resolveMetadata` with an invalid price writes no line in a `captureLogs()` capture; `resolveJsonLd` writes one
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `Article.headline` keeps the meta title; its test stays.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**: `feat(seo): describe products fully and resolve metadata and JSON-LD apart`, `fix(seo)!: name a product after its title and give a site without settings a name`

---

### Task 4: A failed source fails the sitemap

**Files:**
- Create: `src/next/control-flow.ts`
- Modify: `src/next/sitemap.ts`, `src/next/index.ts`
- Test: `test/unit/next-sitemap.test.mjs`, `test/unit/next-control-flow.test.mjs` (new)

**Interfaces:**
- Produces: `createSitemap({ site, sources, logger?, onSourceError?: "throw" | "skip" })`, default `"throw"`.
- Produces, internal: `findControlFlowError(error: unknown): unknown | undefined`. It follows `cause` up to 10 levels and returns the error whose string `digest` starts with `NEXT_` or is `BAILOUT_TO_CLIENT_SIDE_RENDERING`, `DYNAMIC_SERVER_USAGE` or `HANGING_PROMISE_REJECTION`. `payload-operations` recognises them the same way.

- [ ] **Step 1: Write the failing tests**

```js
test("a failed source fails the sitemap by default", async () => {
  const boom = new Error("boom");
  const sitemap = createSitemap({ site: makeSite(), logger, sources: {
    static: async () => ({ docs: [makeDoc(1, "/")], hasNextPage: false }),
    posts: async () => { throw boom; },
  } });
  await assert.rejects(() => sitemap(), (error) => error.message === "Sitemap sources failed: posts" && error.cause === boom);
  assert.equal(entries.length, 0); // the caller gets the error, so nothing is logged
});
```

  Further tests:
  - two failed sources: the message is `Sitemap sources failed: a, b`, in declaration order, and `cause` is an `AggregateError` with both
  - an error of Next.js passes through as the same object, in both modes, without a log line, also inside `cause` and also when another source failed first. Build real ones with `createRequire` from the package: `DynamicServerError` of `next/dist/client/components/hooks-server-context.js`, and the errors that `notFound()` and `redirect("/x")` of `next/navigation.js` throw
  - a plain error with `digest: "abc"` is an ordinary failure; a `cause` that points to itself ends
  - sources run at the same time: two sources that each wait until the other has started both finish; output order and the first-wins rule follow the declaration, also when the first source answers last
  - a source that throws synchronously is a failed source
  - 50,001 documents: 50,001 entries, one `seo.sitemap.size_warning` with `count: 50001` and the text `Sitemap is over the 50,000 URL limit`
  - `resolveRouteData` of `next/dist/build/webpack/loaders/metadata/resolve-route-data.js` turns `/a?x=1&y=2` into XML with exactly one `&amp;`, so that a later fix in Next.js shows up here
- [ ] **Step 2: Name the changed tests.** `"one failing source keeps the rest"`, `"all failing sources throw"` and `"a never-ending source fails after 1000 pages"` describe the isolation, which is now asked for: add `onSourceError: "skip"` and change nothing else in them.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement** with `Promise.allSettled` over the enabled sources. After all have settled: control flow first, then failures, then the merge. `"skip"` keeps today's behaviour: one `warn` per failed source, and `All sitemap sources failed` when none is left. Any other value of `onSourceError` throws a `TypeError` from `createSitemap`. Update the comment that names Next.js 16.5.3 only if it is wrong.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit**: `fix(seo)!: fail the sitemap when a source fails and pass the signals of Next.js through`

---

### Task 5: Robots rules reach every crawler

**Files:**
- Modify: `src/next/robots.ts`
- Test: `test/unit/next-robots.test.mjs`

**Interfaces:**
- Produces: `createRobots({ site, disallow?, sitemaps?: string[] })`. Without `sitemaps` the value stays the string `${site.url}/sitemap.xml`; a list is resolved with `toAbsoluteUrl` and returned as a list; an empty list, or `indexing: false`, gives no `sitemap`.

- [ ] **Step 1: Write the failing tests**

```js
test("a custom rule for every crawler reaches the named groups", () => {
  const { rules } = createRobots({ site: makeSite({ rules: [
    { userAgent: " * ", allow: ["/private/public"], disallow: ["/private"] },
    { userAgent: "Bingbot", allow: [], disallow: ["/tmp"] },
  ] }) });
  const group = (name) => rules.find((rule) => rule.userAgent === name);
  for (const name of ["*", "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"]) {
    assert.deepEqual(group(name), { userAgent: name, allow: ["/", "/private/public"], disallow: ["/private"] });
  }
  assert.deepEqual(group("Bingbot"), { userAgent: "Bingbot", allow: ["/private/public"], disallow: ["/private", "/tmp"] });
  assert.deepEqual(group("GPTBot"), { userAgent: "GPTBot", disallow: ["/"] });
  assert.equal(rules.filter((rule) => rule.userAgent === "*").length, 1);
});

test("robots names the files of a split sitemap", () => {
  assert.deepEqual(createRobots({ site: makeSite(), sitemaps: ["/sitemap/0.xml", "https://shop.example/sitemap/1.xml"] }).sitemap,
    ["https://shop.example/sitemap/0.xml", "https://shop.example/sitemap/1.xml"]);
  assert.equal("sitemap" in createRobots({ site: makeSite(), sitemaps: [] }), false);
  assert.equal("sitemap" in createRobots({ site: makeSite({ indexing: false }), sitemaps: ["/a.xml"] }), false);
  assert.throws(() => createRobots({ site: makeSite(), sitemaps: ["https://"] }), TypeError);
});
```

  Also: a rule for `*` that stands after the rule for `Bingbot` gives the same result.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**: the entries of all custom `*` rules are collected before the groups are built and go into every group that no preset blocks. A named group gets a shared allow only if a shared disallow covers it and no disallow of the group does, with `*` and `$` read as patterns; any other allow could only open what the group closes.
- [ ] **Step 4: Run.** Expected: PASS with the old tests unchanged.
- [ ] **Step 5: Commit**: `fix(seo)!: apply custom robots rules for every crawler to the named groups`, `feat(seo): name split sitemaps in robots.txt`

---

### Task 6: Public dates of existing and imported documents

**Files:**
- Create: `src/payload/dates.ts`
- Modify: `src/payload/publication.ts`, `src/payload/fields.ts`, `src/internal.ts`
- Test: `test/unit/dates.test.mjs` (new), `test/integration/cases.mjs`

**Interfaces:**
- Produces, internal: `resolvePublicDates(input: { kind: PublicationWriteKind; wasPublic: boolean; stored: Record<string, unknown> | null; incoming: Record<string, unknown>; now: string }): { publishedAt: string | null; contentUpdatedAt: string | null }`. `wasPublic` is: a stored row exists, and it is published or the collection has no drafts. The rule, where "given" is a non-empty string or a `Date` of the write:

| Field | Value |
| --- | --- |
| `publishedAt` | stored, else given, else `createdAt` of the stored row if `wasPublic`, else `now` for a publish, else `null` |
| `contentUpdatedAt` on a publish | `now` if one is stored, else given, else the `publishedAt` of this write |
| `contentUpdatedAt` otherwise | stored, else given, else `null` |
| `contentUpdatedAt` after a write that ended the publication | if the row has none: its `publishedAt` |

  The last row makes a republish different from the first publish of an imported draft: a document that was public always has a stored `contentUpdatedAt`, so a republish sets `now`. The `afterChange` hook does it with a direct write, after it read that the row is no longer public. `beforeChange` cannot do it: a draft saved over a public document looks the same there, and the date would go into the draft and hide the freshness change when that draft is published.

- Both fields get `access: { create: () => false, update: () => false }`, so Payload drops the value of every caller without `overrideAccess`, and a `beforeDuplicate` hook that returns `null`.

- [ ] **Step 1: Write the failing unit tests**, one per cell of the table, and: a `Date` becomes its ISO string; an invalid value is returned as it is, so that Payload's date validation refuses it. `dates.ts` imports no Payload value, so `src/internal.ts` can export it.
- [ ] **Step 2: Write the failing integration cases.** `undate(payload, collection, id)` in `cases.mjs` sets both dates to `null` in the row and in all its versions through `payload.db`; that is the state of a document that is older than the plugin.
  - trusted create, published, `publishedAt: "2019-03-01T00:00:00.000Z"`: both dates are that value
  - trusted draft with that date, then published: `publishedAt` is that value
  - the same create with `overrideAccess: false` and a user: both dates are the time of the write
  - an undated published post, saved by a user with `overrideAccess: false`: `publishedAt` equals its `createdAt`
  - an undated published post, trusted update with a given date: that date
  - a stored date is not replaced by a given one
  - `payload.duplicate({ collection: "posts", id, draft: true })` of a post from 2019 gives a draft with both dates `null`; publishing it gives the current time
  - an undated and a backfilled published post, unpublished, edited and published again: `publishedAt` stays, `contentUpdatedAt` is the time of the last publish
  - a draft saved over an undated published post changes nothing in the row; publishing it with new content sets `contentUpdatedAt` to that time
  - a stored date that is wrong is corrected by `payload.db.updateOne`, and the next public save keeps the correction
  - the backfill script of Step 4 fills an undated post, leaves `updatedAt`, a dated post, a draft and a pending draft over a published post alone, and the next public save keeps the date
- [ ] **Step 3: Name the changed test.** `"input timestamps are ignored"` used trusted calls. It becomes the case with `overrideAccess: false` above; its two assertions stay.
- [ ] **Step 4: Fix the text of the backfill script** that the test runs and the docs show:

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

  It writes the row directly, because `payload.update` starts from the newest version, so a pending draft would replace the published content and the page would go offline. A collection without drafts has no `_status` filter. Hooks do not run, so cached pages need a revalidation afterwards.
- [ ] **Step 5: Run** unit suite and both databases. Expected: FAIL, then implement, then PASS.
- [ ] **Step 6: Commit**: `fix(seo)!: keep the given or original date of imported and older documents`

---

### Task 7: Cheaper hooks and checked options

**Files:**
- Modify: `src/payload/{publication,options,plugin,fields}.ts`
- Test: `test/unit/payload-config.test.mjs`, `test/integration/cases.mjs`

**Interfaces:**
- Produces: `checkFreshnessFields(payload: Payload, options: NexloadSeoOptions): void` in `options.ts`, called from `config.onInit` before the `onInit` of the app. Error: `[nexload-seo] collection "posts" has no top-level field "titel" for freshness`. A `join` or `virtual` field is refused too, because the document does not store it.
- `PublicationHandoff.previousFreshness?: Record<string, string>` holds a SHA-256 digest of `JSON.stringify(value) ?? ""` per field, made with the global Web Crypto because the package is built for no platform, and replaces `previousFreshnessValues`.

- [ ] **Step 1: Write the failing tests**
  - integration, shared `req`: 30 updates of a published post with a 200 KB `content` that field validation refuses leave less than 30 KB in `JSON.stringify(req.context)`, and the text of `content` is not in it. The fixture gets a post field `code` whose `validate` refuses `"bad"`
  - integration: 30 refused draft saves on one `req` leave no entry with the prefix `nexload-seo:`
  - integration: `payload.update({ collection: "posts", where, data })` over three published posts moves `contentUpdatedAt` of each and leaves no entry
  - integration, query count: wrap `payload.db.findOne`, `updateOne` and `updateVersion`. An autosave reads the public row once, with `select` limited to `_status`, `contentUpdatedAt`, `createdAt`, `deletedAt`, `publishedAt`; a publish with a freshness change passes `returning: false` to the plugin's `updateOne` and `updateVersion`; a public write reads the full row, because `path` may read any field
  - integration: `freshness: ["titel"]` and `freshness: ["content.body"]` reject `getPayload` with the message above; `freshness: ["meta"]`, a named tab, a field inside a row, and `filename` of an upload collection start, and a change of `meta` moves the date
  - integration: the handler of `/plugin-seo/generate-url` answers `{ result: "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85" }` for a user and `{ collectionSlug: "posts", doc: { slug: "سلام" } }`; a collection without `path`, and a `path` that throws, give `""`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - A handoff is pushed only for an update, and only if it is a `public-update`, may end the publication of a document without `contentUpdatedAt` (Task 6), or the document already has an entry on the stack. `afterChange` of a create takes no entry, because a new document can get the id of a deleted one. The finding proposes no entry for other kinds at all. That breaks nesting: the inner write would take the entry of the outer one, which `"trash writes push their own draft-only handoff and preserve outer public-update handoff"` proves. That test stays as it is.
  - The names come from `flattenedFields` of the started collection, which knows named tabs, upload fields and fields of later plugins.
  - `generateURL` is derived in `applySeoPlugin` from `collectionConfig.slug`, `path` and `siteUrl`. The catch around `path` needs no log line: an unfinished form is not a failure. The preview asks again at each change of the form until it gets a URL, so a collection without `path` gets `hasGenerateURLFn: false`.
- [ ] **Step 4: Run** the unit suite and both databases. Expected: PASS.
- [ ] **Step 5: Commit**: `perf(seo): read and keep less in the publication hooks`, `fix(seo)!: refuse a freshness field that does not exist`, `feat(seo): show the page URL in the search preview`

---

### Task 8: Redirects that match and point to the right page

**Files:**
- Create: `src/payload/redirect-rows.ts`
- Modify: `src/payload/{redirects,publication,options,plugin}.ts`, `src/url.ts`, `src/internal.ts`, `test/integration/fixture.mjs`, `test/fixtures/cms-server.mjs`, `apps/docs/examples/seo-cms.ts`
- Test: `test/unit/{url,payload-config}.test.mjs`, `test/integration/{cases,http.test}.mjs`

**Interfaces:**
- `normalizeRedirectFrom(value: string, siteUrl: string): string` in `url.ts`: trims; an absolute URL on the site origin gives the key of its path; one on another origin stays as it is; everything else gives `toRedirectKey(value)`.
- `applyRedirectRows(config: Config, options: NexloadSeoOptions): Config`, only with `redirects: true`. It prepends a `beforeValidate` hook to the `redirects` collection and appends the field `seoAutomatic`: checkbox, default `false`, `admin: { hidden: true }`, `access` for `create` and `update` `() => false`. The hook normalizes a non-empty `from` and sets `seoAutomatic` to `false` on every update.
- `readRedirectType(collection: CollectionConfig): string | undefined`: for a top-level `type` select that is required and has no `defaultValue`, `"308"`, else `"301"`; `undefined` if no value is needed. Neither offered: `[nexload-seo] the redirects collection requires "type" but offers neither "308" nor "301"; offer one or set a defaultValue`. An existing field `seoAutomatic` is refused like the other owned fields.
- `writeRedirect` gets `redirectType?: string` and decides:

| Row for the old path | Result | Event |
| --- | --- | --- |
| none | create | `info` `seo.redirect.written` |
| `custom`, or a reference to this document | keep | `info` `seo.redirect.preserved` |
| reference without a target, or to a deleted document | replace | `info` `seo.redirect.replaced`, `reason: "target-missing"` |
| reference to another document, `seoAutomatic` | replace | `info` `seo.redirect.replaced`, `reason: "path-reused"` |
| reference to another document, not `seoAutomatic` | keep | `warn` `seo.redirect.preserved`, `reason: "other-document"` |

  Replace means `payload.delete`, then `payload.create`, in the transaction of the write, so that the hooks of the collection run and an update always means "changed by someone else". Rows that the plugin creates have `seoAutomatic: true`. A trashed document still exists.

- [ ] **Step 1: Write the failing tests**
  - unit: `normalizeRedirectFrom` for `"/old/"` → `"/old"`, `" /old "` → `"/old"`, `"/blog/%D8%B3%D9%84%D8%A7%D9%85"` → `"/blog/سلام"`, `"https://shop.example/old/?a=1"` → `"/old"`, `"https://other.example/old"` unchanged
  - unit: `readRedirectType` for string options, `{ label, value }` options, a `defaultValue`, an optional field, and the error
  - integration: an editor's `"/old/"` is found with `toRedirectKey("/old")`; a second row `"/old"` is refused with a validation error
  - integration, `redirectTypes: ["301", "302"]` through the fixture: a rename works and the row has `type: "301"`; with `"308"` offered, `"308"`; with `redirectTypeFieldOverride: { defaultValue: "302" }`, `"302"`
  - integration: a further required field from `overrides.fields` rejects the rename with a `ValidationError` that names it, and the slug stays. This pins today's behaviour; the README names the limit
  - integration: document 1 moves `/a` to `/b`, document 2 is published at `/a` and moves to `/c`: the row `/a` points to document 2. The same with document 1 deleted
  - integration: a manual reference row to another document is kept with one `warn`; so is a row that the plugin wrote and an editor saved afterwards
  - integration: a REST-like create with `overrideAccess: false` and `seoAutomatic: true` stores `false`
  - integration, no transactions: a slug that a field hook changes (`articles`) is saved and its redirect is written. The guard of the plugin sees only changes that exist before the field hooks
  - HTTP: rows `{ type: "custom", url: "/shop" }` and `{ type: "custom", url: "https://other.example/x" }` answer 308 with that location and `no-store`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `cms-server.mjs` and `seo-cms.ts` add, before `missing`: `if (row?.to?.type === "custom" && row.to.url) return Response.json({ kind: "redirect", location: row.to.url });` (`sendJson` in the fixture).
- [ ] **Step 4: Run** the unit suite, both databases and `http.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit**: `fix(seo)!: normalize redirect rows and point a reused path to its last page`, `fix(seo): answer custom redirects in the documented route lookup`

---

### Task 9: Recipes that Next.js 16 accepts, proven by a build

**Files:**
- Modify: `packages/seo/README.md` ("Web setup", "Cache ownership"), `test/fixtures/next-app/app/{sitemap,robots}.ts`, `test/fixtures/next-app/app/[...path]/page.tsx`
- Outside the repository: a throwaway app `/tmp/claude-0/s/201295697200/scratchpad/seo-cache-components`

**Interfaces:**
- Produces: the recipe text that Task 10 copies into guide, docs pages and skill.

A probe with today's package already built and ran these recipes on 16.5.3; `/tmp/claude-0/s/201295697200/scratchpad/seo-plan-probe` holds the files. Results: `/robots.txt` and `/sitemap.xml` are `ƒ`, the page is `◐`, the build needs neither `SITE_URL` nor a CMS, and the output has the site URL of the running server. An unknown slug answered 200 until the proxy sent the 404.

- [ ] **Step 1: Write the recipes.**
  - `lib/seo.ts`: `getSeoSettings()`, `getSeoRoute(path)` and `getSitemapPage(source, page)` start with `"use cache"`, set `cacheTag` and `cacheLife("hours")`, and throw when `!res.ok`, so that a failed read is never stored. `getSite()` has no directive and reads `process.env.SITE_URL`. An app without `cacheComponents` leaves the directive, `cacheTag` and `cacheLife` out and fetches with `cache: "no-store"`
  - `app/sitemap.ts` and `app/robots.ts` start with `await connection()` from `next/server`. This works with and without `cacheComponents`; no file exports `dynamic`
  - the page: `await connection()` first in `generateMetadata` (`resolveMetadata`) and in an async child under `<Suspense>` (`resolveJsonLd`)
  - `proxy.ts`: for `missing`, `NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 })`; 308 as before
  - text: why not at module level or in a build; a sitemap inside `"use cache"` keeps the default `onSourceError`, because `"skip"` stores the partial list for the whole lifetime; without `connection()` a sitemap with an unreachable CMS fails `next build`, on purpose; `notFound()` and `redirect()` in a source reach Next.js; tags to revalidate on publish, unpublish, rename, redirect and settings changes, with `payload-revalidate`
- [ ] **Step 2: Move the committed fixture** from `dynamic = "force-dynamic"` to `await connection()` in its three files. It has no `cacheComponents`, so `http.test.mjs` proves the other mode. Run it. Expected: PASS.
- [ ] **Step 3: Build the throwaway app** from packed tarballs of `seo`, `logger` and `persian`, `next@16.5.3`, `cacheComponents: true`, `partialPrefetching: true`, with the recipes copied from the README, and a stub CMS that can go down. Unset `SITE_URL` and `CMS_URL` for the build. Expected: exit 0. Then `next start` with `SITE_URL=https://runtime.example` and check:
  - `robots.txt` names `https://runtime.example/sitemap.xml`; the sitemap has `https://runtime.example/blog/a`; `grep -r localhost:3000 .next/server/app` finds neither route
  - `/blog/a` has one canonical and one JSON-LD script; with the user agent `Twitterbot/1.0` the canonical stands before `</head>`
  - `/blog/old` answers 308 with `no-store`; `/blog/none` answers 404
- [ ] **Step 4: Prove the sitemap rule in the same app** with three extra routes, one build each where the build must fail:
  - `"use cache"` around `createSitemap` with a static source and a CMS source: with the CMS down at build, `next build` fails and names the source; built with the CMS up, then CMS down and the tag revalidated, three visits still get the full list
  - a source that calls `connection()` or fetches with `no-store`, without `connection()` in the route: the build passes in both modes of `cacheComponents`, the route is `ƒ`, and the build output has no `seo.sitemap.source_failed`
  - a prerendered page whose product has an invalid price: the build passes and prints `seo.schema.offer_skipped`
- [ ] **Step 5: Stop the servers you started**, delete the app's `.next`, and put the route table and the answers in the report.
- [ ] **Step 6: Commit**: `docs(seo): replace force-dynamic with recipes for Cache Components`, `test(seo): read the fixture routes at request time`

---

### Task 10: Docs, skill and changesets

**Files:**
- Modify: `packages/seo/README.md`, `docs/packages/seo/README.md`, `docs/packages/PAYLOAD-SUITE.md` (section H), `docs/skills/DOMAIN-SKILLS.md` (section L), `apps/docs/src/content/docs/packages/seo/{index,guides,api,agents,optimization}.mdx`, `apps/docs/examples/seo.ts`, `skills/seo/SKILL.md`, `skills/seo/references/{api-contract,integration}.md`, `skills/seo/evals/{evals,trigger-evals}.json`
- Create: `skills/seo/references/migration-v1-v2.md`, `.changeset/seo-{sitemap,cache-components,urls,structured-data,robots,public-dates,redirects,options}.md`

- [ ] **Step 1: State what the code does now** in all of these places: the recipes of Task 9; `onSourceError`; parallel sources; `sitemaps`; the product fields; `locale`; `resolveMetadata` and `resolveJsonLd`; the date table and the backfill script of Task 6; the redirect table of Task 8 with `seoAutomatic`; the custom branch of the route lookup; the freshness check; the preview URL; the events `seo.schema.rating_skipped` and `seo.redirect.replaced`. Limits: a redirects collection with further required fields; a slug changed by a field hook is saved without a transaction guard. `grep -rn "force-dynamic\|isolates a failing\|throws only" packages/seo/README.md docs/packages skills/seo apps/docs/src/content/docs/packages/seo` finds no old statement.
- [ ] **Step 2: Update the evals.** Eval 1 asks for `connection()` in place of `force-dynamic`; eval 2 asks for the default failure and says when `"skip"` fits; eval 4 has the redirect table. Add one: "`next build` refuses `dynamic` in `app/sitemap.ts`, and `robots.txt` shows the URL of the build machine".
- [ ] **Step 3: Write the changesets**, each only for `"@nexload-sdk/seo": major`, with these breaks as before and after; `migration-v1-v2.md` has the same rows in the order an app applies them:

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
| Custom robots rule for `*` | only the group `*` | every group that no preset blocks; with `*` disallow `/`, also the AI search bots and a named rule without `allow: /` are closed |
| `publishedAt` in a trusted create | replaced by the current time | kept |
| A published document that is older than the plugin | `publishedAt` stays `null` | gets its `createdAt` at the next public save |
| Unknown name in `freshness` | accepted, the date never moves | Payload does not start |
| `from` of a redirect | stored as typed | stored as the lookup key |
| `toRedirectKey("/blog/c%23")`, the same for `%3F` and an encoded space at the end | `/blog/c#` | `/blog/c%23` |
| `toRedirectKey("/a//")` | `/a/` | `/a` |
| A reference row to a deleted page, or one that the plugin wrote for another page | kept | replaced |

  - Database (R8): with `redirects: true`, `redirects` gets the boolean column `seo_automatic`, and `_redirects_v` gets `version_seo_automatic` if the collection has versions. Create the migration and run it before the new CMS takes traffic, because every write to `redirects` names the column. Take the exact names from `payload.db.tables`.
  - `seo-public-dates.md`: what happens to older documents, the backfill script, the warning about `payload.update`, and that the admin shows the filled date after the next save. Three groups that the script does not select, each with what to do:
    - documents imported under the last major have the time of the import as both dates. A stored date is never replaced, not even by a trusted `payload.update`, so they need the same `payload.db.updateOne` call with a filter of their own, for example the time range of the import, and with both dates in `data`
    - documents that were already unpublished when the plugin arrived get the time of their next publish; to keep the old date, write `publishedAt` and `contentUpdatedAt` in the same way
    - trashed documents, because `payload.find` leaves them out without `trash: true`
  - `seo-redirects.md`: rows from before the upgrade count as manual; a script that saves each row once with `payload.update({ collection: "redirects", id, data: { from } })` normalizes `from`. It leaves out the rows with `seoAutomatic: true`, because a save makes a row a manual one. It goes on after a `ValidationError` and names the row: two rows that become equal are refused, so delete one, and so is a row whose page is gone. Before the script, look at each row whose `from` has a literal `?` or `#`, or ends in a space. The last major stored an encoded one decoded; the key now keeps it as `%3F` or `%23`. If the character belongs to the path, write it encoded. If it starts a query or a fragment, the script drops that part; a row without a path, such as `/?p=12`, matches no request, so delete it. If the collection has drafts, the script leaves out a row with a pending draft and names it, because `payload.update` would write the draft over the live row.
  - `seo-sitemap.md`: needs the logger of the same release. What an app can delete: code that adds a brand to the JSON-LD string, and code that restores `openGraph.locale`.
  - Deploy order (R7): the JSON of the endpoints only gained optional fields, so web and CMS can deploy in any order.
- [ ] **Step 4: Verify the unit.** With `$HEAVY` and `--concurrency=2`: `pnpm exec turbo run build lint test --filter=@nexload-sdk/seo`; all files of `test/integration` one by one, with `SEO_POSTGRES_URL`; `pnpm skills:check`; `node --test scripts/tests/*.test.mjs`; `pnpm --filter docs build`; `pnpm exec changeset status`. Measure line coverage of the package's own source with `node --test --experimental-test-coverage --enable-source-maps`: at least 90 %, or name what a unit test cannot reach. Then `git status --short`: restore generated docs that the build changed, only those files.
  Expected: all green. Report test counts per database, coverage, and what was not run.
- [ ] **Step 5: Commit**: `docs(seo): describe sitemap failures, dates, redirects and product data`, `chore(changeset): describe the seo breaks`
