import type { Config, Field } from "payload";

import { seoPlugin } from "@payloadcms/plugin-seo";

import type { NexloadSeoOptions } from "./options.js";

import { validateCanonicalInput } from "../url.js";

const META_GROUP_CLASS = "nexload-seo-meta";

/**
 * Only a caller with `overrideAccess` may give a date, for example an import. Payload drops the value of every other
 * caller. A copy of a document starts without dates, because it was never public itself.
 */
function createPublicationField(name: "publishedAt" | "contentUpdatedAt"): Field {
  return {
    name,
    type: "date",
    access: {
      create: () => false,
      update: () => false,
    },
    admin: {
      readOnly: true,
      position: "sidebar",
    },
    hooks: {
      beforeDuplicate: [() => null],
    },
  };
}

function createPublicationFields(): Field[] {
  return [createPublicationField("publishedAt"), createPublicationField("contentUpdatedAt")];
}

function createExtraMetaFields(siteUrl: string): Field[] {
  return [
    {
      name: "canonicalUrl",
      type: "text",
      label: {
        en: "Canonical URL",
        fa: "آدرس کنونیکال",
      },
      validate: (
        value: unknown,
        options?: { req?: { i18n?: { language?: string } } },
      ) =>
        validateCanonicalInput(
          typeof value === "string" || value == null ? value : undefined,
          siteUrl,
          options?.req?.i18n?.language,
        ),
    },
    {
      name: "noIndex",
      type: "checkbox",
      defaultValue: false,
      label: {
        en: "Hide from search results (noindex)",
        fa: "عدم نمایش در نتایج جستجو (noindex)",
      },
    },
    {
      name: "noFollow",
      type: "checkbox",
      defaultValue: false,
      label: {
        en: "Do not follow links (nofollow)",
        fa: "دنبال‌نکردن پیوندها (nofollow)",
      },
    },
    {
      name: "noSnippet",
      type: "checkbox",
      defaultValue: false,
      label: {
        en: "No text snippet (nosnippet)",
        fa: "بدون نمایش خلاصه (nosnippet)",
      },
    },
  ];
}

function attachMetaGroupClassName(fields: Field[]): Field[] {
  return fields.map((field) => {
    if (field.type !== "tabs") {
      return field;
    }

    return {
      ...field,
      tabs: field.tabs.map((tab) => {
        if (tab.label !== "SEO") {
          return tab;
        }

        return {
          ...tab,
          fields: tab.fields.map((tabField) => {
            if (tabField.type === "group" && "name" in tabField && tabField.name === "meta") {
              return {
                ...tabField,
                admin: {
                  ...tabField.admin,
                  className: META_GROUP_CLASS,
                },
              };
            }

            return tabField;
          }),
        };
      }),
    };
  });
}

/** Add `publishedAt` and `contentUpdatedAt` sidebar fields to configured collections. */
export function addPublicationFields(config: Config, options: NexloadSeoOptions): Config {
  const configuredSlugs = new Set(Object.keys(options.collections));
  const collections = (config.collections ?? []).map((collection) => {
    if (!configuredSlugs.has(collection.slug)) {
      return collection;
    }

    return {
      ...collection,
      fields: [...collection.fields, ...createPublicationFields()],
    };
  });

  return {
    ...config,
    collections,
  };
}

/** Apply `@payloadcms/plugin-seo` with extra meta fields and attach `nexload-seo-meta`. */
export function applySeoPlugin(config: Config, options: NexloadSeoOptions): Config {
  const configuredSlugs = Object.keys(options.collections);
  const withPlugin = seoPlugin({
    collections: configuredSlugs,
    ...(options.uploadsCollection ? { uploadsCollection: options.uploadsCollection } : {}),
    tabbedUI: true,
    fields: ({ defaultFields }) => [...defaultFields, ...createExtraMetaFields(options.siteUrl)],
  })(config);

  const configuredSet = new Set(configuredSlugs);

  return {
    ...withPlugin,
    collections: (withPlugin.collections ?? []).map((collection) =>
      configuredSet.has(collection.slug)
        ? { ...collection, fields: attachMetaGroupClassName(collection.fields) }
        : collection,
    ),
  };
}
