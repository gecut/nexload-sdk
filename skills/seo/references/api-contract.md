# API Contract

## `@nexload-sdk/seo` (`.`)

Runtime: Universal (Node.js / Browser), ESM only (`sideEffects: false`). Never imports `next`, `payload`, or `@payloadcms/*`.

```ts
import type { Money } from "@nexload-sdk/persian/money";

export type SeoImage = { url: string; alt: string; width?: number; height?: number };

export type SeoEntity =
  | { kind: "article"; author: { id: string; name: string } }
  | SeoProductEntity;

export type SeoProductEntity = {
  kind: "product";
  sku: string;
  images: string[];
  price?: Money;
  inStock: boolean;
  brand?: { name: string };
  gtin?: string; // with its leading zeros
  mpn?: string;
  color?: string | string[];
  material?: string | string[];
  size?: string | string[];
  additionalProperty?: Array<{ name: string; value: string }>;
  aggregateRating?: { value: number; count: number; best?: number };
};

export type SeoDocument = {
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

export type SeoRoute =
  | { kind: "page"; page: SeoDocument }
  | { kind: "redirect"; location: string }
  | { kind: "missing" };

export type SeoAiCrawlerPolicy = "allow-all" | "search-only" | "block-all-ai";

export type SeoSite = {
  url: string;
  name: string;
  locale?: string; // such as fa_IR or fa-IR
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

/** Upload value as Payload REST returns it at depth=1, or an unpopulated id. */
export type SeoUploadValue =
  | { url?: string | null; alt?: string | null; width?: number | null; height?: number | null }
  | string
  | number
  | null
  | undefined;

/** JSON of the `seo-settings` global (Payload REST, depth=1). Every field optional. */
export type SeoSettingsDoc = {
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

/** A collection document as Payload REST returns it (depth=1). */
export type SeoSourceDoc = {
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

export function toSeoSite(
  settings: SeoSettingsDoc | null | undefined,
  options: { url: string; locale?: string },
): SeoSite;

export function toSeoDocument(
  doc: SeoSourceDoc,
  options: {
    path: string;
    entity?: SeoEntity;
    breadcrumbs?: SeoDocument["breadcrumbs"];
  },
): SeoDocument;

export function toRedirectKey(path: string): string;
```

### `toSeoSite` Defaults & Normalization

| Field | Default / Normalization |
| --- | --- |
| `url` | Validated by `assertSiteUrl(options.url)` — returns origin without trailing slash. Throws `TypeError` on credentials (`"Site URL must not contain credentials"`), non-`https:` except `http:` on `localhost` / `127.0.0.1` / `[::1]` (`"Site URL must use https (or http for localhost)"`), or any path/query/hash (`"Site URL must be an origin without path, query, or hash"`). |
| `name` | `general.siteName` if string, else `""`. |
| `locale` | `options.locale` as given; no key if it is empty. |
| `titleTemplate` | `general.titleTemplate` if it is a string containing `"%s"` exactly once, else `"%s"`. |
| `defaultImage` | Mapped from `general.defaultImage` when populated with non-empty `url` (`alt` defaults to `""`, finite `width`/`height` preserved); omitted otherwise. |
| `organization` | `name`: string or `""`; `sameAs`: non-empty `url` strings; `logoUrl`: set from `organization.logo.url` when populated. |
| `indexing` | `general.indexing ?? true`. |
| `verification` | `{ google?, bing?, yandex? }` keeping non-empty strings only. |
| `robots.aiCrawlers` | `"allow-all" \| "search-only" \| "block-all-ai"`, defaults to `"search-only"`. |
| `robots.disallow` | Non-empty `path` strings from `robots.disallow`. |
| `robots.rules` | Entries with non-empty `userAgent`, each with `allow` and `disallow` arrays of non-empty `path` strings. |
| `sitemap` | `disabledSources`: non-empty strings; `excludePaths`: non-empty `path` strings; `images`: `sitemap.images ?? true`. |

### `toRedirectKey(path)` Rules

