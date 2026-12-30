# API Reference & Compatibility

Public exports, runtime constraints, and logging events.

**Topic:** api
**Package:** `@nexload-sdk/seo` v1.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seo/api/
The inventory is generated from the package source exports across `.`, `./next`, and `./payload`.

## Functions

### `createRobots`

```ts
createRobots(options: { site: SeoSite; disallow?: string[]; sitemaps?: string[]; }) => MetadataRoute.Robots
```

**Exported from:** `@nexload-sdk/seo/next`

Generate Next.js `robots.txt` rules with AI crawler presets and baseline disallows.

A crawler with a group of its own ignores the group `*`. Therefore the baseline and the custom
rules for `*` go into every group that no preset blocks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/next/robots.ts#L119)

### `createSitemap`

```ts
createSitemap(options: { site: SeoSite; sources: Record<string, SeoSitemapSource>; logger?: Logger; onSourceError?: "throw" | "skip"; }) => () => Promise<MetadataRoute.Sitemap>
```

**Exported from:** `@nexload-sdk/seo/next`

Create a Next.js sitemap collector with pagination and deduplication. The sources are read at the
same time and merged in the order of `sources`; of two entries with one URL the first one stays.

An error that Next.js uses to steer a render, such as the one of `notFound()`, always reaches
Next.js.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/next/sitemap.ts#L154)

### `nexloadSeo`

```ts
nexloadSeo(options: NexloadSeoOptions) => Plugin
```

**Exported from:** `@nexload-sdk/seo/payload`

Payload CMS plugin that installs SEO meta fields, `seo-settings` global, and Persian labels.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/payload/plugin.ts#L16)

### `resolveJsonLd`

```ts
resolveJsonLd(doc: SeoDocument, site: SeoSite, options?: { logger?: Logger; }) => string | null
```

**Exported from:** `@nexload-sdk/seo/next`

Build an escaped JSON-LD `@graph` string for indexable, self-canonical pages.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/next/graph.ts#L197)

### `resolveMetadata`

```ts
resolveMetadata(doc: SeoDocument, site: SeoSite) => Metadata
```

**Exported from:** `@nexload-sdk/seo/next`

Resolve Next.js `Metadata` for a document and site, without the work of the JSON-LD.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/next/metadata.ts#L165)

### `resolveSeo`

```ts
resolveSeo(doc: SeoDocument, site: SeoSite, options?: { logger?: Logger; }) => { metadata: Metadata; jsonLd: string | null; }
```

**Exported from:** `@nexload-sdk/seo/next`

Resolve Next.js `Metadata` and JSON-LD script payload for a document and site.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/next/resolve.ts#L11)

### `toRedirectKey`

```ts
toRedirectKey(path: string) => string
```

**Exported from:** `@nexload-sdk/seo`

Normalize a path into a canonical redirect lookup key with decoded segments and preserved separators.
What would read as syntax stays encoded: `%`, `/`, `?`, `#` and whitespace at the end. So a key is the key of itself,
and a stored key can be normalized again.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/url.ts#L148)

### `toSeoDocument`

```ts
toSeoDocument(doc: SeoSourceDoc, options: { path: string; entity?: SeoEntity; breadcrumbs?: SeoDocument["breadcrumbs"]; }) => SeoDocument
```

**Exported from:** `@nexload-sdk/seo`

Project a Payload collection document into a normalized `SeoDocument` contract.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/document.ts#L41)

### `toSeoSite`

```ts
toSeoSite(settings: SeoSettingsDoc | null | undefined, options: { url: string; locale?: string; }) => SeoSite
```

**Exported from:** `@nexload-sdk/seo`

Project a Payload `seo-settings` global document into a normalized `SeoSite` contract.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/site.ts#L103)

## Types

### `NexloadSeoCollectionOptions`

```ts
type NexloadSeoCollectionOptions = {
  /** Top-level fields whose change moves `contentUpdatedAt`. Payload does not start if one is not stored. */
  freshness?: string[];
  path?: (doc: { slug?: string | null } & Record<string, unknown>) => string;
};
```

**Exported from:** `@nexload-sdk/seo/payload`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/payload/options.ts#L7)

### `NexloadSeoOptions`

```ts
type NexloadSeoOptions = {
  siteUrl: string;
  settingsAccess: {
    update: NonNullable<GlobalAccess["update"]>;
    read?: GlobalAccess["read"];
  };
  collections: Record<string, NexloadSeoCollectionOptions>;
  uploadsCollection?: string;
  redirects?: boolean;
  sitemapSources?: string[];
};
```

**Exported from:** `@nexload-sdk/seo/payload`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/payload/options.ts#L13)

