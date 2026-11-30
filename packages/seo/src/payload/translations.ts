import type { Config } from "payload";

const CHARACTER_COUNT_KEYS = new Set([
  "characterCount",
  "lengthTipDescription",
  "lengthTipTitle",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Extract consumer-provided `fa['plugin-seo']` keys before `seoPlugin` merges defaults. */
export function readConsumerFaPluginSeo(config: Config): Record<string, unknown> {
  const translations = config.i18n?.translations;

  if (!isRecord(translations) || !isRecord(translations.fa)) {
    return {};
  }

  const faMap: Record<string, unknown> = translations.fa;
  const pluginSeo = faMap["plugin-seo"];

  return isRecord(pluginSeo) ? { ...pluginSeo } : {};
}

/** Replace Persian character-count labels (`کلمه` -> `نویسه`) while preserving consumer overrides. */
export function mergeSeoTranslations(
  config: Config,
  consumerFaPluginSeo: Record<string, unknown>,
): Config {
  const existingTranslations = isRecord(config.i18n?.translations) ? config.i18n.translations : {};
  const existingFa: Record<string, unknown> = isRecord(existingTranslations.fa)
    ? existingTranslations.fa
    : {};
  const existingPluginSeo = isRecord(existingFa["plugin-seo"]) ? existingFa["plugin-seo"] : {};

  const nextPluginSeo: Record<string, unknown> = { ...existingPluginSeo };

  for (const key of CHARACTER_COUNT_KEYS) {
    if (key in consumerFaPluginSeo) {
      continue;
    }

    const current = nextPluginSeo[key];

    if (typeof current === "string" && current.includes("کلمه")) {
      nextPluginSeo[key] = current.replaceAll("کلمه", "نویسه");
    }
  }

  return {
    ...config,
    i18n: {
      ...config.i18n,
      translations: {
        ...existingTranslations,
        fa: {
          ...existingFa,
          "plugin-seo": nextPluginSeo,
        },
      },
    },
  };
}