- Strips `#fragment` and `?query`.
- Ensures a leading `/` and strips every trailing `/` (except `"/"`).
- Safely decodes each segment (escaping lone `%` as `%25` before `decodeURIComponent`), then escapes `%`, `/`, `?` and `#` inside segments, and whitespace at the end of the path, before joining with `/`.
- A key is the key of itself: `toRedirectKey(toRedirectKey(path)) === toRedirectKey(path)`.

---

## `@nexload-sdk/seo/next` (`./next`)

Runtime: Next.js App Router (`next >=16.4.5 <17.0.0`). Never imports `payload` or `@payloadcms/*`.

```ts
import type { Metadata, MetadataRoute } from "next";
import type { Logger } from "@nexload-sdk/logger";
import type { SeoDocument, SeoSite } from "@nexload-sdk/seo";

export type SeoSitemapSource = (
  page: number,
) => Promise<{ docs: SeoDocument[]; hasNextPage: boolean }>;

export function resolveMetadata(doc: SeoDocument, site: SeoSite): Metadata;

export function resolveJsonLd(
  doc: SeoDocument,
  site: SeoSite,
  options?: { logger?: Logger },
): string | null;

export function resolveSeo(
  doc: SeoDocument,
  site: SeoSite,
  options?: { logger?: Logger },
): { metadata: Metadata; jsonLd: string | null };

export function createSitemap(options: {
  site: SeoSite;
  sources: Record<string, SeoSitemapSource>;
  logger?: Logger;
  onSourceError?: "throw" | "skip"; // default "throw"
}): () => Promise<MetadataRoute.Sitemap>;

export function createRobots(options: {
  site: SeoSite;
  disallow?: string[];
  sitemaps?: string[]; // default: /sitemap.xml
}): MetadataRoute.Robots;
```

The entry holds no cache directive and reads no clock and no environment variable. The app decides with `connection()` or `"use cache"`.

### `resolveMetadata`, `resolveJsonLd` and `resolveSeo` Behavior

`resolveSeo(doc, site, options)` returns `{ metadata: resolveMetadata(doc, site), jsonLd: resolveJsonLd(doc, site, options) }`. Only the JSON-LD part logs.

- `metadata.metadataBase`: `new URL(site.url)`.
- `metadata.title`: `{ absolute: formattedTitle }` using `site.titleTemplate` (`%s` replaced by `doc.meta.title || doc.title`, or `site.name` if empty).
- `metadata.alternates.canonical`: the valid `meta.canonicalUrl` (a relative path or a same-origin URL), else `doc.path`. An override that differs from `doc.path` only by a trailing slash or by its spelling is the page itself.
- URLs: each path segment is encoded once, and `: @ , ; = + $ &` stay as they are. An absolute URL stays as the URL parser writes it, without its fragment and with a lone `%` as `%25`. An image or logo that starts with `//` keeps its host and gets the protocol of the site.
- Images: `doc.meta.image`, else `site.defaultImage`, also when the first one gives no web URL.
- `metadata.robots`: `{ index: site.indexing && !doc.meta.noIndex, follow: !doc.meta.noFollow, "max-image-preview": "large" }`, plus `nosnippet: true` when `doc.meta.noSnippet === true`.
- `metadata.openGraph`: `type: "article"` (with `publishedTime` and `modifiedTime: doc.contentUpdatedAt ?? doc.publishedAt` when present) if `doc.entity?.kind === "article"`, else `type: "website"`; `locale` with `_` when `site.locale` is set.
- `metadata.twitter`: `card: "summary_large_image"` when an OG image resolves, else `"summary"`.
- `metadata.verification`: includes `google`, `yandex`, and `other: { "msvalidate.01": bing }` when set on `site.verification`.
- `jsonLd`: `null` when `!site.indexing || doc.meta.noIndex || !isSelfCanonical(doc, site.url)`. Otherwise an escaped JSON string (`<`, `>`, `&`, `\u2028`, `\u2029` escaped) with `@context: "https://schema.org"` and `@graph` nodes:
  - `Organization` (`${origin}/#organization`) and `WebSite` (`${origin}/#website`); an empty name becomes the name of the other one, then the host name
  - `inLanguage` with `-` on `WebSite` and `Article` when `site.locale` is set
  - `BreadcrumbList` (`${canonical}#breadcrumb`) when `doc.breadcrumbs` is non-empty
  - `Person` + `Article` (`${canonical}#article`) when `doc.entity?.kind === "article"` (`dateModified` uses `doc.contentUpdatedAt ?? doc.publishedAt`)
  - `Product` (`${canonical}#product`) when `doc.entity?.kind === "product"`; `name` is `doc.title`, or `meta.title` if the title is empty; `brand`, `gtin`, `mpn`, `color`, `material`, `size` and `additionalProperty` without their empty values; `aggregateRating` when `1 <= value <= (best ?? 5)` and `count` is a positive integer (`count: 0` leaves it out silently, any other invalid rating logs `seo.schema.rating_skipped`); when `price` is defined, `Offer` converts it to `"IRR"` via `convertMoney` (`@nexload-sdk/persian/money`) with decimal string `price`, or omits `offers` and logs `seo.schema.offer_skipped` (`warn`) if conversion throws or `converted.amount < 0`.

