import type { Config, Payload, PayloadRequest, Plugin } from "payload";

import logger from "@nexload-sdk/logger";

import type { AfterCommitCallback, AfterCommitLogger } from "./registry.js";

import { installAfterCommit } from "./instance.js";
import { getInstance } from "./registry.js";

export type { AfterCommitCallback } from "./registry.js";
export type AfterCommitPluginOptions = { logger?: AfterCommitLogger };

const MISSING_PLUGIN_ERROR =
  "[payload-hooks] runAfterCommit requires afterCommitPlugin()";

let defaultLogger: AfterCommitLogger | undefined;

function getDefaultLogger(): AfterCommitLogger {
  defaultLogger ??= logger.child({ module: "payload-hooks" });

  return defaultLogger;
}

export function afterCommitPlugin(options?: AfterCommitPluginOptions): Plugin {
  return (config) => {
    // A plugin listed later may still add the adapter.
    const db = config.db as Config["db"] | undefined;
    const getLogger = () => options?.logger ?? getDefaultLogger();

    return {
      ...config,
      ...(db && {
        db: {
          ...db,
          init: (args) => {
            // The incoming init runs first, so the plugin listed first installs first.
            const adapter = db.init(args);
            installAfterCommit(args.payload, adapter, getLogger());

            return adapter;
          },
        },
      }),
      onInit: async (payload) => {
        // Installs only when a plugin listed later replaced `config.db` or the adapter.
        installAfterCommit(payload, payload.db, getLogger());
        await config.onInit?.(payload);
      },
    };
  };
}

/**
 * Returns true from the moment Payload creates its database adapter with `afterCommitPlugin()` in the config, which is
 * before it connects and before any `onInit`.
 */
export function isAfterCommitInstalled(payload: Payload): boolean {
  return getInstance(payload) !== undefined;
}

export function runAfterCommit(
  req: PayloadRequest,
  key: string,
  fn: AfterCommitCallback,
): void {
  const instance = getInstance(req.payload);

  if (!instance) {
    throw new Error(MISSING_PLUGIN_ERROR);
  }

  instance.register(req, key, fn);
}
