import type { MetadataRoute } from "next";

import type { Logger } from "@nexload-sdk/logger";

import { logger } from "@nexload-sdk/logger";

import type { SeoDocument, SeoSite } from "../types.js";

import { canonicalUrlOf, encodePath, isSelfCanonical, tryAssetUrl } from "../url.js";
import { findControlFlowError } from "./control-flow.js";

const MAX_PAGES = 1000;
const SIZE_WARNING_THRESHOLD = 45000;
const MAX_URLS = 50000;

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

// Next.js 16.5.3 writes <loc> and <image:loc> without XML escaping
// (node_modules/next/dist/build/webpack/loaders/metadata/resolve-route-data.js:112).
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
      .map((imageUrl) => tryAssetUrl(site.url, imageUrl))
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

interface SourceFailure {
  name: string;
  reason: unknown;
}

function sourcesFailedError(failures: ReadonlyArray<SourceFailure>): Error {
  const names = failures.map((failure) => failure.name).join(", ");
  const reasons = failures.map((failure) => failure.reason);

  return new Error(`Sitemap sources failed: ${names}`, {
    cause: reasons.length === 1 ? reasons[0] : new AggregateError(reasons),
  });
}

/**
 * Create a Next.js sitemap collector with pagination and deduplication. The sources are read at the
 * same time and merged in the order of `sources`; of two entries with one URL the first one stays.
 *
 * An error that Next.js uses to steer a render, such as the one of `notFound()`, always reaches
 * Next.js.
 */
export function createSitemap(options: {
  site: SeoSite;
  sources: Record<string, SeoSitemapSource>;
  logger?: Logger;
  /**
   * What a failed source does. `"throw"` (default) fails the whole sitemap, so that Next.js never
   * stores a partial one. `"skip"` logs the source and returns the entries of the others; it throws
   * only if every source failed. Use it only for a sitemap that is not cached.
   */
  onSourceError?: "throw" | "skip";
}): () => Promise<MetadataRoute.Sitemap> {
  const { site, sources, onSourceError = "throw" } = options;
  const log = options.logger ?? getDefaultLogger();

  if (!["throw", "skip"].includes(onSourceError)) {
    throw new TypeError('onSourceError must be "throw" or "skip"');
  }

  return async () => {
    if (!site.indexing) {
      return [];
    }

    const disabled = new Set(site.sitemap.disabledSources);
    const excludedPrefixes = site.sitemap.excludePaths
      .filter((prefix) => prefix.startsWith("/"))
      .map(normalizeExcludedPrefix);
    const enabled = Object.entries(sources).filter(([name]) => !disabled.has(name));
    const results = await Promise.allSettled(
      enabled.map(([, source]) => collectSource(source, site, excludedPrefixes)),
    );
    const collected: SitemapEntry[][] = [];
    const failures: SourceFailure[] = [];

    for (const [index, [name]] of enabled.entries()) {
      const result = results[index];

      if (result?.status === "fulfilled") {
        collected.push(result.value);
      } else {
        failures.push({ name, reason: result?.reason });
      }
    }

    for (const { reason } of failures) {
      const signal = findControlFlowError(reason);

      if (signal !== undefined) {
        throw signal;
      }
    }

    if (failures.length > 0 && onSourceError === "throw") {
      throw sourcesFailedError(failures);
    }

    for (const { name, reason } of failures) {
      log.warn(
        { event: "seo.sitemap.source_failed", source: name, err: reason },
        "Sitemap source failed",
      );
    }

    if (failures.length > 0 && collected.length === 0) {
      throw new Error("All sitemap sources failed");
    }

    const entries: MetadataRoute.Sitemap = [];
    const seen = new Set<string>();

    for (const entry of collected.flat()) {
      if (!seen.has(entry.url)) {
        seen.add(entry.url);
        entries.push(escapeSitemapEntry(entry));
      }
    }

    if (entries.length >= SIZE_WARNING_THRESHOLD) {
      log.warn(
        { event: "seo.sitemap.size_warning", count: entries.length },
        entries.length > MAX_URLS
          ? "Sitemap is over the 50,000 URL limit"
          : "Sitemap is close to the 50,000 URL limit",
      );
    }

    return entries;
  };
}