### `createSitemap` Behavior

- Returns `[]` immediately when `!site.indexing`.
- Skips source keys listed in `site.sitemap.disabledSources`.
- Paginates each source starting at `page = 1` up to `MAX_PAGES = 1000`. If `hasNextPage` is still `true` after 1000 pages, throws `Error("Sitemap source exceeded 1000 pages")`, which is a failed source.
- Sources run at the same time, the pages of one source one after the other. The order of `sources` decides the order of the entries.
- **Failed source, `onSourceError: "throw"` (default):** throws `Error("Sitemap sources failed: a, b")` after all sources have settled, with the error, or an `AggregateError` of several, as `cause`. It logs nothing.
- **Failed source, `onSourceError: "skip"`:** logs `seo.sitemap.source_failed` (`warn`) for each and returns the others. Throws `Error("All sitemap sources failed")` if none is left. Only for a sitemap that is not cached.
- Any other value of `onSourceError` throws a `TypeError` from `createSitemap`.
- **Signals of Next.js:** an error of `connection()`, `notFound()`, `redirect()` or a dynamic read, also inside `cause`, leaves as the same object in both modes and wins over other failures.
- **Eligibility:** Includes documents where `!doc.meta.noIndex && isSelfCanonical(doc, site.url) && !isExcludedPath(doc.path, excludedPrefixes)`.
- **`lastModified`:** Uses `doc.contentUpdatedAt ?? doc.publishedAt`, included as `.toISOString()` only when `Number.isFinite(Date.parse(lastModified))`.
- **Images:** Includes resolved `doc.entity.images` when `site.sitemap.images` is `true` and `doc.entity?.kind === "product"`.
- **Deduplication & XML escaping:** Deduplicates by `entry.url` and XML-escapes `&`, `<`, `>`, `"`, `'` on `url` and `images`.
- **Size warning:** Logs `seo.sitemap.size_warning` (`warn`) when `entries.length >= 45000`; the text changes above 50,000.

### `createRobots` Behavior & AI Crawler Presets

- Search agents: `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`.
- Training agents: `GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `CCBot`.
- Baseline disallows: `unique([...(options.disallow ?? []), ...site.robots.disallow])` applied, together with the paths of custom rules for `*`, to every group that no preset blocks. A named group gets a shared `allow` only if a shared `disallow` covers it and no `disallow` of the group itself does; `*` and `$` in a pattern count.
- Presets:
  - `"allow-all"`: no AI agent blocks; `*` follows baseline disallows.
  - `"search-only"` (default): search agents allowed (with baseline disallows); training agents `Disallow: /`.
  - `"block-all-ai"`: both search and training agents `Disallow: /`.
- Custom `site.robots.rules` are matched case-insensitively by `userAgent`; a custom rule cannot re-open an agent blocked by the active preset.
- `sitemap`: `"${site.url}/sitemap.xml"`, or the list `sitemaps` as absolute URLs. No `sitemap` when `site.indexing` is `false` or `sitemaps` is empty.

---

## `@nexload-sdk/seo/payload` (`./payload`)

Runtime: Node.js / Payload CMS (`payload >=3.95.0 <4.0.0`, `@payloadcms/plugin-seo >=3.95.0 <4.0.0`). Never imports `next`. Admin stylesheet: `@nexload-sdk/seo/payload/admin.css`.

```ts
import type { GlobalConfig, Plugin } from "payload";

