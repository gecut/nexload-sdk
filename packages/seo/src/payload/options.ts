import type { CollectionConfig, Config, Field, GlobalConfig, Payload } from "payload";

import { assertSiteUrl } from "../url.js";

type GlobalAccess = NonNullable<GlobalConfig["access"]>;

export type NexloadSeoCollectionOptions = {
  /** Top-level fields whose change moves `contentUpdatedAt`. Payload does not start if one is not stored. */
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

/** The field of the redirects collection that tells an automatic redirect from a manual one. */
export const AUTOMATIC_REDIRECT_FIELD = "seoAutomatic";

/** Finds a field that is stored at the top of a document, also inside a row, a collapsible or an unnamed tab. */
export function findTopLevelField(fields: Field[], fieldName: string): Field | undefined {
  for (const field of fields) {
    if ("name" in field && field.name === fieldName) {
      return field;
    }

    const nested =
      field.type === "row" || field.type === "collapsible"
        ? [field.fields]
        : field.type === "tabs"
          ? field.tabs.filter((tab) => !("name" in tab && tab.name)).map((tab) => tab.fields)
          : [];

    for (const nestedFields of nested) {
      const match = findTopLevelField(nestedFields, fieldName);

      if (match) {
        return match;
      }
    }
  }

  return undefined;
}

function hasTopLevelField(fields: Field[], fieldName: string): boolean {
  return findTopLevelField(fields, fieldName) !== undefined;
}

function readRedirectTargetCollections(redirectsCollection: CollectionConfig): Set<string> {
  const toField = redirectsCollection.fields.find(
    (field): field is Field & { fields: Field[] } =>
      "name" in field &&
      field.name === "to" &&
      field.type === "group" &&
      "fields" in field &&
      Array.isArray(field.fields),
  );

  const referenceField = toField?.fields.find(
    (field) => "name" in field && field.name === "reference" && field.type === "relationship",
  );

  if (!referenceField || !("relationTo" in referenceField)) {
    return new Set();
  }

  if (typeof referenceField.relationTo === "string") {
    return new Set([referenceField.relationTo]);
  }

  if (Array.isArray(referenceField.relationTo)) {
    return new Set(
      referenceField.relationTo.filter((value): value is string => typeof value === "string"),
    );
  }

  return new Set();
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
  if (config.localization) {
    throw new Error(
      "[nexload-seo] Payload content localization (config.localization) is not supported",
    );
  }

  if (config.experimental?.localizeStatus) {
    throw new Error("[nexload-seo] experimental.localizeStatus is not supported");
  }

  const collections = config.collections ?? [];
  const bySlug = new Map(collections.map((collection) => [collection.slug, collection]));

  for (const [slug, collectionOptions] of Object.entries(options.collections)) {
    const collection = bySlug.get(slug);

    if (!collection) {
      throw new Error(`[nexload-seo] collection "${slug}" is not defined in config.collections`);
    }

    if (collection.auth) {
      throw new Error(
        `[nexload-seo] collection "${slug}" is an auth collection; SEO fields are not supported on auth collections`,
      );
    }

    for (const reserved of RESERVED_PUBLICATION_FIELDS) {
      if (hasTopLevelField(collection.fields, reserved)) {
        throw new Error(
          `[nexload-seo] collection "${slug}" already defines "${reserved}"; the SEO plugin owns this field`,
        );
      }
    }

    if (hasTopLevelField(collection.fields, "meta")) {
      throw new Error(
        `[nexload-seo] collection "${slug}" already defines "meta"; migrate it into the plugin-seo meta group first`,
      );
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

  if (options.redirects === true) {
    const redirectsCollection = bySlug.get("redirects");

    if (!redirectsCollection) {
      throw new Error(
        "[nexload-seo] redirects: true requires @payloadcms/plugin-redirects to be configured before nexloadSeo",
      );
    }

    if (hasTopLevelField(redirectsCollection.fields, AUTOMATIC_REDIRECT_FIELD)) {
      throw new Error(
        `[nexload-seo] collection "redirects" already defines "${AUTOMATIC_REDIRECT_FIELD}"; the SEO plugin owns this field`,
      );
    }

    const targets = readRedirectTargetCollections(redirectsCollection);

    for (const slug of Object.keys(options.collections)) {
      if (!targets.has(slug)) {
        throw new Error(
          `[nexload-seo] @payloadcms/plugin-redirects "collections" must include "${slug}"`,
        );
      }
    }
  }
}

/**
 * Refuse a freshness name that is not a stored top-level field, because its change would never be seen. This runs on
 * the started collections: they have the meta group, named tabs, upload fields and the fields of later plugins.
 */
export function checkFreshnessFields(payload: Payload, options: NexloadSeoOptions): void {
  for (const [slug, { freshness = [] }] of Object.entries(options.collections)) {
    if (freshness.length === 0) {
      continue;
    }

    const fields = new Map(
      payload.collections[slug]?.config.flattenedFields.map((field) => [field.name, field]),
    );

    for (const name of freshness) {
      const field = fields.get(name);

      if (!field) {
        throw new Error(
          `[nexload-seo] collection "${slug}" has no top-level field "${name}" for freshness`,
        );
      }

      if (field.type === "join" || ("virtual" in field && field.virtual)) {
        throw new Error(
          `[nexload-seo] collection "${slug}" does not store the field "${name}", so freshness cannot see its change`,
        );
      }
    }
  }
}
