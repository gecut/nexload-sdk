import { logger } from "@nexload-sdk/logger";

import type {
  Revalidator,
  RevalidatorOptions,
  Targets,
  Transport,
} from "./types";

import { createSender } from "./sender";
import { chunkBatch, normalizeTargets, REVALIDATE_ENDPOINT } from "./wire";

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_RETRIES = 2;

/**
 * Internal factory accepting a custom transport for testing.
 */
export function createRevalidatorWith(
  options: RevalidatorOptions,
  transport: Transport,
): Revalidator {
  const log = (options.logger ?? logger).child({
    module: "payload-revalidate",
  });

  if (options.enabled === false) {
    log.debug("payload-revalidate disabled");

    return {
      async send() {},
      async flush() {},
    };
  }

  if (typeof options.url !== "string" || options.url.trim().length === 0) {
    throw new TypeError("payload-revalidate: url is required");
  }

  return {
    async send(targets: Targets): Promise<void> {
      const { batch, invalid } = normalizeTargets(targets);

      if (invalid.length > 0) {
        throw new TypeError(
          `payload-revalidate: invalid targets: ${invalid.join(", ")}`,
        );
      }

      const chunks = chunkBatch(batch);

      for (const chunk of chunks) {
        await transport(chunk);
      }
    },
    async flush(): Promise<void> {},
  };
}

/**
 * Creates a Payload revalidator that normalizes, chunks, and POSTs cache invalidations.
 */
export function createRevalidator(options: RevalidatorOptions): Revalidator {
  if (options.enabled === false) {
    return createRevalidatorWith(options, async () => {});
  }

  if (typeof options.url !== "string" || options.url.trim().length === 0) {
    throw new TypeError("payload-revalidate: url is required");
  }

  const log = (options.logger ?? logger).child({
    module: "payload-revalidate",
  });
  const transport = createSender({
    url: options.url,
    endpoint: options.endpoint ?? REVALIDATE_ENDPOINT,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    retries: options.retries ?? DEFAULT_RETRIES,
    secret: options.secret,
    logger: log,
  });

  return createRevalidatorWith(options, transport);
}
