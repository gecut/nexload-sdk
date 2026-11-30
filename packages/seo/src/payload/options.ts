import type { CollectionConfig, Config, Field, GlobalConfig } from "payload";

import { assertSiteUrl } from "../url";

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

const RESERVED_PUBLICATION_FIELDS = ["publishedAt", "contentUpdatedAt"] as const;

function hasTopLevelField(collection: CollectionConfig, fieldName: string): boolean {
  return collection.fields.some((field: Field) => "name" in field && field.name === fieldName);
}

/** Validate `nexloadSeo` options eagerly before transforming the Payload config. */
export function assertValidEntryOptions(options: NexloadSeoOptions): void {
  assertSiteUrl(options.siteUrl);

  const settingsAccess = options.settingsAccess as { update?: unknown } | undefined;

  if (typeof settingsAccess?.update !== "function") {
    throw new Error("[nexload-seo] settingsAccess.update is required");
  }
}

/** Validate `nexloadSeo` options against the incoming Payload config. */
export function validateOptions(config: Config, options: NexloadSeoOptions): void {
  if (config.experimental?.localizeStatus) {
    throw new Error("[nexload-seo] experimental.localizeStatus is not supported in v1");
  }

  const collections = config.collections ?? [];
  const bySlug = new Map(collections.map((collection) => [collection.slug, collection]));

  for (const [slug, collectionOptions] of Object.entries(options.collections)) {
    const collection = bySlug.get(slug);

    if (!collection) {
      throw new Error(`[nexload-seo] collection "${slug}" is not defined in config.collections`);
    }

    for (const reserved of RESERVED_PUBLICATION_FIELDS) {
      if (hasTopLevelField(collection, reserved)) {
        throw new Error(
          `[nexload-seo] collection "${slug}" already defines "${reserved}"; the SEO plugin owns this field`,
        );
      }
    }

    if (options.redirects === true && typeof collectionOptions.path !== "function") {
      throw new Error(
        `[nexload-seo] collection "${slug}" must define "path" when redirects is enabled`,
      );
    }
  }

  if (options.uploadsCollection && !bySlug.has(options.uploadsCollection)) {
    throw new Error(
      `[nexload-seo] uploadsCollection "${options.uploadsCollection}" is not defined in config.collections`,
    );
  }

  if (options.redirects === true && !bySlug.has("redirects")) {
    throw new Error(
      "[nexload-seo] redirects: true requires @payloadcms/plugin-redirects to be configured before nexloadSeo",
    );
  }
}
