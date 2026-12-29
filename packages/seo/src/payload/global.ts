import type { Config, Field, GlobalConfig } from "payload";

import type { NexloadSeoOptions } from "./options.js";

type ValidateOptions = { req?: { i18n?: { language?: string } } };

function isPersian(options?: ValidateOptions): boolean {
  return options?.req?.i18n?.language === "fa";
}

function validateTitleTemplate(value: unknown, options?: ValidateOptions): true | string {
  if (typeof value !== "string" || value.split("%s").length - 1 !== 1) {
    return isPersian(options)
      ? "قالب عنوان باید دقیقا یک بار %s داشته باشد"
      : "Title template must contain %s exactly once";
  }

  return true;
}

function validateHttpsUrl(value: unknown, options?: ValidateOptions): true | string {
  const invalidMessage = isPersian(options)
    ? "آدرس باید با https شروع شود"
    : "Enter a valid https:// URL";

  if (typeof value !== "string" || value.trim() === "") {
    return invalidMessage;
  }

  try {
    const parsed = new URL(value);

    return parsed.protocol === "https:" ? true : invalidMessage;
  } catch {
    return invalidMessage;
  }
}

function validateLeadingSlashPath(value: unknown, options?: ValidateOptions): true | string {
  if (typeof value !== "string" || !value.startsWith("/")) {
    return isPersian(options) ? "مسیر باید با / شروع شود" : "Path must start with /";
  }

  return true;
}

function createPathArrayField(name: string, requiredPath: boolean): Field {
  return {
    name,
    type: "array",
    fields: [
      {
        name: "path",
        type: "text",
        ...(requiredPath ? { required: true, validate: validateLeadingSlashPath } : {}),
      },
    ],
  };
}

/** Build the `seo-settings` global config matching `SeoSettingsDoc`. */
export function createSeoSettingsGlobal(options: NexloadSeoOptions): GlobalConfig {
  const uploadsCollection = options.uploadsCollection;
  const sitemapSources = options.sitemapSources ?? [];

  const generalFields: Field[] = [
    { name: "siteName", type: "text" },
    {
      name: "titleTemplate",
      type: "text",
      defaultValue: "%s",
      validate: validateTitleTemplate,
    },
    ...(uploadsCollection
      ? [{ name: "defaultImage", type: "upload", relationTo: uploadsCollection } satisfies Field]
      : []),
    {
      name: "indexing",
      type: "checkbox",
      defaultValue: true,
      label: {
        en: "Let search engines index public pages",
        fa: "اجازهٔ ایندکس صفحه‌های عمومی",
      },
    },
    {
      name: "verification",
      type: "group",
      fields: [
        { name: "google", type: "text" },
        { name: "bing", type: "text" },
        { name: "yandex", type: "text" },
      ],
    },
  ];

  const organizationFields: Field[] = [
    { name: "name", type: "text" },
    ...(uploadsCollection
      ? [{ name: "logo", type: "upload", relationTo: uploadsCollection } satisfies Field]
      : []),
    {
      name: "sameAs",
      type: "array",
      fields: [
        {
          name: "url",
          type: "text",
          required: true,
          validate: validateHttpsUrl,
        },
      ],
    },
  ];

  const robotsFields: Field[] = [
    {
      name: "aiCrawlers",
      type: "select",
      defaultValue: "search-only",
      options: ["allow-all", "search-only", "block-all-ai"],
    },
    createPathArrayField("disallow", true),
    {
      name: "rules",
      type: "array",
      fields: [
        { name: "userAgent", type: "text", required: true },
        createPathArrayField("allow", true),
        createPathArrayField("disallow", true),
      ],
    },
  ];

  const sitemapFields: Field[] = [
    ...(sitemapSources.length > 0
      ? [
          {
            name: "disabledSources",
            type: "select",
            hasMany: true,
            options: [...sitemapSources],
          } satisfies Field,
        ]
      : []),
    createPathArrayField("excludePaths", true),
    {
      name: "images",
      type: "checkbox",
      defaultValue: true,
    },
  ];

  return {
    slug: "seo-settings",
    label: {
      en: "SEO settings",
      fa: "تنظیمات سئو",
    },
    access: {
      read: options.settingsAccess.read ?? (() => true),
      update: options.settingsAccess.update,
    },
    fields: [
      {
        type: "tabs",
        tabs: [
          { name: "general", fields: generalFields },
          { name: "organization", fields: organizationFields },
          { name: "robots", fields: robotsFields },
          { name: "sitemap", fields: sitemapFields },
        ],
      },
    ],
  };
}

/** Append the `seo-settings` global to the Payload config. */
export function appendSeoSettingsGlobal(config: Config, options: NexloadSeoOptions): Config {
  if ((config.globals ?? []).some((globalConfig) => globalConfig.slug === "seo-settings")) {
    throw new Error('[nexload-seo] a global named "seo-settings" already exists');
  }

  return {
    ...config,
    globals: [...(config.globals ?? []), createSeoSettingsGlobal(options)],
  };
}