### `SeoAiCrawlerPolicy`

```ts
type SeoAiCrawlerPolicy = "allow-all" | "search-only" | "block-all-ai";
```

**Exported from:** `@nexload-sdk/seo`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L53)

### `SeoDocument`

```ts
type SeoDocument = {
  id: string;
  path: string;
  title: string;
  meta: {
    title?: string;
    description?: string;
    image?: SeoImage;
    canonicalUrl?: string;
    noIndex?: boolean;
    noFollow?: boolean;
    noSnippet?: boolean;
  };
  publishedAt?: string;
  contentUpdatedAt?: string;
  breadcrumbs?: ReadonlyArray<{ name: string; path: string }>;
  entity?: SeoEntity;
};
```

**Exported from:** `@nexload-sdk/seo`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L29)

### `SeoEntity`

```ts
type SeoEntity =
  | { kind: "article"; author: { id: string; name: string } }
  | SeoProductEntity;
```

**Exported from:** `@nexload-sdk/seo`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L25)

### `SeoImage`

```ts
type SeoImage = { url: string; alt: string; width?: number; height?: number };
```

**Exported from:** `@nexload-sdk/seo`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L3)

### `SeoProductEntity`

```ts
type SeoProductEntity = {
  kind: "product";
  sku: string;
  images: string[];
  price?: Money;
  inStock: boolean;
  brand?: { name: string };
  /** The barcode number, with its leading zeros. */
  gtin?: string;
  /** The part number of the manufacturer. */
  mpn?: string;
  color?: string | string[];
  material?: string | string[];
  size?: string | string[];
  /** Attributes that have no field of their own. */
  additionalProperty?: Array<{ name: string; value: string }>;
  /** `value` is between 1 and `best`, which is 5 if you leave it out. `count` is the number of ratings. */
  aggregateRating?: { value: number; count: number; best?: number };
};
```

**Exported from:** `@nexload-sdk/seo`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L5)

### `SeoRoute`

```ts
type SeoRoute =
  | { kind: "page"; page: SeoDocument }
  | { kind: "redirect"; location: string }
  | { kind: "missing" };
```

**Exported from:** `@nexload-sdk/seo`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L48)

### `SeoSettingsDoc`

```ts
type SeoSettingsDoc = {
  general?: {
    siteName?: string | null;
    titleTemplate?: string | null;
    defaultImage?: SeoUploadValue;
    indexing?: boolean | null;
    verification?: {
      google?: string | null;
      bing?: string | null;
      yandex?: string | null;
    } | null;
  } | null;
  organization?: {
    name?: string | null;
    logo?: SeoUploadValue;
    sameAs?: ReadonlyArray<{ url?: string | null }> | null;
  } | null;
  robots?: {
    aiCrawlers?: SeoAiCrawlerPolicy | null;
    disallow?: ReadonlyArray<{ path?: string | null }> | null;
    rules?: ReadonlyArray<{
      userAgent?: string | null;
      allow?: ReadonlyArray<{ path?: string | null }> | null;
      disallow?: ReadonlyArray<{ path?: string | null }> | null;
    }> | null;
  } | null;
  sitemap?: {
    disabledSources?: ReadonlyArray<string> | null;
    excludePaths?: ReadonlyArray<{ path?: string | null }> | null;
    images?: boolean | null;
  } | null;
};
```

**Exported from:** `@nexload-sdk/seo`

JSON of the `seo-settings` global (Payload REST, depth=1). Every field optional.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L82)

### `SeoSite`

```ts
type SeoSite = {
  url: string;
  name: string;
  /** The language of the pages, such as `fa_IR` or `fa-IR`. */
  locale?: string;
  titleTemplate: string;
  defaultImage?: SeoImage;
  organization: { name: string; logoUrl?: string; sameAs: string[] };
  indexing: boolean;
  verification: { google?: string; bing?: string; yandex?: string };
  robots: {
    aiCrawlers: SeoAiCrawlerPolicy;
    disallow: string[];
    rules: ReadonlyArray<{ userAgent: string; allow: string[]; disallow: string[] }>;
  };
  sitemap: { disabledSources: string[]; excludePaths: string[]; images: boolean };
};
```

**Exported from:** `@nexload-sdk/seo`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L55)

### `SeoSitemapSource`

```ts
type SeoSitemapSource = (
  page: number,
) => Promise<{ docs: SeoDocument[]; hasNextPage: boolean }>;
```

**Exported from:** `@nexload-sdk/seo/next`

Public type exported by @nexload-sdk/seo.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/next/sitemap.ts#L16)

### `SeoSourceDoc`

