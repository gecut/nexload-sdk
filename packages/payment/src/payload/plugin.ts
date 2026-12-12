import type { Config, Plugin } from "payload";

import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";

import { paymentContract } from "../contract/index.js";
import { createAccess, hasServiceToken } from "./access.js";
import { attemptsCollection } from "./collections/attempts.js";
import { eventsCollection } from "./collections/events.js";
import { invoicesCollection } from "./collections/invoices.js";
import { methodsCollection } from "./collections/methods.js";
import { refundsCollection } from "./collections/refunds.js";
import { tasksCollection } from "./collections/tasks.js";
import { verificationsCollection } from "./collections/verifications.js";
import { createOperationHandlers } from "./operations/index.js";
import { type PaymentPluginOptions, resolvePaymentOptions } from "./options.js";

/** The auth collection admin actions are attributed to: `admin.user`, else the first auth collection. */
function reviewerCollection(config: Config, fallback: string): string {
  return config.admin?.user ?? config.collections?.find((collection) => collection.auth)?.slug ?? fallback;
}

export function paymentPlugin(pluginOptions: PaymentPluginOptions): Plugin {
  const options = resolvePaymentOptions(pluginOptions);
  const access = createAccess(options);
  const log = options.logger;

  return (config) => {
    const reviewer = reviewerCollection(config, options.ownerCollection);
    const endpoints = createPayloadEndpoints({
      operations: paymentContract,
      access: {
        default: ({ req, operation }) => {
          if (hasServiceToken(req, options.serviceToken)) return true;

          log.warn({ event: "payment.service_token.rejected", operation: operation.name }, "Payment operation rejected: missing or wrong service token");

          return false;
        },
      },
      handlers: createOperationHandlers(),
    });

    return {
      ...config,
      collections: [
        ...(config.collections ?? []),
        methodsCollection(options, access),
        invoicesCollection(options, access),
        attemptsCollection(options, access, reviewer),
        verificationsCollection(access),
        refundsCollection(access, reviewer),
        tasksCollection(access),
        eventsCollection(access),
      ],
      endpoints: [...(config.endpoints ?? []), ...endpoints],
    };
  };
}
