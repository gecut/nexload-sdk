import type { Config, Plugin } from "payload";

import { addPublicationFields, applySeoPlugin } from "./fields";
import { appendSeoSettingsGlobal } from "./global";
import { assertValidEntryOptions, type NexloadSeoOptions, validateOptions } from "./options";
import { applyPublication } from "./publication";
import { mergeSeoTranslations, readConsumerFaPluginSeo } from "./translations";

/** Payload CMS plugin that installs SEO meta fields, `seo-settings` global, and Persian labels. */
export function nexloadSeo(options: NexloadSeoOptions): Plugin {
  assertValidEntryOptions(options);

  return (incomingConfig: Config): Config => {
    validateOptions(incomingConfig, options);

    const consumerFaPluginSeo = readConsumerFaPluginSeo(incomingConfig);

    let config = addPublicationFields(incomingConfig, options);
    config = applySeoPlugin(config, options);
    config = appendSeoSettingsGlobal(config, options);
    config = mergeSeoTranslations(config, consumerFaPluginSeo);
    config = applyPublication(config, options);

    return config;
  };
}
