import type { Config, Endpoint, Plugin } from "payload";

import { afterCommitPlugin } from "@nexload-sdk/payload-hooks";
import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";
import { hasServiceToken } from "@nexload-sdk/plugin-kit/cms";

import type { CollectionContext } from "./collections/shared.js";

import { paymentContract } from "../contract/index.js";
import { createAccess } from "./access.js";
import { cardToCardReviewEndpoints, refundEndpoints, taskRetryEndpoints } from "./admin-endpoints.js";
import { reviewOverdueTask } from "./card-to-card/jobs.js";
import { guardReceiptCollection } from "./card-to-card/receipt-access.js";
import { ATTEMPTS_SLUG, attemptsCollection } from "./collections/attempts.js";
import { eventsCollection } from "./collections/events.js";
import { INVOICES_SLUG, invoicesCollection } from "./collections/invoices.js";
import { METHODS_SLUG, methodsCollection } from "./collections/methods.js";
import { refundsCollection } from "./collections/refunds.js";
import { TASKS_SLUG, tasksCollection } from "./collections/tasks.js";
import { verificationsCollection } from "./collections/verifications.js";
import { connectionTestEndpoint } from "./connection-test/endpoint.js";
import { assertTransactions } from "./db/transactions.js";
import { redispatchEventsTask } from "./events/jobs.js";
import { EVENT_RUNTIME_KEY } from "./events/runtime.js";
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
  // Built here, so that a wrong `logFailures` fails where the host wrote it.
  const endpoints = createPayloadEndpoints({
    operations: paymentContract,
    access: {
      default: async ({ req, operation }) => {
        if (await hasServiceToken(req, options.serviceToken)) return true;

        log.warn({ event: "payment.service_token.rejected", operation: operation.name }, "Payment operation rejected: missing or wrong service token");

        return false;
      },
    },
    handlers: createOperationHandlers(options),
    ...(pluginOptions.logFailures === undefined ? {} : { logFailures: pluginOptions.logFailures }),
    ...(pluginOptions.onSettled === undefined ? {} : { onSettled: pluginOptions.onSettled }),
  });

  return (config) => {
    const context: CollectionContext = {
      access,
      ownerCollection: options.ownerCollection,
      reviewerCollection: reviewerCollection(config, options.ownerCollection),
      methodTypes: options.methodTypes,
      cardToCardEnabled: options.cardToCardEnabled,
      connectionTestEnabled: options.connectionTestUrl !== undefined,
      receiptUploadCollection: options.receiptUploadCollection,
      sealPublicKey: options.sealPublicKey,
      overdueDeliveryMs: options.overdueDeliveryMs,
    };
    const adminOptions = {
      isAdmin: options.isAdmin,
      reviewerCollection: context.reviewerCollection,
      methodTypes: options.methodTypes,
      logger: log,
    };
    // Admin action endpoints, mounted on the collection they act on.
    const adminEndpoints: Record<string, Endpoint[]> = {
      [ATTEMPTS_SLUG]: cardToCardReviewEndpoints(adminOptions),
      [INVOICES_SLUG]: refundEndpoints(adminOptions),
      [TASKS_SLUG]: taskRetryEndpoints(adminOptions),
      ...(options.connectionTestUrl === undefined
        ? {}
        : { [METHODS_SLUG]: [connectionTestEndpoint({ ...adminOptions, url: options.connectionTestUrl, serviceToken: options.serviceToken, sealPublicKey: options.sealPublicKey })] }),
    };
    const { receiptUploadCollection } = options;

    // Without the guard a receipt has no owner, and each submit with one would fail after the customer sent the money.
    if (receiptUploadCollection !== undefined && !config.collections?.some(({ slug }) => slug === receiptUploadCollection)) {
      throw new TypeError(`paymentPlugin: receiptUploadCollection "${receiptUploadCollection}" is not a collection. Add it before paymentPlugin.`);
    }

    const hostCollections = (config.collections ?? []).map((collection) =>
      collection.slug === receiptUploadCollection
        ? guardReceiptCollection(collection, { isAdmin: options.isAdmin, ownerCollection: options.ownerCollection })
        : collection,
    );
    const paymentCollections = [
      methodsCollection,
      invoicesCollection,
      attemptsCollection,
      verificationsCollection,
      refundsCollection,
      tasksCollection,
      eventsCollection,
    ].map((collection) => {
      const built = collection(context);

      const extra = adminEndpoints[built.slug];

      return extra ? { ...built, endpoints: [...(built.endpoints || []), ...extra] } : built;
    });

    // Events are dispatched after commit (`runAfterCommit`). Installing it twice is a no-op, so a host
    // that also adds `afterCommitPlugin()` is fine.
    return afterCommitPlugin({ logger: log })({
      ...config,
      collections: [...hostCollections, ...paymentCollections],
      endpoints: [...(config.endpoints ?? []), ...endpoints],
      onInit: async (payload) => {
        // Before the host, so that nothing of the engine runs on a database that can lose a payment.
        await assertTransactions(payload);
        await config.onInit?.(payload);
      },
      custom: { ...config.custom, [EVENT_RUNTIME_KEY]: { handlers: options.events, logger: log } },
      jobs: { ...config.jobs, tasks: [...(config.jobs?.tasks ?? []), redispatchEventsTask(options.redispatchSchedule), reviewOverdueTask(log, options.reviewOverdueSchedule)] },
    });
  };
}
