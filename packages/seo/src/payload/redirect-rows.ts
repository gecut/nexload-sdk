import type { CollectionBeforeValidateHook, CollectionConfig, Config, Field } from "payload";

import { normalizeRedirectFrom } from "../url.js";
import { AUTOMATIC_REDIRECT_FIELD, findTopLevelField, type NexloadSeoOptions } from "./options.js";

/** Marks a row that the plugin wrote and nobody has saved since. Only such a row may be replaced by a later rename. */
function createAutomaticField(): Field {
  return {
    name: AUTOMATIC_REDIRECT_FIELD,
    type: "checkbox",
    defaultValue: false,
    access: {
      create: () => false,
      update: () => false,
    },
    admin: {
      hidden: true,
    },
    hooks: {
      beforeDuplicate: [() => false],
    },
  };
}

function createRedirectBeforeValidate(siteUrl: string): CollectionBeforeValidateHook {
  return ({ data, operation }) => {
    const row = data as Record<string, unknown> | undefined;

    if (!row) {
      return data;
    }

    if (typeof row.from === "string" && row.from !== "") {
      row.from = normalizeRedirectFrom(row.from, siteUrl);
    }

    // The plugin replaces its rows and never updates one, so an update is always the change of somebody else.
    if (operation === "update") {
      row[AUTOMATIC_REDIRECT_FIELD] = false;
    }

    return row;
  };
}

/** Store `from` of each redirect as the key of the lookup, and mark the rows that the plugin wrote. */
export function applyRedirectRows(config: Config, options: NexloadSeoOptions): Config {
  if (options.redirects !== true) {
    return config;
  }

  return {
    ...config,
    collections: (config.collections ?? []).map((collection) =>
      collection.slug === "redirects"
        ? {
            ...collection,
            fields: [...collection.fields, createAutomaticField()],
            hooks: {
              ...collection.hooks,
              beforeValidate: [
                createRedirectBeforeValidate(options.siteUrl),
                ...(collection.hooks?.beforeValidate ?? []),
              ],
            },
          }
        : collection,
    ),
  };
}

/** The type that an automatic redirect must have, or undefined if the collection needs none from the plugin. */
export function readRedirectType(collection: CollectionConfig): string | undefined {
  const field = findTopLevelField(collection.fields, "type");

  if (field?.type !== "select" || !field.required || field.defaultValue != null) {
    return undefined;
  }

  const offered = field.options.map((option) => (typeof option === "string" ? option : option.value));
  const type = ["308", "301"].find((value) => offered.includes(value));

  if (type === undefined) {
    throw new Error(
      '[nexload-seo] the redirects collection requires "type" but offers neither "308" nor "301"; offer one or set a defaultValue',
    );
  }

  return type;
}
