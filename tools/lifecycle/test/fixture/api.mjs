import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";
import { defineSmsAdapter, mockSmsDescriptor, smsContract } from "@nexload-sdk/sms";
import { createSmsServer } from "@nexload-sdk/sms/server";

import { orderOperations, smsTemplates } from "./shared.mjs";

/** The API half. It imports no Payload code, so Bun can run it too. The caller starts the worker. */
export function startApi({ checks = [], cmsUrl, intervalMs = 60_000, logger, privateKey, send, serviceToken }) {
  // The signal of a caller that lives as long as the process: each call gets it, and none may leave something on it.
  const lifetime = new AbortController();
  const clientFor = (operations, baseInit) => createOperationsClient({
    baseURL: `${cmsUrl}/api`, operations, baseInit, plugins: [timeoutPlugin({ timeout: 2_000 })],
  });
  const sms = createSmsServer({
    cms: clientFor(smsContract, { headers: { Authorization: `Bearer ${serviceToken}` } }),
    sealPrivateKeys: [privateKey],
    adapters: [defineSmsAdapter(mockSmsDescriptor, { send, redact: () => null })],
    templates: smsTemplates,
    logger,
    adapterTimeoutMs: 1_500,
    cmsTimeoutMs: 1_000,
  });

  return {
    lifetime,
    orders: clientFor(orderOperations).orders,
    sms,
    worker: sms.worker({ intervalMs }),
    health: createHealthManager({ service: { name: "lifecycle" }, runtime: nodeRuntimeAdapter(), checks: [shutdownCheck(), ...checks] }),
  };
}
