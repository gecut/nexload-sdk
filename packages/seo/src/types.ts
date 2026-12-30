import type { Money } from "@nexload-sdk/persian/money";

export type SeoImage = { url: string; alt: string; width?: number; height?: number };

export type SeoProductEntity = {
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

export type SeoEntity =
  | { kind: "article"; author: { id: string; name: string } }
  | SeoProductEntity;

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
