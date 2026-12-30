import type { Config, Payload, PayloadRequest, Plugin } from "payload";

import logger from "@nexload-sdk/logger";

import type {
  AfterCommitCallback,
  AfterCommitInstance,
  AfterCommitKey,
  AfterCommitLogger,
  RunAfterCommitOptions,
} from "./registry.js";

import { installAfterCommit } from "./instance.js";
import { getInstance } from "./registry.js";

export type {
  AfterCommitCallback,
  AfterCommitKey,
  RunAfterCommitOptions,
} from "./registry.js";
export type AfterCommitPluginOptions = { logger?: AfterCommitLogger };
export type FlushAfterCommitOptions = {
  /** How long to wait, in milliseconds. Default: `10_000`. */
  timeoutMs?: number;
};

const MISSING_PLUGIN_ERROR =
  "[payload-hooks] runAfterCommit requires afterCommitPlugin()";

/** The longest time that `setTimeout` holds. It turns a longer one into 1 ms. */
const MAX_TIMER_MS = 2 ** 31 - 1;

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

function requireInstance(payload: Payload): AfterCommitInstance {
  const instance = getInstance(payload);

  if (!instance) {
    throw new Error(MISSING_PLUGIN_ERROR);
  }

  return instance;
}

/**
 * Runs `fn` after the transaction of `req` commits, and not at all when it does not. Without a transaction `fn` runs in
 * the next microtask. A later registration with the same key in the same transaction replaces the earlier one.
 */
export function runAfterCommit(
  req: PayloadRequest,
  key: AfterCommitKey,
  fn: AfterCommitCallback,
  options?: RunAfterCommitOptions,
): void {
  requireInstance(req.payload).register(req, key, fn, options);
}

/**
 * Waits for the callbacks that have started and for those that they start. Gives true when all of them settled and false
 * when some still run at the deadline. It does not wait for a transaction that has not committed, except that a callback
 * whose request is still beginning its transaction counts until the transaction has its ID.
 *
 * Call it before `payload.destroy()`. A callback that calls it waits for itself until the deadline.
 */
export async function flushAfterCommit(
  payload: Payload,
  { timeoutMs = 10_000 }: FlushAfterCommitOptions = {},
): Promise<boolean> {
  if (!(timeoutMs > 0 && timeoutMs <= MAX_TIMER_MS)) {
    throw new RangeError(
      `[payload-hooks] timeoutMs must be a number of milliseconds between 0 and ${MAX_TIMER_MS}, 0 excluded; got ${String(timeoutMs)}`,
    );
  }

  return getInstance(payload)?.flush(timeoutMs) ?? true;
}

/**
 * One value per key for as long as the transaction of `req` is open, for example a list that all documents of the
 * transaction add to. `create` makes it on the first call. Undefined when there is no open transaction for what the
 * caller wrote, which includes the time while its COMMIT is sent and its callbacks run.
 */
export function transactionValue<T extends object>(
  req: PayloadRequest,
  key: AfterCommitKey,
  create: () => T,
): T | undefined {
  return requireInstance(req.payload).value(req, key, create);
}
