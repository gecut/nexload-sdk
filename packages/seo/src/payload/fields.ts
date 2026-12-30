import type { Config, Field } from "payload";

import { seoPlugin } from "@payloadcms/plugin-seo";

import type { NexloadSeoOptions } from "./options.js";

import { toAbsoluteUrl, validateCanonicalInput } from "../url.js";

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

/**
 * The URL of a page for the search preview, or `""` when it is not known yet. The form can be unfinished, so a path
 * callback that throws is an expected answer and not a failure.
 */
function previewUrlOf(options: NexloadSeoOptions, slug: string | undefined, doc: unknown): string {
  const path = slug === undefined ? undefined : options.collections[slug]?.path;

  if (typeof path !== "function") {
    return "";
  }

  try {
    return toAbsoluteUrl(options.siteUrl, path(doc as Parameters<typeof path>[0]));
  } catch {
    return "";
  }
}

// The preview asks for the URL again at each change of the form until it gets one, so a collection without a path must
// not ask at all.
function stopPreviewRequests(field: Field): Field {
  if (field.type !== "ui" || field.name !== "preview") {
    return field;
  }

  const component = field.admin.components?.Field;

  if (typeof component !== "object" || !("clientProps" in component)) {
    return field;
  }

  return {
    ...field,
    admin: {
      ...field.admin,
      components: {
        ...field.admin.components,
        Field: {
          ...component,
          clientProps: { ...component.clientProps, hasGenerateURLFn: false },
        },
      },
    },
  };
}

function finishMetaGroup(fields: Field[], hasPath: boolean): Field[] {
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
                fields: hasPath ? tabField.fields : tabField.fields.map(stopPreviewRequests),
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

/** Apply `@payloadcms/plugin-seo` with extra meta fields and page URLs, and attach `nexload-seo-meta`. */
export function applySeoPlugin(config: Config, options: NexloadSeoOptions): Config {
  const configuredSlugs = Object.keys(options.collections);
  const withPlugin = seoPlugin({
    collections: configuredSlugs,
    ...(options.uploadsCollection ? { uploadsCollection: options.uploadsCollection } : {}),
    tabbedUI: true,
    fields: ({ defaultFields }) => [...defaultFields, ...createExtraMetaFields(options.siteUrl)],
    generateURL: ({ collectionConfig, doc }) =>
      previewUrlOf(options, collectionConfig?.slug, doc),
  })(config);

  const configuredSet = new Set(configuredSlugs);

  return {
    ...withPlugin,
    collections: (withPlugin.collections ?? []).map((collection) =>
      configuredSet.has(collection.slug)
        ? {
            ...collection,
            fields: finishMetaGroup(
              collection.fields,
              typeof options.collections[collection.slug]?.path === "function",
            ),
          }
        : collection,
    ),
  };
}