type GlobalAccess = NonNullable<GlobalConfig["access"]>;

export type NexloadSeoCollectionOptions = {
  freshness?: string[];
  path?: (doc: { slug?: string | null } & Record<string, unknown>) => string;
};

export type NexloadSeoOptions = {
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

export function nexloadSeo(options: NexloadSeoOptions): Plugin;
```

### `seo-settings` Global Tabs & Fields

Global slug: `"seo-settings"`. `access`: `{ read: options.settingsAccess.read ?? (() => true), update: options.settingsAccess.update }`.

| Tab | Fields |
| --- | --- |
| `general` | `siteName` (text), `titleTemplate` (text, default `"%s"`, validated to contain `%s` once), `defaultImage` (upload to `uploadsCollection` when set), `indexing` (checkbox, default `true`), `verification` (group: `google`, `bing`, `yandex`) |
| `organization` | `name` (text), `logo` (upload to `uploadsCollection` when set), `sameAs` (array of `{ url }`, validated `https://` URLs) |
| `robots` | `aiCrawlers` (select: `"allow-all" \| "search-only" \| "block-all-ai"`, default `"search-only"`), `disallow` (array of `{ path }` starting with `/`), `rules` (array of `{ userAgent, allow: [{ path }], disallow: [{ path }] }`) |
| `sitemap` | `disabledSources` (select `hasMany` from `sitemapSources`, when non-empty), `excludePaths` (array of `{ path }` starting with `/`), `images` (checkbox, default `true`) |

### Publication Date & Redirect Rules

- Adds read-only sidebar `date` fields `publishedAt` and `contentUpdatedAt` to each configured collection, plus `@payloadcms/plugin-seo` (`tabbedUI: true`, `nexload-seo-meta` class) with extra `meta` fields `canonicalUrl`, `noIndex`, `noFollow`, `noSnippet`.
- **Write classification:** `"draft-only"` (draft saves, trashing via `deletedAt`, or `restoreVersion` with `draft: true`), `"publish"` (initial publish or transition to `"published"`), `"public-update"` (update of an already-published document).
- **Given dates:** field access drops `publishedAt` and `contentUpdatedAt` of a caller without `overrideAccess`. A copy (`duplicate`) does not take the dates of the original.

| Field | Value of a write |
| --- | --- |
| `publishedAt` | stored, else given, else `createdAt` if the document was public before this write, else the current time for a publish, else empty |
| `contentUpdatedAt` on a publish | the current time if one is stored, else given, else the `publishedAt` of this write |
| `contentUpdatedAt` on another write | stored, else given, else empty; the current time if a `freshness` field changed in a public update |
| `contentUpdatedAt` after an unpublish | if it is empty: the `publishedAt` |

- **`freshness`:** names from the top level of the stored document: a field, a field in a row, a collapsible or an unnamed tab, a named tab, `meta`, an upload field such as `filename`. Checked before the `onInit` of the app.
- **Search preview:** its page URL comes from `path` and `siteUrl`. No URL without `path`, or if `path` throws.
- **Automatic redirects (`redirects: true`):** need database transactions, checked when a public update changes the path before the field hooks run. A slug that a field hook changes gets its redirect without this check. The key of the old path decides:

| Row for the old path | Result | Event |
| --- | --- | --- |
| none | create | `info` `seo.redirect.written` |
| `custom`, or a reference to this document | keep | `info` `seo.redirect.preserved` |
| reference without a target, or to a deleted document | replace | `info` `seo.redirect.replaced`, `reason: "target-missing"` |
| reference to another document, `seoAutomatic: true` | replace | `info` `seo.redirect.replaced`, `reason: "path-reused"` |
| reference to another document, `seoAutomatic` not `true` | keep | `warn` `seo.redirect.preserved`, `reason: "other-document"` |

- **`seoAutomatic`:** hidden checkbox of the `redirects` collection, `true` for a row of the plugin and `false` after any update or copy. No caller can set it. SQL columns: `redirects.seo_automatic`, and `_redirects_v.version_seo_automatic` if the collection has versions.
- **`from`:** stored as `toRedirectKey(from)` on every save. A URL on `siteUrl` gives the key of its path. A URL of another site, and a query or fragment without a path, stay as typed and match no request.
- **`type`:** if the collection requires it without a default, the plugin writes `"308"`, else `"301"`. A further required field without a default refuses the rename with a `ValidationError`.

### Startup & Runtime Errors (`[nexload-seo]`)

- `[nexload-seo] settingsAccess.update is required`
- `[nexload-seo] Payload content localization (config.localization) is not supported`
- `[nexload-seo] experimental.localizeStatus is not supported`
- `[nexload-seo] collection "${slug}" is not defined in config.collections`
- `[nexload-seo] collection "${slug}" is an auth collection; SEO fields are not supported on auth collections`
- `[nexload-seo] collection "${slug}" already defines "${reserved}"; the SEO plugin owns this field`
- `[nexload-seo] collection "${slug}" already defines "meta"; migrate it into the plugin-seo meta group first`
- `[nexload-seo] collection "${slug}" must define "path" when redirects is enabled`
- `[nexload-seo] uploadsCollection "${options.uploadsCollection}" is not defined in config.collections`
- `[nexload-seo] redirects: true requires @payloadcms/plugin-redirects to be configured before nexloadSeo`
- `[nexload-seo] @payloadcms/plugin-redirects "collections" must include "${slug}"`
- `[nexload-seo] collection "redirects" already defines "seoAutomatic"; the SEO plugin owns this field`
- `[nexload-seo] the redirects collection requires "type" but offers neither "308" nor "301"; offer one or set a defaultValue`
- `[nexload-seo] collection "${slug}" has no top-level field "${name}" for freshness`
- `[nexload-seo] collection "${slug}" does not store the field "${name}", so freshness cannot see its change` (a `join` or `virtual` field)
- `[nexload-seo] a global named "seo-settings" already exists`
- `[nexload-seo] automatic redirects require database transactions; enable them on the database adapter` (thrown only when a public write changes the document path)

---

## Log Events

Structured logs use `@nexload-sdk/logger` child loggers (`module: "seo-next"` in `@nexload-sdk/seo/next`, `module: "payload-seo"` in `@nexload-sdk/seo/payload`).

| Event | Module | Level | Fields & Notes |
| --- | --- | --- | --- |
| `seo.sitemap.source_failed` | `seo-next` | `warn` | `source`, `err`; only with `onSourceError: "skip"`: a source failed or has more than 1,000 pages, and its entries are missing. |
| `seo.sitemap.size_warning` | `seo-next` | `warn` | `count`; from 45,000 entries on. The text says if the sitemap is over the limit of 50,000. |
| `seo.schema.offer_skipped` | `seo-next` | `warn` | `documentId`; Product `Offer` omitted from JSON-LD due to invalid or negative price. |
| `seo.schema.rating_skipped` | `seo-next` | `warn` | `documentId`; rating omitted due to an invalid value or count. |
| `seo.redirect.written` | `payload-seo` | `info` | `from`, `collection`, `id`; automatic reference redirect row created on published path change. |
| `seo.redirect.replaced` | `payload-seo` | `info` | `from`, `collection`, `id`, `reason` (`target-missing`, `path-reused`); a rename replaced the row of the old path. |
| `seo.redirect.preserved` | `payload-seo` | `info`, `warn` | `from`, `collection`, `id`; a rename kept the row of the old path. `warn` with `reason: "other-document"`. |
