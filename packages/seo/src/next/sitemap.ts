import type { MetadataRoute } from "next";

import type { Logger } from "@nexload-sdk/logger";

import { logger } from "@nexload-sdk/logger";

import type { SeoDocument, SeoSite } from "../types.js";

import { canonicalUrlOf, encodePath, isSelfCanonical, tryAbsoluteUrl } from "../url.js";

const MAX_PAGES = 1000;
const SIZE_WARNING_THRESHOLD = 45000;

export type SeoSitemapSource = (
  page: number,
) => Promise<{ docs: SeoDocument[]; hasNextPage: boolean }>;

type SitemapEntry = MetadataRoute.Sitemap[number];

let defaultLogger: Logger | undefined;

function getDefaultLogger(): Logger {
  return (defaultLogger ??= logger.child({ module: "seo-next" }));
}

const XML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ESCAPE_MAP[ch] ?? ch);
}

// Next.js 16.2.12 writes <loc> and <image:loc> without XML escaping
// (node_modules/next/dist/build/webpack/loaders/metadata/resolve-route-data.js:100).
function escapeSitemapEntry(entry: SitemapEntry): SitemapEntry {
  const escaped: SitemapEntry = {
    ...entry,
    url: escapeXml(entry.url),
  };

  if (entry.images !== undefined) {
    escaped.images = entry.images.map(escapeXml);
  }

  return escaped;
}

function normalizeExcludedPrefix(rawPrefix: string): string {
  const pathname = encodePath(rawPrefix).split("?", 1)[0] ?? "/";

  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

function isExcludedPath(docPath: string, excludedPrefixes: ReadonlyArray<string>): boolean {
  if (excludedPrefixes.length === 0) {
    return false;
  }

  const pathname = encodePath(docPath).split("?", 1)[0] ?? "/";

  return excludedPrefixes.some((prefix) =>
    prefix === "/" ? true : pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isEligibleDoc(
  doc: SeoDocument,
  site: SeoSite,
  excludedPrefixes: ReadonlyArray<string>,
): boolean {
  return (
    !doc.meta.noIndex &&
    isSelfCanonical(doc, site.url) &&
    !isExcludedPath(doc.path, excludedPrefixes)
  );
}

function toSitemapEntry(doc: SeoDocument, site: SeoSite): SitemapEntry {
  const entry: SitemapEntry = {
    url: canonicalUrlOf(doc, site.url),
  };

  const lastModified = doc.contentUpdatedAt ?? doc.publishedAt;

  if (lastModified && Number.isFinite(Date.parse(lastModified))) {
    entry.lastModified = new Date(lastModified).toISOString();
  }

  if (site.sitemap.images && doc.entity?.kind === "product" && doc.entity.images.length > 0) {
    const images = doc.entity.images
      .map((imageUrl) => tryAbsoluteUrl(site.url, imageUrl))
      .filter((url): url is string => url !== undefined);

    if (images.length > 0) {
      entry.images = images;
    }
  }

  return entry;
}

async function collectSource(
  source: SeoSitemapSource,
  site: SeoSite,
  excludedPrefixes: ReadonlyArray<string>,
): Promise<SitemapEntry[]> {
  const staged: SitemapEntry[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await source(page);

    for (const doc of result.docs) {
      if (isEligibleDoc(doc, site, excludedPrefixes)) {
        staged.push(toSitemapEntry(doc, site));
      }
    }

    if (!result.hasNextPage) {
      return staged;
    }
  }

  throw new Error(`Sitemap source exceeded ${MAX_PAGES} pages`);
}

/** Create a Next.js sitemap collector with fault isolation, pagination, and deduplication. */
export function createSitemap(options: {
  site: SeoSite;
  sources: Record<string, SeoSitemapSource>;
  logger?: Logger;
}): () => Promise<MetadataRoute.Sitemap> {
  const { site, sources } = options;
  const log = options.logger ?? getDefaultLogger();

  return async () => {
    if (!site.indexing) {
      return [];
    }

    const disabled = new Set(site.sitemap.disabledSources);
    const excludedPrefixes = site.sitemap.excludePaths
      .filter((prefix) => prefix.startsWith("/"))
      .map(normalizeExcludedPrefix);
    const entries: MetadataRoute.Sitemap = [];
    const seen = new Set<string>();
    let attempted = 0;
    let failed = 0;

    for (const [name, source] of Object.entries(sources)) {
      if (disabled.has(name)) {
        continue;
      }

      attempted += 1;

      try {
        const staged = await collectSource(source, site, excludedPrefixes);

        for (const entry of staged) {
          if (!seen.has(entry.url)) {
            seen.add(entry.url);
            entries.push(escapeSitemapEntry(entry));
          }
        }
      } catch (err) {
        failed += 1;
        log.warn({ event: "seo.sitemap.source_failed", source: name, err }, "Sitemap source failed");
      }
    }

    if (attempted > 0 && failed === attempted) {
      throw new Error("All sitemap sources failed");
    }

    if (entries.length >= SIZE_WARNING_THRESHOLD) {
      log.warn(
        { event: "seo.sitemap.size_warning", count: entries.length },
        "Sitemap is close to the 50,000 URL limit",
      );
    }

    return entries;
  };
}
