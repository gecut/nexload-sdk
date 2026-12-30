import type { Plugin } from "payload";

import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";
import { hasServiceToken } from "@nexload-sdk/plugin-kit/cms";

import { smsContract } from "../contract/index.js";
import { createAccess } from "./access.js";
import { messageRetryEndpoints } from "./admin-endpoints.js";
import { messagesCollection } from "./collections/messages.js";
import { providersCollection } from "./collections/providers.js";
import { SMS_RUNTIME_KEY } from "./messages/runtime.js";
import { createOperationHandlers } from "./operations/index.js";
import { resolveSmsOptions, type SmsPluginOptions } from "./options.js";

export function smsPlugin(pluginOptions: SmsPluginOptions): Plugin {
  const options = resolveSmsOptions(pluginOptions);
  const access = createAccess(options);
  const log = options.logger;

  return (config) => {
    const context = { access, providerTypes: options.providerTypes, templates: options.templates, sealPublicKey: options.sealPublicKey, logger: log };
    const endpoints = createPayloadEndpoints({
      operations: smsContract,
      access: {
        default: async ({ req, operation }) => {
          if (await hasServiceToken(req, options.serviceToken)) return true;

          log.warn({ event: "sms.service_token.rejected", operation: operation.name }, "SMS operation rejected: missing or wrong service token");

          return false;
        },
      },
      handlers: createOperationHandlers(options),
      onSettled: pluginOptions.onSettled,
      logFailures: pluginOptions.logFailures,
    });

    const messages = messagesCollection(context);

    return {
      ...config,
      collections: [
        ...(config.collections ?? []),
        providersCollection(context),
        { ...messages, endpoints: [...(messages.endpoints || []), ...messageRetryEndpoints({ isAdmin: options.isAdmin, logger: log })] },
      ],
      endpoints: [...(config.endpoints ?? []), ...endpoints],
      custom: { ...config.custom, [SMS_RUNTIME_KEY]: { templates: options.templates, retention: options.retention, logger: log } },
    };
  };
}
