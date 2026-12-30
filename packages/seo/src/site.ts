import type {
  SeoAiCrawlerPolicy,
  SeoImage,
  SeoSettingsDoc,
  SeoSite,
  SeoUploadValue,
} from "./types.js";

import { assertSiteUrl } from "./url.js";

const VALID_AI_POLICIES = new Set<SeoAiCrawlerPolicy>([
  "allow-all",
  "search-only",
  "block-all-ai",
]);

/** Convert a Payload upload value into a normalized `SeoImage`, or `undefined` when unpopulated. */
export function mapUpload(value: SeoUploadValue): SeoImage | undefined {
  if (value == null || typeof value !== "object") {
    return undefined;
  }
  if (typeof value.url !== "string" || value.url.length === 0) {
    return undefined;
  }

  const image: SeoImage = {
    url: value.url,
    alt: typeof value.alt === "string" ? value.alt : "",
  };

  if (typeof value.width === "number" && Number.isFinite(value.width)) {
    image.width = value.width;
  }
  if (typeof value.height === "number" && Number.isFinite(value.height)) {
    image.height = value.height;
  }

  return image;
}

function resolveTitleTemplate(template: string | null | undefined): string {
  if (typeof template !== "string" || !template.includes("%s")) {
    return "%s";
  }

  const first = template.indexOf("%s");

  if (template.includes("%s", first + 2)) {
    return "%s";
  }

  return template;
}

function resolveAiCrawlers(value: SeoAiCrawlerPolicy | null | undefined): SeoAiCrawlerPolicy {
  if (value != null && VALID_AI_POLICIES.has(value)) {
    return value;
  }

  return "search-only";
}

function extractStrings<T>(
  items: ReadonlyArray<T> | null | undefined,
  pick: (item: T) => string | null | undefined,
): string[] {
  if (!Array.isArray(items)) {
    return [];
  }

  const result: string[] = [];

  for (const item of items) {
    const value = pick(item);

    if (typeof value === "string" && value.length > 0) {
      result.push(value);
    }
  }

  return result;
}

function buildVerification(
  raw: NonNullable<SeoSettingsDoc["general"]>["verification"],
): SeoSite["verification"] {
  const verification: SeoSite["verification"] = {};

  if (typeof raw?.google === "string" && raw.google.length > 0) {
    verification.google = raw.google;
  }
  if (typeof raw?.bing === "string" && raw.bing.length > 0) {
    verification.bing = raw.bing;
  }
  if (typeof raw?.yandex === "string" && raw.yandex.length > 0) {
    verification.yandex = raw.yandex;
  }

  return verification;
}

/** Project a Payload `seo-settings` global document into a normalized `SeoSite` contract. */
export function toSeoSite(
  settings: SeoSettingsDoc | null | undefined,
  options: { url: string; locale?: string },
): SeoSite {
  const url = assertSiteUrl(options.url);
  const general = settings?.general;
  const org = settings?.organization;
  const robots = settings?.robots;
  const sitemap = settings?.sitemap;

  const defaultImage = mapUpload(general?.defaultImage);
  const logoImage = mapUpload(org?.logo);

  const organization: SeoSite["organization"] = {
    name: typeof org?.name === "string" ? org.name : "",
    sameAs: extractStrings(org?.sameAs, (entry) => entry.url),
  };

  if (logoImage !== undefined) {
    organization.logoUrl = logoImage.url;
  }

  const rules: Array<{ userAgent: string; allow: string[]; disallow: string[] }> = [];

  for (const rule of robots?.rules ?? []) {
    if (typeof rule.userAgent === "string" && rule.userAgent.length > 0) {
      rules.push({
        userAgent: rule.userAgent,
        allow: extractStrings(rule.allow, (entry) => entry.path),
        disallow: extractStrings(rule.disallow, (entry) => entry.path),
      });
    }
  }

  const site: SeoSite = {
    url,
    name: typeof general?.siteName === "string" ? general.siteName : "",
    titleTemplate: resolveTitleTemplate(general?.titleTemplate),
    organization,
    indexing: general?.indexing ?? true,
    verification: buildVerification(general?.verification),
    robots: {
      aiCrawlers: resolveAiCrawlers(robots?.aiCrawlers),
      disallow: extractStrings(robots?.disallow, (entry) => entry.path),
      rules,
    },
    sitemap: {
      disabledSources: extractStrings(sitemap?.disabledSources, (source) => source),
      excludePaths: extractStrings(sitemap?.excludePaths, (entry) => entry.path),
      images: sitemap?.images ?? true,
    },
  };

  if (options.locale) {
    site.locale = options.locale;
  }
  if (defaultImage !== undefined) {
    site.defaultImage = defaultImage;
  }

  return site;
}