```ts
type SeoSourceDoc = {
  id: string | number;
  title?: string | null;
  publishedAt?: string | null;
  contentUpdatedAt?: string | null;
  meta?: {
    title?: string | null;
    description?: string | null;
    image?: SeoUploadValue;
    canonicalUrl?: string | null;
    noIndex?: boolean | null;
    noFollow?: boolean | null;
    noSnippet?: boolean | null;
  } | null;
};
```

**Exported from:** `@nexload-sdk/seo`

A collection document as Payload REST returns it (depth=1).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L116)

### `SeoUploadValue`

```ts
type SeoUploadValue =
  | { url?: string | null; alt?: string | null; width?: number | null; height?: number | null }
  | string
  | number
  | null
  | undefined;
```

**Exported from:** `@nexload-sdk/seo`

Upload value as Payload REST returns it at depth=1, or an unpopulated id.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seo/src/types.ts#L74)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only (`"type": "module"`), Node `^22.23.5 || ^24.22.3 || >=26.13.1`.
* **`@nexload-sdk/seo`:** Universal (Node.js and browser). Never imports `next`, `payload`, or any `@payloadcms/*` package.
* **`@nexload-sdk/seo/next`:** Runs in Next.js 16 App Router (`next >=16.4.5 <17.0.0`). Never imports `payload` or any `@payloadcms/*` package.
* **`@nexload-sdk/seo/payload`:** Runs in Node.js on the Payload CMS server (`payload >=3.95.0 <4.0.0`, `@payloadcms/plugin-seo >=3.95.0 <4.0.0`). Never imports `next`.
* **`@nexload-sdk/seo/payload/admin.css`:** Payload Admin UI stylesheet for bidirectional/RTL search preview rules (`.nexload-seo-meta`).

## Behavior of the main exports

| Export | Option or input | What it does |
| --- | --- | --- |
| `resolveMetadata(doc, site)` | – | Next.js `Metadata`: absolute title, canonical, robots, Open Graph, Twitter, verification |
| `resolveJsonLd(doc, site, options?)` | `logger` | escaped JSON-LD, or `null` for a page that is `noIndex` or has its canonical elsewhere |
| `resolveSeo(doc, site, options?)` | `logger` | both, as `{ metadata, jsonLd }` |
| `createSitemap(options)` | `onSourceError: "throw"` (default) | a failed source fails the sitemap with `Sitemap sources failed: <names>` |
| | `onSourceError: "skip"` | logs the source and returns the others; throws only if every source fails |
| `createRobots(options)` | `sitemaps` | paths or URLs of the sitemap files; default `/sitemap.xml`; `[]` names none |
| `toSeoSite(settings, options)` | `locale` | `openGraph.locale` and `inLanguage`, such as `fa_IR` or `fa-IR` |
| `toSeoDocument(doc, options)` | `entity` with `kind: "product"` | `brand`, `gtin`, `mpn`, `color`, `material`, `size`, `additionalProperty`, `aggregateRating`, all optional |
| `nexloadSeo(options)` | `freshness` | names of stored top-level fields; Payload does not start if one does not exist |
| | `redirects: true` | adds the hidden field `seoAutomatic` to the `redirects` collection |

An error that Next.js uses to steer a render, such as the one of `connection()`, `notFound()` or `redirect()`, always leaves `createSitemap` unchanged.

## Logging Events

Structured logs use `@nexload-sdk/logger` child loggers (`{ module: "seo-next" }` in `@nexload-sdk/seo/next`, `{ module: "payload-seo" }` in `@nexload-sdk/seo/payload`):

| Event | Level | Where | Meaning |
| --- | --- | --- | --- |
| `seo.sitemap.source_failed` | `warn` | `createSitemap` | Only with `onSourceError: "skip"`: a source failed or has more than 1,000 pages, and its entries are missing |
| `seo.sitemap.size_warning` | `warn` | `createSitemap` | The sitemap has 45,000 entries or more. The text says if it is over the limit of 50,000 |
| `seo.schema.offer_skipped` | `warn` | `resolveJsonLd`, `resolveSeo` | The `Offer` is left out: invalid or negative price |
| `seo.schema.rating_skipped` | `warn` | `resolveJsonLd`, `resolveSeo` | The rating is left out: invalid value or count |
| `seo.redirect.written` | `info` | `nexloadSeo` | A rename wrote a redirect |
| `seo.redirect.replaced` | `info` | `nexloadSeo` | A rename replaced the redirect of the old path. `reason` is `target-missing` or `path-reused` |
| `seo.redirect.preserved` | `info`, `warn` | `nexloadSeo` | A rename kept the redirect of the old path. `warn` with `reason: "other-document"`: the old path leads to another page |
