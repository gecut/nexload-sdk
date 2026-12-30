import type { Metadata } from "next";

import type { Logger } from "@nexload-sdk/logger";

import { logger } from "@nexload-sdk/logger";

import type { SeoDocument, SeoImage, SeoSite } from "../types.js";

import { canonicalUrlOf, tryAssetUrl } from "../url.js";
import { buildJsonLd } from "./graph.js";

type ResolvedOgImage = {
  url: string;
  alt: string;
  width?: number;
  height?: number;
};

let defaultLogger: Logger | undefined;

function getDefaultLogger(): Logger {
  return (defaultLogger ??= logger.child({ module: "seo-next" }));
}

function formatTitle(doc: SeoDocument, site: SeoSite): string {
  const raw = doc.meta.title || doc.title;

  if (raw.length === 0) {
    return site.name;
  }

  return site.titleTemplate.replace("%s", () => raw);
}

function buildOgImage(
  image: SeoImage | undefined,
  siteUrl: string,
): ResolvedOgImage | undefined {
  if (!image) {
    return undefined;
  }

  const url = tryAssetUrl(siteUrl, image.url);

  if (url === undefined) {
    return undefined;
  }

  const resolved: ResolvedOgImage = {
    url,
    alt: image.alt,
  };

  if (image.width !== undefined) {
    resolved.width = image.width;
  }
  if (image.height !== undefined) {
    resolved.height = image.height;
  }

  return resolved;
}

function buildRobots(doc: SeoDocument, site: SeoSite): NonNullable<Metadata["robots"]> {
  const robots: Exclude<NonNullable<Metadata["robots"]>, string> = {
    index: site.indexing && !doc.meta.noIndex,
    follow: !doc.meta.noFollow,
    "max-image-preview": "large",
  };

  if (doc.meta.noSnippet === true) {
    robots.nosnippet = true;
  }

  return robots;
}

function buildVerification(site: SeoSite): Metadata["verification"] | undefined {
  const { google, bing, yandex } = site.verification;

  if (!google && !bing && !yandex) {
    return undefined;
  }

  const verification: NonNullable<Metadata["verification"]> = {};

  if (google) {
    verification.google = google;
  }
  if (yandex) {
    verification.yandex = yandex;
  }
  if (bing) {
    verification.other = { "msvalidate.01": bing };
  }

  return verification;
}

function buildOpenGraph(
  doc: SeoDocument,
  site: SeoSite,
  title: string,
  canonical: string,
  ogImage: ResolvedOgImage | undefined,
): NonNullable<Metadata["openGraph"]> {
  const shared: {
    title: { absolute: string };
    url: string;
    siteName?: string;
    description?: string;
    images?: ResolvedOgImage[];
  } = {
    title: { absolute: title },
    url: canonical,
  };

  if (site.name.length > 0) {
    shared.siteName = site.name;
  }
  if (doc.meta.description) {
    shared.description = doc.meta.description;
  }
  if (ogImage !== undefined) {
    shared.images = [ogImage];
  }

  if (doc.entity?.kind === "article") {
    const modifiedTime = doc.contentUpdatedAt ?? doc.publishedAt;
    const articleOg: Extract<NonNullable<Metadata["openGraph"]>, { type: "article" }> = {
      ...shared,
      type: "article",
    };

    if (doc.publishedAt) {
      articleOg.publishedTime = doc.publishedAt;
    }
    if (modifiedTime) {
      articleOg.modifiedTime = modifiedTime;
    }

    return articleOg;
  }

  return {
    ...shared,
    type: "website",
  };
}

function buildTwitter(
  doc: SeoDocument,
  title: string,
  ogImage: ResolvedOgImage | undefined,
): NonNullable<Metadata["twitter"]> {
  const twitter: NonNullable<Metadata["twitter"]> = {
    card: ogImage !== undefined ? "summary_large_image" : "summary",
    title: { absolute: title },
  };

  if (doc.meta.description) {
    twitter.description = doc.meta.description;
  }
  if (ogImage !== undefined) {
    twitter.images = [ogImage.url];
  }

  return twitter;
}

/** Resolve Next.js `Metadata` and JSON-LD script payload for a document and site. */
export function resolveSeo(
  doc: SeoDocument,
  site: SeoSite,
  options?: { logger?: Logger },
): { metadata: Metadata; jsonLd: string | null } {
  const log = options?.logger ?? getDefaultLogger();

  const title = formatTitle(doc, site);
  const canonical = canonicalUrlOf(doc, site.url);
  const ogImage =
    buildOgImage(doc.meta.image, site.url) ?? buildOgImage(site.defaultImage, site.url);

  const metadata: Metadata = {
    metadataBase: new URL(site.url),
    title: { absolute: title },
    alternates: { canonical },
    robots: buildRobots(doc, site),
    openGraph: buildOpenGraph(doc, site, title, canonical, ogImage),
    twitter: buildTwitter(doc, title, ogImage),
  };

  if (doc.meta.description) {
    metadata.description = doc.meta.description;
  }

  const verification = buildVerification(site);

  if (verification !== undefined) {
    metadata.verification = verification;
  }

  return { metadata, jsonLd: buildJsonLd(doc, site, log) };
}
