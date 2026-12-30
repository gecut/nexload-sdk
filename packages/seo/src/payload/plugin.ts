import type { Config, Plugin } from "payload";

import { addPublicationFields, applySeoPlugin } from "./fields.js";
import { appendSeoSettingsGlobal } from "./global.js";
import {
  assertValidEntryOptions,
  checkFreshnessFields,
  type NexloadSeoOptions,
  validateOptions,
} from "./options.js";
import { applyPublication } from "./publication.js";
import { applyRedirectRows } from "./redirect-rows.js";
import { mergeSeoTranslations, readConsumerFaPluginSeo } from "./translations.js";

/** Payload CMS plugin that installs SEO meta fields, `seo-settings` global, and Persian labels. */
export function nexloadSeo(options: NexloadSeoOptions): Plugin {
  assertValidEntryOptions(options);

  return (incomingConfig: Config): Config => {
    validateOptions(incomingConfig, options);

    const consumerFaPluginSeo = readConsumerFaPluginSeo(incomingConfig);

    let config = applySeoPlugin(incomingConfig, options);
    config = addPublicationFields(config, options);
    config = appendSeoSettingsGlobal(config, options);
    config = mergeSeoTranslations(config, consumerFaPluginSeo);
    config = applyPublication(config, options);
    config = applyRedirectRows(config, options);

    const { onInit } = config;

    return {
      ...config,
      onInit: async (payload) => {
        checkFreshnessFields(payload, options);
        await onInit?.(payload);
      },
    };
  };
}
